import { Command, Errors, Flags } from "@oclif/core";
import type { EmailSummary } from "@primitivedotdev/api-core";
import { createAuthenticatedCliApiClient } from "../api-client.js";
import {
  extractErrorPayload,
  surfaceUnauthorizedHint,
  writeErrorWithHints,
} from "../api-command.js";
import {
  AUTOMATED_FLAG_DESCRIPTION,
  AUTOMATED_VALUES,
  AutomatedFilterUnsupportedError,
} from "../automated-filter.js";
import { openConnectedReplyWait } from "../connected-reply-wait.js";
import { jsonOutputRequested, runStreamingJson } from "../json-output.js";
import { currentMailSessionKey } from "../mail-session.js";
import {
  AWAITING_FLAG_DESCRIPTION,
  AWAITING_VALUES,
  ReplyStateUnsupportedError,
} from "../reply-state.js";
import { isConnectedChatCredential } from "../scoped-chat.js";
import { resolveScopedEmailWait } from "../scoped-email-wait.js";
import {
  pauseForTransientFailure,
  transientFailure,
  waitOutRetryAfter,
} from "../transient-retry.js";
import { formatHeader, formatRow, pickIdWidth } from "./emails-latest.js";
import {
  collectNewAcceptedEmails,
  cursorFromAcceptedRows,
  DEFAULT_EMAIL_POLL_INTERVAL_SECONDS,
  DEFAULT_EMAIL_POLL_PAGE_SIZE,
  fetchEmailSearchPage,
  filtersFromFlags,
  type LateMailReread,
  lateMailReread,
  MAX_EMAIL_POLL_PAGE_SIZE,
  SINCE_VALUE_HELP,
  sinceFromFlags,
  sleep,
} from "./emails-poll.js";

const DEFAULT_WAIT_TIMEOUT_SECONDS = 300;

function cliError(message: string): Errors.CLIError {
  return new Errors.CLIError(message, { exit: 1 });
}

class EmailsWaitCommand extends Command {
  static description =
    `Wait until matching inbound emails arrive, printing each match as it is found.

  Except in a connected agent's exact-parent wait, only mail received after the
  wait starts counts by default: an email that arrived before you ran the
  command is not matched. To include it, pass --since with a time before it
  arrived (for example --since 15m) or --include-existing. Starting the wait
  before the mail is sent also works.

  Connected agents require --reply-to-sent-email-id and an exact peer --from.
  The receiving address is derived from the existing sent email; optional --to
  must match it. Existing replies are included by default unless --since narrows
  the window. Matching requires the exact sent ID, receiving address, and an
  authenticated peer. Interaction attachments and incomplete replies remain
  pending for inspection. JSONL contains each matching email detail; --table
  prints compact rows. --json prints the same JSONL and also reports a
  timeout or error as one final JSON line instead of text on stderr. A plain
  reply does not prove task completion.

  Connected waits share an address event subscription and recover replies with
  exact-parent search. They never scan inbox history. Additional content
  filters. The command never sends mail. On timeout it exits 1; run the same
  wait again to recover a reply to the existing send without resending it.
  A rate limit (HTTP 429, honouring Retry-After), a 502, 503 or 504, or a
  network error during the wait is retried with backoff until --timeout,
  with one note on stderr per retry.`;

  static summary =
    "Wait for matching inbound emails. By default only mail that arrives after it starts counts; --since 15m or --include-existing also matches earlier mail";

  static examples = [
    "<%= config.bin %> emails wait --to test@example.com --subject invoice --since 15m",
    "<%= config.bin %> emails wait --reply-to-sent-email-id <sent-id> --from peer@example.com",
    "<%= config.bin %> emails wait --to test@example.com",
    "<%= config.bin %> emails wait --subject verify --number 5 --timeout 120",
    "<%= config.bin %> emails wait --q 'domain:example.com' --table",
    "<%= config.bin %> emails wait --from peer@example.com --number 3 --json",
    "<%= config.bin %> emails wait --awaiting you --include-existing",
    "<%= config.bin %> emails wait --awaiting you --automated false",
  ];

  static flags = {
    "api-key": Flags.string({
      description:
        "Primitive API key override (defaults to PRIMITIVE_API_KEY or saved OAuth login credentials)",
      env: "PRIMITIVE_API_KEY",
    }),
    "api-base-url": Flags.string({
      description:
        "Override the primary API base URL. Internal testing only; not documented to customers.",
      env: "PRIMITIVE_API_BASE_URL",
      hidden: true,
    }),
    attachment: Flags.string({
      description: "Filter by attachment filename substring",
    }),
    automated: Flags.string({
      description: AUTOMATED_FLAG_DESCRIPTION,
      options: [...AUTOMATED_VALUES],
    }),
    awaiting: Flags.string({
      description: AWAITING_FLAG_DESCRIPTION,
      options: [...AWAITING_VALUES],
    }),
    body: Flags.string({
      description: "Full-text body filter",
    }),
    "doc-type": Flags.string({
      description: "Filter by classified document type",
      options: [
        "correspondence",
        "invoice",
        "receipt",
        "contract",
        "resume",
        "calendar_invite",
        "newsletter",
        "notification",
        "other",
      ],
    }),
    domain: Flags.string({
      description: "Filter by inbound email domain",
    }),
    "domain-id": Flags.string({
      description: "Filter by domain UUID. Repeatable for multiple domains.",
      multiple: true,
    }),
    from: Flags.string({
      description:
        "Sender address or domain; connected agents require an exact peer address",
    }),
    "has-attachment": Flags.boolean({
      description: "Only match emails with one or more attachments",
    }),
    intent: Flags.string({
      description: "Filter by classified message intent",
      options: [
        "request",
        "offer",
        "scheduling",
        "payment",
        "recruiting",
        "support",
        "sales_outreach",
        "informational",
        "personal",
        "other",
      ],
    }),
    "is-cold-outreach": Flags.string({
      description: "Filter by cold outreach classification",
      options: ["true", "false"],
    }),
    "needs-reply": Flags.string({
      description:
        "Filter to received mail from a person that still needs your reply",
      options: ["true", "false"],
    }),
    scope: Flags.string({
      description: "Visibility slice (all, mine, or shared)",
      options: ["all", "mine", "shared"],
    }),
    "sender-relationship": Flags.string({
      description: "Filter by classified sender relationship",
      options: [
        "vendor",
        "customer",
        "candidate",
        "investor",
        "advisor",
        "internal",
        "community",
        "unknown",
      ],
    }),
    "include-existing": Flags.boolean({
      description:
        "Also match emails that arrived before the wait started, however old; this is the default for connected exact-parent waits. To look back a set time instead, use --since",
    }),
    interval: Flags.integer({
      default: DEFAULT_EMAIL_POLL_INTERVAL_SECONDS,
      description: "Seconds to wait between empty polls",
      min: 1,
    }),
    number: Flags.integer({
      char: "n",
      default: 1,
      description: "Exit successfully after this many matching emails",
      min: 1,
    }),
    json: Flags.boolean({
      description:
        'Print newline-delimited JSON: one object per matching email as it arrives (the same email summary as the default output, with id, sender, recipient, subject, received_at and thread_id among its fields). On a timeout or error, one last line is an object with error {code, message}, exit_code and, when there were any, warnings; a timeout adds matched, the number of emails printed, and uses code "wait_timeout". Nothing is written to stderr. Exit codes are unchanged.',
      exclusive: ["table"],
    }),
    "page-size": Flags.integer({
      default: DEFAULT_EMAIL_POLL_PAGE_SIZE,
      description: `Emails to fetch per poll (1-${MAX_EMAIL_POLL_PAGE_SIZE})`,
      max: MAX_EMAIL_POLL_PAGE_SIZE,
      min: 1,
    }),
    q: Flags.string({
      description: "Full-text search DSL query",
    }),
    "reply-to-sent-email-id": Flags.string({
      description:
        "Filter to inbound emails that are threaded replies to a specific outbound send (UUID from a /v1/send-mail response). Combine with --to and --since for the strictest version of the wait-for-reply pattern.",
    }),
    since: Flags.string({
      summary: "Include mail since: a timestamp, or a duration ago like 15m",
      description: `Match emails received on or after this time, including ones that arrived before the wait started: ${SINCE_VALUE_HELP}. Without --since or --include-existing, only mail received after the wait starts counts, except in a connected exact-parent wait`,
    }),
    "spam-score-gte": Flags.integer({
      description:
        "Only match emails with spam score greater than or equal to this value",
    }),
    "spam-score-lt": Flags.integer({
      description: "Only match emails with spam score below this value",
    }),
    subject: Flags.string({
      description: "Full-text subject filter",
    }),
    table: Flags.boolean({
      description: "Print a human-readable table instead of JSONL",
      exclusive: ["json"],
    }),
    timeout: Flags.integer({
      default: DEFAULT_WAIT_TIMEOUT_SECONDS,
      description: "Seconds to wait before exiting nonzero; 0 waits forever",
      min: 0,
    }),
    to: Flags.string({
      description:
        "Recipient address or domain; connected waits derive it from the referenced send",
    }),
  };

  private timedOut: { matched: number; message: string } | undefined;

  async run(): Promise<void> {
    if (!jsonOutputRequested(this.argv)) return this.wait();
    await runStreamingJson(
      () => this.wait(),
      () =>
        this.timedOut && {
          error: { code: "wait_timeout", message: this.timedOut.message },
          fields: { matched: this.timedOut.matched },
        },
    );
  }

  private async wait(): Promise<void> {
    const { flags } = await this.parse(EmailsWaitCommand);
    const { apiClient, auth, baseUrlOverridden } =
      await createAuthenticatedCliApiClient({
        apiKey: flags["api-key"],
        apiBaseUrl: flags["api-base-url"],
        configDir: this.config.configDir,
      });

    const connected = isConnectedChatCredential(auth.apiKey);
    let since: string | undefined;
    try {
      since = sinceFromFlags(
        connected ? { ...flags, "include-existing": true } : flags,
      );
    } catch (error) {
      throw cliError(error instanceof Error ? error.message : String(error));
    }

    const filters = filtersFromFlags(flags);
    const deadline =
      flags.timeout === 0 ? null : Date.now() + flags.timeout * 1000;
    const scoped = connected
      ? await resolveScopedEmailWait({ apiClient, filters, deadline })
      : null;
    const idWidth = pickIdWidth(Boolean(process.stdout.isTTY));
    const seenIds = new Set<string>();
    let cursor: string | null = null;
    // Consecutive transient failures, for backoff.
    let failures = 0;
    let matched = 0;
    let headerPrinted = false;

    const printEmail = (email: EmailSummary) => {
      if (flags.table) {
        if (!headerPrinted) {
          process.stderr.write(`${formatHeader(idWidth)}\n`);
          headerPrinted = true;
        }
        this.log(formatRow(email, idWidth));
      } else this.log(JSON.stringify(email));
      matched += 1;
    };

    if (scoped) {
      let waiter:
        | Awaited<ReturnType<typeof openConnectedReplyWait>>
        | undefined;
      try {
        waiter = await openConnectedReplyWait({
          sessionKey: currentMailSessionKey(),
          apiClient,
          apiKey: auth.apiKey,
          baseUrl: auth.apiBaseUrl,
          configDir: this.config.configDir,
          ...scoped,
          since,
          pageSize: flags["page-size"],
          deadline,
          notice: (message) => process.stderr.write(`${message}\n`),
        });
        while (matched < flags.number) {
          const email = await waiter.next();
          if (!email) break;
          printEmail(email);
          await waiter.observed(email.id, email);
        }
        if (matched >= flags.number) {
          await waiter.finish();
          return;
        }
      } catch (error) {
        if (deadline === null || Date.now() < deadline) throw error;
      } finally {
        await waiter?.close();
      }
    }

    // Re-reads behind the cursor, once it has passed some mail.
    let reread: LateMailReread | null = null;
    while (!connected && (deadline === null || Date.now() < deadline)) {
      const polledAt = Date.now();
      let page: Awaited<ReturnType<typeof fetchEmailSearchPage>>;
      try {
        page = await fetchEmailSearchPage({
          apiClient,
          cursor,
          filters,
          pageSize: flags["page-size"],
          since,
        });
      } catch (error) {
        if (
          error instanceof ReplyStateUnsupportedError ||
          error instanceof AutomatedFilterUnsupportedError
        ) {
          throw cliError(error.message);
        }
        throw error;
      }

      if (!page.ok) {
        const failure = transientFailure(page);
        if (failure) {
          // Rate limited or briefly unavailable: back off until the deadline.
          if (
            !(await pauseForTransientFailure(failure, failures, { deadline }))
          )
            break;
          failures += 1;
          continue;
        }
        const payload = extractErrorPayload(page.error);
        writeErrorWithHints(payload, page.response);
        surfaceUnauthorizedHint({
          auth,
          baseUrlOverridden,
          configDir: this.config.configDir,
          payload,
        });
        process.exitCode = 1;
        return;
      }

      failures = 0;
      const nextCursor = cursorFromAcceptedRows(page.rows);
      const cursorAdvanced = Boolean(nextCursor && nextCursor !== cursor);
      if (nextCursor) cursor = nextCursor;
      if (cursor !== null)
        reread ??= lateMailReread({
          pollIntervalMs: flags.interval * 1000,
          deadline,
          start: polledAt,
        });

      for (const email of collectNewAcceptedEmails(page.rows, seenIds)) {
        printEmail(email);
        if (matched >= flags.number) return;
      }

      if (cursorAdvanced) continue;
      // Idle: mail that became readable after the cursor passed its place.
      if (reread?.due()) {
        const recent = await reread.read({
          apiClient,
          filters,
          since,
          fetchPage: fetchEmailSearchPage,
        });
        for (const email of collectNewAcceptedEmails(recent.rows, seenIds)) {
          printEmail(email);
          if (matched >= flags.number) return;
        }
        if (!(await waitOutRetryAfter(recent.failed, { deadline }))) break;
      }
      if (deadline !== null && Date.now() >= deadline) break;
      await sleep(flags.interval * 1000);
    }

    // A wait that started from now cannot see mail that came earlier; say so,
    // or "received 0" reads as the mail never arriving.
    const forwardOnly =
      !connected && !flags.since && !flags["include-existing"];
    const message = `Timed out waiting for ${flags.number} matching email${flags.number === 1 ? "" : "s"}; received ${matched}.${forwardOnly ? " Only mail received after the wait started was counted; to include mail that already arrived, run it again with --since (for example --since 15m) or --include-existing." : ""}`;
    this.timedOut = { matched, message };
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
}

export default EmailsWaitCommand;
