import { setTimeout as delay } from "node:timers/promises";
import { Command, Errors, Flags } from "@oclif/core";
import type { EmailSummary } from "@primitivedotdev/api-core";
import {
  type EmailStreamItem,
  type EmailsStreamQuery,
  PrimitiveApiError,
  PrimitiveClient,
} from "@primitivedotdev/sdk/client";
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
import {
  focusEmptyHint,
  focusFlags,
  focusFlagValues,
  queryScopesItself,
  resolveFocus,
  writeFocusLine,
} from "../focus.js";
import {
  AWAITING_FLAG_DESCRIPTION,
  AWAITING_VALUES,
  ReplyStateUnsupportedError,
} from "../reply-state.js";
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
  parseSince,
  SINCE_VALUE_HELP,
  sinceFromFlags,
  sleep,
} from "./emails-poll.js";

const ELSEWHERE_CHECK_MS = 60_000;
const MIN_REOPEN_INTERVAL_MS = 5_000;
const MAX_TIMEOUT_MS = 2_147_483_647;
const NIL_UUID = "00000000-0000-0000-0000-000000000000";
const STRICT_ISO_DATETIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/i;
const EXACT_RECIPIENT_PATTERN = /^[^@\s,]+@[^@\s,]+$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STREAM_EXPAND_VALUES = ["summary", "readable", "full"] as const;
const STREAM_SPAM_VALUES = ["exclude", "include", "only"] as const;

function cliError(message: string): Errors.CLIError {
  return new Errors.CLIError(message, { exit: 1 });
}

function hasExplicitFlag(argv: readonly string[], name: string): boolean {
  const longFlag = `--${name}`;
  const prefix = `${longFlag}=`;
  for (const token of argv) {
    if (token === "--") break;
    if (token === longFlag || token.startsWith(prefix)) return true;
  }
  return false;
}

function parseStreamOption<const T extends readonly string[]>(
  value: string | undefined,
  allowed: T,
): T[number] | undefined {
  if (value === undefined) return undefined;
  return (allowed as readonly string[]).includes(value)
    ? (value as T[number])
    : undefined;
}

function isSseArrivalCursor(value: string): boolean {
  const pipe = value.indexOf("|");
  if (pipe <= 0 || pipe !== value.lastIndexOf("|")) return false;
  const timestamp = value.slice(0, pipe);
  const id = value.slice(pipe + 1);
  if (!UUID_PATTERN.test(id)) return false;
  if (!STRICT_ISO_DATETIME_PATTERN.test(timestamp)) return false;
  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) && parsed >= 0;
}

function resolveStreamSince(
  flags: {
    "include-existing"?: boolean;
    since?: string;
  },
  now: number,
): string {
  if (flags.since !== undefined) {
    const trimmed = flags.since.trim();
    if (trimmed === "now" || trimmed === "start") return trimmed;
    if (isSseArrivalCursor(trimmed)) return trimmed;
    const parsedIso = parseSince(trimmed, now);
    return `${parsedIso}|${NIL_UUID}`;
  }
  return flags["include-existing"] ? "start" : "now";
}

function resolvePollingSinceAfterFallback(
  flags: {
    "include-existing"?: boolean;
    since?: string;
  },
  now: number,
): string | undefined {
  if (flags.since !== undefined) {
    const trimmed = flags.since.trim();
    if (trimmed === "now") return new Date(now).toISOString();
    if (trimmed === "start") return undefined;
    if (isSseArrivalCursor(trimmed)) {
      const timestamp = trimmed.slice(0, trimmed.indexOf("|"));
      return new Date(Date.parse(timestamp)).toISOString();
    }
    return parseSince(trimmed, now);
  }
  return sinceFromFlags(flags, now);
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" ||
      (typeof DOMException === "function" &&
        error instanceof DOMException &&
        error.name === "AbortError"))
  );
}

/**
 * Whether a refused stream request means the server has no /emails/stream. An
 * older server reads "stream" as an email id and rejects it as a malformed
 * UUID (400 validation_error). Any other 400, such as invalid_cursor, came
 * from the stream endpoint itself.
 */
function isStreamEndpointMissing(error: PrimitiveApiError): boolean {
  return (
    error.status === 404 ||
    error.status === 405 ||
    error.status === 501 ||
    (error.status === 400 && error.code === "validation_error")
  );
}

function extractStreamErrorPayload(error: PrimitiveApiError): unknown {
  if (
    error.payload !== undefined &&
    error.payload !== null &&
    typeof error.payload === "object" &&
    !Array.isArray(error.payload)
  ) {
    return extractErrorPayload(error.payload);
  }
  return {
    ...(error.code ? { code: error.code } : {}),
    message: error.message,
    ...(error.status !== undefined ? { status: error.status } : {}),
    ...(error.requestId ? { request_id: error.requestId } : {}),
    ...(error.details ? { details: error.details } : {}),
  };
}

class EmailsWatchCommand extends Command {
  static description =
    "Stream new inbound emails in real time over Server-Sent Events and print matching messages as they arrive. Falls back automatically to search polling when search-only filters, polling flags, or --poll are used, or when talking to an older API server without /v1/emails/stream.";

  static summary =
    "Watch inbound emails in real time (SSE with search-polling fallback)";

  static examples = [
    "<%= config.bin %> emails watch --to support@example.com",
    "<%= config.bin %> emails watch --expand readable --jsonl",
    "<%= config.bin %> emails watch --thread-id 11111111-1111-4111-8111-111111111111 --since 30m",
    "<%= config.bin %> emails watch --subject verify --seconds 300",
    "<%= config.bin %> emails watch --number 20 --jsonl",
    "<%= config.bin %> emails watch --awaiting you",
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
    ...focusFlags(),
    "domain-id": Flags.string({
      description: "Filter by domain UUID. Repeatable for multiple domains.",
      multiple: true,
    }),
    expand: Flags.string({
      description: "Stream payload detail level (SSE mode)",
      options: [...STREAM_EXPAND_VALUES],
    }),
    from: Flags.string({
      description: "Filter by sender address or domain",
    }),
    "has-attachment": Flags.boolean({
      description: "Only show emails with one or more attachments",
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
        "Start from existing matching emails instead of only new arrivals",
    }),
    interval: Flags.integer({
      default: DEFAULT_EMAIL_POLL_INTERVAL_SECONDS,
      description: "Seconds to wait between empty polls",
      min: 1,
    }),
    jsonl: Flags.boolean({
      description: "Print each email as one JSON object per line",
    }),
    "max-chars": Flags.integer({
      description:
        "Maximum characters for readable/full stream bodies (500-65536)",
      max: 65_536,
      min: 500,
    }),
    number: Flags.integer({
      description: "Exit after printing this many matching emails",
      min: 1,
    }),
    "page-size": Flags.integer({
      default: DEFAULT_EMAIL_POLL_PAGE_SIZE,
      description: `Emails to fetch per poll (1-${MAX_EMAIL_POLL_PAGE_SIZE})`,
      max: MAX_EMAIL_POLL_PAGE_SIZE,
      min: 1,
    }),
    poll: Flags.boolean({
      description:
        "Force interval search polling instead of Server-Sent Events streaming",
    }),
    q: Flags.string({
      description: "Full-text search DSL query",
    }),
    seconds: Flags.integer({
      description: "Exit after this many seconds",
      min: 1,
    }),
    since: Flags.string({
      description: `Only show emails received on or after this time: ${SINCE_VALUE_HELP} (or now, start, or an SSE arrival cursor in SSE mode)`,
    }),
    spam: Flags.string({
      description:
        "Spam filter mode (SSE mode). Defaults to include, as search polling does.",
      options: [...STREAM_SPAM_VALUES],
    }),
    "spam-score-gte": Flags.integer({
      description:
        "Only show emails with spam score greater than or equal to this value",
    }),
    "spam-score-lt": Flags.integer({
      description: "Only show emails with spam score below this value",
    }),
    subject: Flags.string({
      description: "Full-text subject filter",
    }),
    "thread-id": Flags.string({
      description: "Only stream emails in this thread UUID",
    }),
    to: Flags.string({
      description: "Filter by recipient address or domain",
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(EmailsWatchCommand);

    let threadId: string | undefined;
    if (flags["thread-id"] !== undefined) {
      const trimmedThreadId = flags["thread-id"].trim();
      if (!UUID_PATTERN.test(trimmedThreadId)) {
        throw cliError(
          `--thread-id must be a UUID, got "${flags["thread-id"]}".`,
        );
      }
      threadId = trimmedThreadId;
    }

    const trimmedTo = flags.to?.trim();
    const isExactRecipient = Boolean(
      trimmedTo && EXACT_RECIPIENT_PATTERN.test(trimmedTo),
    );

    const hasExplicitInterval = hasExplicitFlag(this.argv, "interval");
    const hasExplicitPageSize = hasExplicitFlag(this.argv, "page-size");
    const hasExplicitPollingFlags = hasExplicitInterval || hasExplicitPageSize;

    const searchOnlyFlagsUsed: string[] = [];
    if (flags.attachment) searchOnlyFlagsUsed.push("--attachment");
    if (flags.q) searchOnlyFlagsUsed.push("--q");
    if (flags.subject) searchOnlyFlagsUsed.push("--subject");
    if (flags.body) searchOnlyFlagsUsed.push("--body");
    if (flags["doc-type"]) searchOnlyFlagsUsed.push("--doc-type");
    if (flags.from) searchOnlyFlagsUsed.push("--from");
    if (flags.awaiting) searchOnlyFlagsUsed.push("--awaiting");
    if (flags.automated) searchOnlyFlagsUsed.push("--automated");
    if (flags["has-attachment"]) searchOnlyFlagsUsed.push("--has-attachment");
    if (flags.intent) searchOnlyFlagsUsed.push("--intent");
    if (flags["is-cold-outreach"])
      searchOnlyFlagsUsed.push("--is-cold-outreach");
    if (flags["needs-reply"]) searchOnlyFlagsUsed.push("--needs-reply");
    if (flags.scope) searchOnlyFlagsUsed.push("--scope");
    if (flags["sender-relationship"])
      searchOnlyFlagsUsed.push("--sender-relationship");
    if (flags["spam-score-gte"] !== undefined)
      searchOnlyFlagsUsed.push("--spam-score-gte");
    if (flags["spam-score-lt"] !== undefined)
      searchOnlyFlagsUsed.push("--spam-score-lt");
    if (trimmedTo && !isExactRecipient)
      searchOnlyFlagsUsed.push("--to (domain filter)");
    const hasSearchOnlyFlags = searchOnlyFlagsUsed.length > 0;

    const streamOnlyFlagsUsed: string[] = [];
    if (flags.expand) streamOnlyFlagsUsed.push("--expand");
    if (flags["max-chars"] !== undefined)
      streamOnlyFlagsUsed.push("--max-chars");
    if (threadId) streamOnlyFlagsUsed.push("--thread-id");
    if (flags.spam) streamOnlyFlagsUsed.push("--spam");
    const hasStreamOnlyFlags = streamOnlyFlagsUsed.length > 0;

    if (
      hasStreamOnlyFlags &&
      (flags.poll || hasSearchOnlyFlags || hasExplicitPollingFlags)
    ) {
      const conflicts = [
        ...(flags.poll ? ["--poll"] : []),
        ...searchOnlyFlagsUsed,
        ...(hasExplicitInterval ? ["--interval"] : []),
        ...(hasExplicitPageSize ? ["--page-size"] : []),
      ];
      throw cliError(
        `${streamOnlyFlagsUsed.join(", ")} require SSE streaming mode and cannot be combined with search-polling flags (${conflicts.join(", ")}).`,
      );
    }

    const useSse =
      !flags.poll && !hasSearchOnlyFlags && !hasExplicitPollingFlags;

    const authenticated = await createAuthenticatedCliApiClient({
      apiKey: flags["api-key"],
      apiBaseUrl: flags["api-base-url"],
      configDir: this.config.configDir,
    });
    const { apiClient, auth, baseUrlOverridden } = authenticated;

    const startedAt = Date.now();
    let streamSince: string | undefined;
    let pollingSince: string | undefined;
    try {
      if (useSse) {
        streamSince = resolveStreamSince(flags, startedAt);
      } else {
        pollingSince = sinceFromFlags(flags, startedAt);
      }
    } catch (error) {
      throw cliError(error instanceof Error ? error.message : String(error));
    }

    const explicitDomainIds = flags["domain-id"]
      ?.map((id) => id.trim())
      .filter((id) => id.length > 0);

    // --domain and the saved focus filter by domain id; --domain-id, --to,
    // --thread-id or a domain: or to: filter in --q keep their own scope.
    const focus = await resolveFocus({
      surface: "inbound",
      configDir: this.config.configDir,
      auth,
      client: apiClient.client,
      flags: focusFlagValues(flags),
      explicitScope:
        Boolean(explicitDomainIds?.length || trimmedTo || threadId) ||
        queryScopesItself(flags.q),
      conflictingFlag: explicitDomainIds?.length ? "--domain-id" : undefined,
    });
    writeFocusLine(focus, false);

    const deadline = flags.seconds ? startedAt + flags.seconds * 1000 : null;
    const idWidth = pickIdWidth(Boolean(process.stdout.isTTY));
    const seenIds = new Set<string>();
    let printed = 0;
    let headerPrinted = false;

    const emitEmail = (email: EmailSummary | EmailStreamItem): boolean => {
      if (flags.jsonl) {
        this.log(JSON.stringify(email));
      } else {
        if (!headerPrinted) {
          process.stderr.write(`${formatHeader(idWidth)}\n`);
          headerPrinted = true;
        }
        this.log(formatRow(email, idWidth));
      }
      printed += 1;
      return Boolean(flags.number && printed >= flags.number);
    };

    const filters = {
      ...filtersFromFlags({ ...flags, domain: undefined, to: trimmedTo }),
      ...(focus.focused ? { focus: focus.params } : {}),
    };
    // The note on mail elsewhere is printed once, checked at most once a
    // minute while the focused watch finds nothing.
    let elsewhereNoted = !focus.focused;
    let elsewhereCheckedAt = 0;
    const noteMailElsewhere = async (
      since: string | undefined,
      stillWatching: () => boolean = () => true,
    ): Promise<void> => {
      if (printed > 0 || elsewhereNoted) return;
      elsewhereCheckedAt = Date.now();
      let total: number | null = null;
      const note = await focusEmptyHint(focus, async () => {
        const counted = await fetchEmailSearchPage({
          apiClient,
          count: true,
          filters: { ...filters, focus: undefined },
          pageSize: 1,
          since,
        });
        total = counted.ok ? (counted.total ?? null) : null;
        const capped = counted.ok && counted.totalCapped === true;
        return total === null
          ? null
          : { total, bound: capped ? "atLeast" : undefined };
      });
      // A streamed email can arrive, or the stream end, during the count.
      if (printed > 0 || elsewhereNoted || !stillWatching()) return;
      if (note && total !== null && total > 0) {
        process.stderr.write(`${note}\n`);
        elsewhereNoted = true;
      }
    };

    if (useSse) {
      if (deadline !== null && Date.now() >= deadline) return;
      try {
        pollingSince = resolvePollingSinceAfterFallback(flags, startedAt);
      } catch (error) {
        throw cliError(error instanceof Error ? error.message : String(error));
      }

      const domainIds =
        explicitDomainIds && explicitDomainIds.length > 0
          ? explicitDomainIds.join(",")
          : focus.focused && focus.focused.length > 0
            ? focus.focused.map((d) => d.id).join(",")
            : undefined;
      const expand =
        parseStreamOption(flags.expand, STREAM_EXPAND_VALUES) ??
        (!flags.jsonl ? "summary" : undefined);
      // The stream leaves spam out by default but search polling returns it,
      // so ask for it: both modes show the same mail unless --spam is given.
      const spam =
        parseStreamOption(flags.spam, STREAM_SPAM_VALUES) ?? "include";
      const streamQuery: EmailsStreamQuery = {
        since: streamSince,
        ...(trimmedTo ? { recipient: trimmedTo } : {}),
        ...(domainIds ? { domain_ids: domainIds } : {}),
        ...(threadId ? { thread_id: threadId } : {}),
        ...(expand ? { expand } : {}),
        ...(flags["max-chars"] !== undefined
          ? { max_chars: flags["max-chars"] }
          : {}),
        spam,
      };

      const apiConfig =
        typeof apiClient.getConfig === "function"
          ? apiClient.getConfig()
          : undefined;
      const streamClient = new PrimitiveClient({
        apiBaseUrl:
          typeof apiConfig?.baseUrl === "string" && apiConfig.baseUrl.length > 0
            ? apiConfig.baseUrl
            : auth.apiBaseUrl,
        ...(apiConfig?.auth !== undefined
          ? { auth: apiConfig.auth }
          : auth.apiKey !== undefined
            ? { apiKey: auth.apiKey }
            : {}),
        ...(apiConfig?.headers !== undefined
          ? { headers: apiConfig.headers }
          : {}),
        fetch: authenticated.fetch ?? apiConfig?.fetch ?? globalThis.fetch,
      });

      const controller = new AbortController();
      let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
      const onSignal = () => {
        controller.abort();
      };
      process.on("SIGINT", onSignal);
      process.on("SIGTERM", onSignal);
      const armDeadlineTimer = () => {
        if (deadline === null || controller.signal.aborted) return;
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
          controller.abort();
          return;
        }
        deadlineTimer = setTimeout(
          () => {
            if (Date.now() < deadline) {
              armDeadlineTimer();
              return;
            }
            controller.abort();
          },
          Math.min(remainingMs, MAX_TIMEOUT_MS),
        );
      };
      armDeadlineTimer();

      // Search cannot count by --spam or --thread-id, so a count would not match the watch.
      let elsewhereTimer: ReturnType<typeof setInterval> | undefined;
      const stopElsewhereChecks = () => {
        clearInterval(elsewhereTimer);
        elsewhereTimer = undefined;
      };
      if (!elsewhereNoted && spam === "include" && !threadId) {
        elsewhereTimer = setInterval(() => {
          void noteMailElsewhere(
            pollingSince,
            () => elsewhereTimer !== undefined,
          ).then(() => {
            if (elsewhereNoted) stopElsewhereChecks();
          });
        }, ELSEWHERE_CHECK_MS);
        elsewhereTimer.unref?.();
      }

      // A saved user login sends a short-lived token that its fetch replaces
      // only when a request gets a 401. An open stream reports the expiry as an
      // in-stream error instead, so reopening from the last cursor renews it.
      const renewsToken = auth.credentials?.auth_method === "user_grant";
      let everReady = false;
      // Whether the current connection is ready. An expired token reopens the
      // stream only then, so a reopen that never gets ready is not repeated.
      let connectionReady = false;
      let lastCursor: string | null = null;
      let lastReopenAt = Number.NEGATIVE_INFINITY;

      try {
        while (true) {
          try {
            for await (const { email } of streamClient.emails.stream(
              streamQuery,
              {
                signal: controller.signal,
                ...(lastCursor !== null ? { lastEventId: lastCursor } : {}),
                onStatus: (status) => {
                  lastCursor = status.cursor ?? lastCursor;
                  if (status.type === "ready") {
                    everReady = true;
                    connectionReady = true;
                  } else if (status.type === "reconnecting") {
                    connectionReady = false;
                    if (status.error !== undefined || status.reason === "eof") {
                      process.stderr.write(
                        `Reconnecting stream (attempt ${status.attempt})...\n`,
                      );
                    }
                  }
                },
              },
            )) {
              if (seenIds.has(email.id)) continue;
              seenIds.add(email.id);
              stopElsewhereChecks();
              if (emitEmail(email)) {
                controller.abort();
                return;
              }
            }
            return;
          } catch (error) {
            if (controller.signal.aborted || isAbortError(error)) return;
            if (!(error instanceof PrimitiveApiError)) throw error;

            if (
              renewsToken &&
              connectionReady &&
              error.code === "unauthorized"
            ) {
              connectionReady = false;
              // The first reopen is immediate; a server that keeps accepting
              // and then refusing the token is not hammered.
              const waitMs = lastReopenAt + MIN_REOPEN_INTERVAL_MS - Date.now();
              if (waitMs > 0) {
                await delay(waitMs, undefined, {
                  signal: controller.signal,
                }).catch(() => {});
                if (controller.signal.aborted) return;
              }
              lastReopenAt = Date.now();
              continue;
            }

            if (
              !everReady &&
              seenIds.size === 0 &&
              !hasStreamOnlyFlags &&
              isStreamEndpointMissing(error)
            ) {
              // Continue with search polling below.
              break;
            }

            const payload = extractStreamErrorPayload(error);
            writeErrorWithHints(payload, undefined, { auth });
            surfaceUnauthorizedHint({
              auth,
              baseUrlOverridden,
              configDir: this.config.configDir,
              payload,
            });
            process.exitCode = 1;
            return;
          }
        }
      } finally {
        stopElsewhereChecks();
        if (deadlineTimer !== undefined) clearTimeout(deadlineTimer);
        process.off("SIGINT", onSignal);
        process.off("SIGTERM", onSignal);
      }
    }

    const since = pollingSince;
    let cursor: string | null = null;
    // Consecutive transient failures, for backoff.
    let failures = 0;
    // Re-reads behind the cursor, once it has passed some mail.
    let reread: LateMailReread | null = null;

    while (deadline === null || Date.now() < deadline) {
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
      // Idle: mail that became readable after the cursor passed its place.
      const recent =
        !cursorAdvanced && reread?.due()
          ? await reread.read({
              apiClient,
              filters,
              since,
              fetchPage: fetchEmailSearchPage,
            })
          : { rows: [] };

      for (const email of collectNewAcceptedEmails(
        [...page.rows, ...recent.rows],
        seenIds,
      )) {
        if (emitEmail(email)) return;
      }

      if (Date.now() - elsewhereCheckedAt >= ELSEWHERE_CHECK_MS)
        await noteMailElsewhere(since);

      if (cursorAdvanced) continue;
      if (!(await waitOutRetryAfter(recent.failed, { deadline }))) break;
      if (deadline !== null && Date.now() >= deadline) break;
      await sleep(flags.interval * 1000);
    }
  }
}

export default EmailsWatchCommand;
