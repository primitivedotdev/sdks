import { Command, Errors, Flags, type Interfaces } from "@oclif/core";
import { sendEmail } from "@primitivedotdev/api-core";
import { createAuthenticatedCliApiClient } from "../api-client.js";
import {
  runWithTiming,
  surfaceUnauthorizedHint,
  TIME_FLAG_DESCRIPTION,
  writeErrorWithHints,
} from "../api-command.js";
import { readAttachmentFiles } from "../attachments.js";
import {
  type HaltedAutoWorking,
  haltAutoWorking,
  restoreAutoWorking,
} from "../auto-signals.js";
import {
  buildFyiMessageContent,
  FYI_FLAG_DESCRIPTION,
  FyiMessageError,
  uuidsFromSeed,
} from "../fyi-message.js";
import { resolveMessageBodies } from "../message-body-sources.js";
import {
  assertAgentFromAddress,
  type DefaultFrom,
  deriveSubject,
  fromLine,
  resolveDefaultFrom,
} from "../outbound-defaults.js";
import { warnIfSharedProfile } from "../profile-session-check.js";
import {
  formatRepeatStarted,
  repeatFlags,
  repeatFromFlags,
  writeRepeatErrorHint,
} from "../repeat-flags.js";
import {
  assertScheduledAt,
  HEADER_FLAG_DESCRIPTION,
  parseHeaderFlags,
  SCHEDULED_AT_FLAG_DESCRIPTION,
  sendOptionsValidationHint,
} from "../send-options.js";
import {
  assertValidIdempotencyKey,
  buildThrownSendFailureEnvelope,
  deriveSendIdempotencyKey,
  formatSendFailureSummary,
  IDEMPOTENCY_KEY_FLAG_DESCRIPTION,
  MAX_SEND_WAIT_TIMEOUT_MS,
  reportSendCommandResult,
  SEND_OUTCOME_HELP,
  sendOutcomeExitCode,
  sendWaitClampNotice,
} from "../send-outcome.js";

// `primitive send` is the agent-grade shortcut for the most common
// case: send a fresh outbound email. It wraps `sending:send`
// with two ergonomic defaults that the underlying operation can't
// express through manifest-driven flag generation alone:
//
//   1. `--from` defaults by credential when omitted
//      (resolveDefaultFrom in outbound-defaults.ts), as the API answers it
//      (GET /v1/whoami/send-from) or, against an older API: a connected agent
//      sends as its agent address, a person's own login as their member
//      address when the API would let them send from it, and an org or
//      function key whose grant names exactly one address as that
//      address. Anything else gets no default: the command lists what
//      the credential may send from and asks for --from, or, for a
//      credential without mail:send, names that permission. The From is
//      never guessed from the organization's domains, as agent@ at the
//      first verified one used to be.
//   2. `--subject` defaults to the first non-empty line of the body
//      (capped). Empty subjects get spam-scored, so we always emit
//      something. Callers who want full control pass --subject.
//
// `--body` here is the message body (text). The full `send`
// operation distinguishes `body_text` and `body_html`; this
// shortcut keeps it simple by exposing `--body` for text and
// `--html` for the HTML alternative. Users who need both can pass
// both flags or fall back to `sending:send` for the full
// flag list.
//
// `--attachment` reads file bytes and sends them as MIME attachments.
// `--body-file` reads a file as message text; it never attaches that
// file.
//
// Compared to `swaks` (which agents likely have in their training
// data): this is `swaks`-shaped on purpose so an agent
// pattern-matching from there lands in the happy path. We just
// don't need swaks's `--server` / `--auth-*` flags because the
// HTTPS bearer auth is implicit: saved OAuth login or an explicit API key.

class SendCommand extends Command {
  static description =
    `Send an outbound email. Agent-grade shortcut for \`sending send\` with sensible defaults.

  --from defaults by credential when omitted: a connected agent sends as
  its agent address; your own login sends as your member address (the one
  \`primitive account whoami\` reports) when you may send from it; a key
  whose grant names exactly one address sends from that address. Otherwise
  there is no default: the command lists the addresses you may send from
  and asks for --from. A credential without mail:send is refused with
  grant_forbidden naming mail:send instead, since no --from would help.
  Without --json, stderr names the From it used.
  --subject defaults to the first line of the body when omitted.
  --attachment attaches a file; repeat it to attach multiple files.
  --header adds a custom header such as "X-Campaign-Id: spring-sale";
  repeat it for more. The server decides which names are allowed.
  --scheduled-at sends at a later time instead of now. The summary
  then says the message is scheduled and how to cancel it with
  \`primitive sent cancel\`.
  --fyi (with --in-reply-to) sends an informational acknowledgement of
  that message that receivers do not wake for. To answer an inbound
  email you received, prefer \`primitive reply --id <id> --fyi\`.

  For the full flag set (custom message-id threading on the wire,
  references arrays, etc.), use \`primitive sending send\`.

  Stdout is the send record as JSON. Stderr names the From used, then a
  one-line outcome summary ("Message sent (queued for delivery, id X). Do
  not resend.").
  A queued status means the message was accepted and is on its way;
  it is not a failure. --json replaces stdout with one envelope
  { outcome, exit_code, outcome_message, sent_email_id, idempotency_key,
  sent, http_status, error, follow_up_commands, from } for every outcome,
  including failures, and leaves stderr empty, so output merged with
  2>&1 still parses. If the outcome is uncertain, reconcile with
  \`primitive sent get --idempotency-key <key>\` before retrying.

  ${SEND_OUTCOME_HELP}`;

  static summary = "Send an email (simplified, agent-friendly)";

  static examples = [
    "<%= config.bin %> send --to alice@example.com --body 'Hi Alice!'",
    "<%= config.bin %> send --to alice@example.com --body-file ./message.txt",
    "<%= config.bin %> send --to alice@example.com --body 'See attached.' --attachment ./report.pdf",
    "<%= config.bin %> send --to alice@example.com --from support@yourcompany.com --subject 'Quick question' --body 'Are you free Thursday?'",
    "<%= config.bin %> send --to alice@example.com --html '<p>Hello!</p>'",
    "<%= config.bin %> send --to alice@example.com --cc bob@example.com --bcc audit@example.com --body 'Loop bob in; audit copy stays hidden.'",
    "<%= config.bin %> send --to alice@example.com --body 'Confirmed' --wait",
    "<%= config.bin %> send --to alice@example.com --body 'Spring sale' --header 'X-Campaign-Id: spring-sale' --header 'Auto-Submitted: auto-generated'",
    "<%= config.bin %> send --to alice@example.com --body 'Reminder: standup' --scheduled-at 2026-10-09T17:00:00Z --idempotency-key standup-2026-10-09",
    "<%= config.bin %> send --to alice@example.com --in-reply-to '<parent@example.com>' --fyi --body 'Deployed. No action needed.'",
    "<%= config.bin %> send --to inbox@your-managed-domain.primitive.email --body 'self-loop smoke test' --wait  # any *.primitive.email address routes back to the sending account; useful for proving outbound + inbound work end-to-end",
  ];

  static flags = {
    "api-key": Flags.string({
      description:
        "Primitive API key override (defaults to PRIMITIVE_API_KEY or saved OAuth login credentials)",
      env: "PRIMITIVE_API_KEY",
    }),
    "api-base-url": Flags.string({
      description:
        "Override the API base URL. Internal testing only; not documented to customers.",
      env: "PRIMITIVE_API_BASE_URL",
      hidden: true,
    }),
    to: Flags.string({
      description:
        "Recipient address (e.g. alice@example.com). Repeatable for multiple recipients.",
      required: true,
      multiple: true,
    }),
    from: Flags.string({
      description:
        "Sender address. Without it: a connected agent's own address, your member address on your own login, or a key's one granted address; otherwise the command asks for --from, except that a credential without mail:send is refused by that permission.",
    }),
    subject: Flags.string({
      description:
        "Subject line. Defaults to the first line of --body / --html when omitted.",
    }),
    body: Flags.string({
      aliases: ["text"],
      description:
        "Plain-text message body (--text is the same flag). Either --body or --html (or both) is required.",
    }),
    "body-file": Flags.string({
      description:
        "Read the plain-text message body from a UTF-8 file. This does not attach the file; use --attachment for file attachments. Mutually exclusive with --body and --body-stdin.",
    }),
    "body-stdin": Flags.boolean({
      description:
        "Read the plain-text message body from stdin. Mutually exclusive with --body and --body-file. Stdin can only be consumed once.",
    }),
    html: Flags.string({
      description:
        "HTML message body. Either --body or --html (or both) is required.",
    }),
    "html-file": Flags.string({
      description:
        "Read the HTML message body from a UTF-8 file. Mutually exclusive with --html and --html-stdin.",
    }),
    "html-stdin": Flags.boolean({
      description:
        "Read the HTML message body from stdin. Mutually exclusive with --html and --html-file. Stdin can only be consumed once.",
    }),
    attachment: Flags.string({
      description:
        "Attach a file to the email. Repeatable. Sends file bytes as a MIME attachment; use --body-file only for message body text.",
      multiple: true,
    }),
    cc: Flags.string({
      description:
        "Carbon-copy recipient. Repeatable for multiple. Cc recipients are visible to everyone who receives the message.",
      multiple: true,
    }),
    bcc: Flags.string({
      description:
        "Blind-carbon-copy recipient. Repeatable for multiple. Bcc recipients receive the message but are not disclosed to the other recipients.",
      multiple: true,
    }),
    "reply-to": Flags.string({
      description: "Reply-To address. Repeatable (up to 10 addresses).",
      multiple: true,
    }),
    tag: Flags.string({
      description:
        "Key-value tag in key=value form (for example --tag campaign=q4). Repeatable.",
      multiple: true,
    }),
    "unsubscribe-url": Flags.string({
      description:
        "HTTPS URL for List-Unsubscribe (supports one-click POST unsubscribe).",
    }),
    "unsubscribe-mailto": Flags.string({
      description:
        "Email address for mailto: List-Unsubscribe (without the mailto: prefix).",
    }),
    "in-reply-to": Flags.string({
      description:
        "Message-Id of the parent email when threading a reply on the wire. For replying to an inbound message you received, prefer `primitive reply --id <inbound-id>`.",
    }),
    references: Flags.string({
      description:
        "Parent Message-Id values for the References header. Repeatable.",
      multiple: true,
    }),
    "if-latest-message-id": Flags.string({
      description:
        "Send only if this message id is still the newest message in the thread, as your credential sees it (received or sent, in the order messages joined the thread). Otherwise nothing is sent and the command exits 1 with error code latest_message_mismatch and the current newest id in error.details.latest_message_id. Pass latest_message_id from `primitive emails conversation`. Cannot be combined with a repeat. Requires --in-reply-to, which names the thread.",
      dependsOn: ["in-reply-to"],
    }),
    fyi: Flags.boolean({
      description: `${FYI_FLAG_DESCRIPTION} Requires --in-reply-to, the Message-Id being acknowledged.`,
      dependsOn: ["in-reply-to"],
      exclusive: ["html", "html-file", "html-stdin", "attachment"],
    }),
    wait: Flags.boolean({
      description:
        "Block until the receiving MTA returns an outcome. Without --wait, the call returns once Primitive has accepted the message for delivery.",
    }),
    "wait-timeout-ms": Flags.integer({
      description: `Maximum time to wait for the delivery outcome when --wait is set. Defaults to 30000ms; the server waits at most ${MAX_SEND_WAIT_TIMEOUT_MS}ms, so a longer value is shortened to that with a notice. This waits for delivery, not for a reply: to wait for the recipient's answer, run \`primitive emails wait --reply-to-sent-email-id <sent id> --from <recipient> --timeout <seconds>\` after sending.`,
      min: 1,
    }),
    "idempotency-key": Flags.string({
      description: IDEMPOTENCY_KEY_FLAG_DESCRIPTION,
    }),
    header: Flags.string({
      description: HEADER_FLAG_DESCRIPTION,
      multiple: true,
    }),
    "scheduled-at": Flags.string({
      description: SCHEDULED_AT_FLAG_DESCRIPTION,
      exclusive: [
        "wait",
        "wait-timeout-ms",
        "attachment",
        "fyi",
        "if-latest-message-id",
      ],
    }),
    json: Flags.boolean({
      description:
        "Emit one outcome envelope { outcome, exit_code, outcome_message, sent_email_id, idempotency_key, sent, http_status, error, follow_up_commands, from } on stdout for every outcome, including failures, with nothing on stderr. Without --json, stdout is the send record as before.",
    }),
    time: Flags.boolean({
      description: TIME_FLAG_DESCRIPTION,
    }),
    ...repeatFlags(
      ["fyi", "attachment", "cc", "bcc"],
      "Needs exactly one --to recipient in your organization, and no --cc, --bcc, --attachment or --fyi.",
    ),
  };

  private attemptStartedAtIso: string | null = null;
  private idempotencyKey: string | null = null;
  private sendRequestStarted = false;
  /** Set when --wait-timeout-ms was shortened to the server's limit. */
  private waitNotice: string | null = null;
  /** The From this send uses, once it is known; null before that. */
  private resolvedFrom: string | null = null;

  async run(): Promise<void> {
    const { flags } = await this.parse(SendCommand);
    this.resolvedFrom = flags.from ?? null;
    try {
      await this.sendMessage(flags);
    } catch (error) {
      // --json owes stdout an envelope for every outcome, including a
      // failure that threw instead of returning an API result.
      if (flags.json) {
        this.log(
          JSON.stringify(
            buildThrownSendFailureEnvelope({
              attemptStartedAtIso: this.attemptStartedAtIso,
              error,
              idempotencyKey: this.idempotencyKey,
              noun: "Message",
              requestStarted: this.sendRequestStarted,
              extraEnvelopeFields: {
                from: this.resolvedFrom,
                ...(this.waitNotice ? { wait_notice: this.waitNotice } : {}),
              },
            }),
            null,
            2,
          ),
        );
      }
      if (this.sendRequestStarted) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Errors.CLIError(
          `${formatSendFailureSummary("Message", "uncertain", undefined)} ${detail}`,
          { exit: sendOutcomeExitCode("uncertain") },
        );
      }
      throw error;
    }
  }

  private async sendMessage(
    flags: Interfaces.InferredFlags<typeof SendCommand.flags>,
  ): Promise<void> {
    const fyiWithoutBody =
      flags.fyi &&
      flags.body === undefined &&
      flags["body-file"] === undefined &&
      !flags["body-stdin"];
    const bodies = fyiWithoutBody
      ? { kind: "ok" as const, body: undefined, html: undefined }
      : resolveMessageBodies({
          body: flags.body,
          bodyFile: flags["body-file"],
          bodyStdin: flags["body-stdin"],
          html: flags.html,
          htmlFile: flags["html-file"],
          htmlStdin: flags["html-stdin"],
        });
    if (bodies.kind === "error") {
      throw new Errors.CLIError(bodies.message);
    }
    if (flags["idempotency-key"] !== undefined) {
      this.idempotencyKey = assertValidIdempotencyKey(flags["idempotency-key"]);
    }
    const toRecipients = flags.to;
    if (flags.fyi && toRecipients.length > 1) {
      throw new Errors.CLIError("--fyi supports only a single --to recipient.");
    }
    const toWire: string | string[] =
      toRecipients.length === 1 ? toRecipients[0] : toRecipients;
    const replyToWire: string | string[] | undefined =
      flags["reply-to"] === undefined || flags["reply-to"].length === 0
        ? undefined
        : flags["reply-to"].length === 1
          ? flags["reply-to"][0]
          : flags["reply-to"];
    const tags = flags.tag?.map((raw) => {
      const sep = raw.indexOf("=");
      if (sep <= 0) {
        throw new Errors.CLIError(
          `Invalid --tag "${raw}". Expected key=value.`,
        );
      }
      return { name: raw.slice(0, sep), value: raw.slice(sep + 1) };
    });
    if (
      flags["unsubscribe-mailto"] !== undefined &&
      flags["unsubscribe-url"] === undefined
    ) {
      throw new Errors.CLIError(
        "--unsubscribe-mailto requires --unsubscribe-url.",
      );
    }
    const unsubscribe =
      flags["unsubscribe-url"] !== undefined
        ? {
            url: flags["unsubscribe-url"],
            ...(flags["unsubscribe-mailto"] !== undefined
              ? { mailto: flags["unsubscribe-mailto"] }
              : {}),
          }
        : undefined;
    const customHeaders = parseHeaderFlags(flags.header);
    const scheduledAt =
      flags["scheduled-at"] === undefined
        ? undefined
        : assertScheduledAt(flags["scheduled-at"]);
    const attachments = readAttachmentFiles(flags.attachment);
    const repeat = repeatFromFlags(flags);

    await runWithTiming(flags.time, async () => {
      const { apiClient, auth, baseUrlOverridden } =
        await createAuthenticatedCliApiClient({
          apiKey: flags["api-key"],
          apiBaseUrl: flags["api-base-url"],
          configDir: this.config.configDir,
        });
      warnIfSharedProfile({
        configDir: this.config.configDir,
        connectedAgent: auth.connectedAgent,
      });

      const authFailureContext = {
        auth,
        baseUrlOverridden,
        configDir: this.config.configDir,
      };
      assertAgentFromAddress(flags.from, auth.connectedAgent);
      const defaulted =
        flags.from === undefined
          ? await resolveDefaultFrom(apiClient, authFailureContext, {
              to: flags.to,
            })
          : undefined;
      const from = flags.from ?? (defaulted as DefaultFrom).address;
      this.resolvedFrom = from;
      // Always say which From this send uses, and where a default came from.
      if (!flags.json)
        process.stderr.write(`${fromLine(from, defaulted?.source)}\n`);
      const subject =
        flags.subject ??
        (bodies.body
          ? deriveSubject(bodies.body)
          : flags.fyi
            ? "Re: Your message"
            : "Message");
      const plainContent: {
        body_text?: string;
        body_html?: string;
        attachments?: typeof attachments;
      } = {
        ...(bodies.body !== undefined ? { body_text: bodies.body } : {}),
        ...(bodies.html !== undefined ? { body_html: bodies.html } : {}),
        ...(attachments !== undefined ? { attachments } : {}),
      };
      const envelope = {
        from,
        to: toWire,
        ...(flags.cc !== undefined ? { cc: flags.cc } : {}),
        ...(flags.bcc !== undefined ? { bcc: flags.bcc } : {}),
        ...(replyToWire !== undefined ? { reply_to: replyToWire } : {}),
        subject,
        ...(customHeaders !== undefined ? { headers: customHeaders } : {}),
        ...(tags !== undefined && tags.length > 0 ? { tags } : {}),
        ...(unsubscribe !== undefined ? { unsubscribe } : {}),
      };
      // The server rejects a longer delivery wait outright, which would
      // cost a turn before anything is sent. Shorten it and say so.
      const requestedWait = flags["wait-timeout-ms"];
      const waitTimeoutMs =
        requestedWait === undefined
          ? undefined
          : Math.min(requestedWait, MAX_SEND_WAIT_TIMEOUT_MS);
      // Without --wait nothing waits, so the shortened value goes unnoticed.
      if (
        flags.wait &&
        requestedWait !== undefined &&
        requestedWait > MAX_SEND_WAIT_TIMEOUT_MS
      )
        this.waitNotice = sendWaitClampNotice(requestedWait);
      if (this.waitNotice && !flags.json)
        process.stderr.write(`${this.waitNotice}\n`);
      const threading = {
        ...(flags["in-reply-to"] !== undefined
          ? { in_reply_to: flags["in-reply-to"] }
          : {}),
        ...(flags.references !== undefined && flags.references.length > 0
          ? { references: flags.references }
          : {}),
        ...(flags["if-latest-message-id"] !== undefined
          ? { if_latest_message_id: flags["if-latest-message-id"] }
          : {}),
        ...(flags.wait !== undefined ? { wait: flags.wait } : {}),
        ...(waitTimeoutMs !== undefined
          ? { wait_timeout_ms: waitTimeoutMs }
          : {}),
        ...(repeat !== undefined ? { repeat } : {}),
        ...(scheduledAt !== undefined ? { scheduled_at: scheduledAt } : {}),
      };
      // An --fyi key is derived from what the caller asked for, and the
      // signal's ids are then derived from the key, so a retry sends the
      // same request under the same key and is deduplicated.
      const idempotencyKey =
        this.idempotencyKey ??
        deriveSendIdempotencyKey(
          "send",
          flags.fyi
            ? {
                ...envelope,
                fyi: true,
                ...(bodies.body !== undefined
                  ? { body_text: bodies.body.trimEnd() }
                  : {}),
                ...threading,
              }
            : { ...envelope, ...plainContent, ...threading },
        );
      this.idempotencyKey = idempotencyKey;

      let content: typeof plainContent = plainContent;
      if (flags.fyi) {
        try {
          content = buildFyiMessageContent({
            parentMessageId: flags["in-reply-to"],
            senderAddress: from,
            recipientAddress: toRecipients[0],
            note: bodies.body,
            uuid: uuidsFromSeed(idempotencyKey),
          });
        } catch (error) {
          if (error instanceof FyiMessageError)
            throw new Errors.CLIError(
              error.message.replace(
                "the email finishes processing",
                "you have the parent Message-Id",
              ),
            );
          throw error;
        }
      }
      const body = { ...envelope, ...content, ...threading };

      // A message to the sender of mail being worked on answers it.
      // A scheduled message has not reached the recipient yet, so it
      // leaves automatic working as it is.
      const halted: HaltedAutoWorking =
        scheduledAt === undefined
          ? await haltAutoWorking(
              this.config.configDir,
              {
                peers: toRecipients,
                profileName: auth.connectedAgent?.profileName,
              },
              flags.fyi ? "fyi" : "reply",
            )
          : { configDir: this.config.configDir, stops: [] };
      const attemptStartedAtIso = new Date().toISOString();
      this.attemptStartedAtIso = attemptStartedAtIso;
      this.sendRequestStarted = true;
      const result = await sendEmail({
        body,
        client: apiClient.client,
        headers: { "Idempotency-Key": idempotencyKey },
        responseStyle: "fields",
      });

      // Stdout JSON is unchanged without --json so
      // `primitive send ... | jq ...` keeps parsing; the outcome
      // (including an idempotent replay, where nothing new went out)
      // is summarised on stderr and in the exit code.
      const outcome = reportSendCommandResult({
        attemptStartedAtIso,
        extraEnvelopeFields: {
          from,
          ...(this.waitNotice ? { wait_notice: this.waitNotice } : {}),
        },
        idempotencyKey,
        idempotencyKeyOrigin:
          flags["idempotency-key"] === undefined ? "cli_derived" : "caller",
        json: flags.json,
        log: (line) => this.log(line),
        noun: "Message",
        onApiError: (errorPayload) => {
          writeErrorWithHints(errorPayload);
          writeRepeatErrorHint(errorPayload);
          const optionsHint = sendOptionsValidationHint(errorPayload, {
            headers: customHeaders,
            scheduledAt,
          });
          if (optionsHint) process.stderr.write(`${optionsHint}\n`);
          surfaceUnauthorizedHint({
            ...authFailureContext,
            payload: errorPayload,
          });
        },
        result,
        writeStderr: (chunk) => {
          process.stderr.write(chunk);
        },
      });
      const repeatLine = formatRepeatStarted(result, repeat);
      if (repeatLine) process.stderr.write(`${repeatLine}\n`);
      // A refused message reached nobody, so the sender still sees working.
      if (outcome === "not_sent") restoreAutoWorking(halted);
      const exitCode = sendOutcomeExitCode(outcome);
      if (exitCode !== 0) process.exitCode = exitCode;
    });
  }
}

export default SendCommand;
