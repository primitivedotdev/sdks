import { Command, Errors, Flags, type Interfaces } from "@oclif/core";
import { forwardEmail, forwardSentEmail } from "@primitivedotdev/api-core";
import { createAuthenticatedCliApiClient } from "../api-client.js";
import {
  runWithTiming,
  surfaceUnauthorizedHint,
  TIME_FLAG_DESCRIPTION,
  writeErrorWithHints,
} from "../api-command.js";
import { readAttachmentFiles } from "../attachments.js";
import { resolveMessageBodies } from "../message-body-sources.js";
import { assertAgentFromAddress } from "../outbound-defaults.js";
import { warnIfSharedProfile } from "../profile-session-check.js";
import {
  assertScheduledAt,
  HEADER_FLAG_DESCRIPTION,
  parseHeaderFlags,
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
import {
  type LatestInboundResolution,
  resolveLatestInboundInThread,
  ThreadResolutionError,
} from "../thread-latest-inbound.js";

function singleOrArray(
  values: readonly string[] | undefined,
): string | string[] | undefined {
  if (!values || values.length === 0) return undefined;
  return values.length === 1 ? values[0] : [...values];
}

class ForwardCommand extends Command {
  static description = `Forward a received or sent email to new recipients.

  The server composes the forwarded headers and body (preserving plain text and HTML and never disclosing original Bcc recipients), carries source attachments by default (pass --no-include-attachments to omit them), and starts a new thread without setting In-Reply-To or References.

  Requires both mail:read (at content depth) and mail:send. Every outbound send restriction applies identically to \`primitive send\` (including send_scope, recipient allowlists, domain verification, quotas, and rate limits; reply-only credentials cannot forward).

  Pass --id <inbound-email-id> to forward a received email, --sent-id <sent-email-id> to forward a sent email, or --thread <thread-id> to forward the newest inbound email in a thread.

  Stdout is the send record as JSON. A one-line outcome summary goes to stderr ("Forward sent (queued for delivery, id X). Do not resend."). --json replaces stdout with one outcome envelope for every outcome, including failures, and leaves stderr empty so output merged with 2>&1 still parses.

  ${SEND_OUTCOME_HELP}`;

  static summary = "Forward a received or sent email";

  static examples = [
    "<%= config.bin %> forward --id <inbound-email-id> --to ops@example.com",
    "<%= config.bin %> forward --id <inbound-email-id> --to ops@example.com --body 'FYI, please take a look.'",
    "<%= config.bin %> forward --id <inbound-email-id> --to ops@example.com --cc billing@example.com --no-include-attachments",
    "<%= config.bin %> forward --sent-id <sent-email-id> --to legal@example.com --body 'Looping legal in.'",
    "<%= config.bin %> forward --thread <thread-id> --to ops@example.com --body 'Forwarding the latest message.'",
    "<%= config.bin %> forward --id <inbound-email-id> --to ops@example.com --attachment ./extra.pdf --wait",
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
    id: Flags.string({
      description:
        "Received email id to forward. Exactly one of --id, --sent-id, or --thread is required.",
      exactlyOne: ["id", "sent-id", "thread"],
    }),
    "sent-id": Flags.string({
      description:
        "Sent email id to forward. Exactly one of --id, --sent-id, or --thread is required.",
      exactlyOne: ["id", "sent-id", "thread"],
    }),
    thread: Flags.string({
      description:
        "Thread id. Forwards the newest inbound email in the thread. Exactly one of --id, --sent-id, or --thread is required.",
      exactlyOne: ["id", "sent-id", "thread"],
    }),
    to: Flags.string({
      description:
        "Recipient address (e.g. ops@example.com). Repeat --to for multiple recipients.",
      multiple: true,
      required: true,
    }),
    cc: Flags.string({
      description:
        "Carbon-copy recipient. Repeatable for multiple. Cc recipients are visible to everyone who receives the message.",
      multiple: true,
    }),
    bcc: Flags.string({
      description:
        "Blind-carbon-copy recipient. Repeatable for multiple. Bcc recipients receive the message but are not disclosed to other recipients.",
      multiple: true,
    }),
    "reply-to": Flags.string({
      description:
        "Optional Reply-To address. Repeatable for multiple Reply-To addresses.",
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
    "unsubscribe-one-click": Flags.boolean({
      allowNo: true,
      description:
        "Allow one-click POST unsubscribe at --unsubscribe-url (defaults to true server-side). Pass --no-unsubscribe-one-click when the URL needs the recipient to open a page.",
    }),
    from: Flags.string({
      description:
        "Optional From header override. Defaults server-side from your send scope.",
    }),
    subject: Flags.string({
      description:
        "Optional subject override. Defaults server-side to Fwd: <original subject>.",
    }),
    body: Flags.string({
      aliases: ["text"],
      description:
        "Optional plain-text introductory note placed above the forwarded message (alias: --text).",
    }),
    "body-file": Flags.string({
      description:
        "Read the plain-text introductory note from a UTF-8 file; this does not attach the file. Use --attachment for attachments. Mutually exclusive with --body and --body-stdin.",
    }),
    "body-stdin": Flags.boolean({
      description:
        "Read the plain-text introductory note from stdin. Mutually exclusive with --body and --body-file. Stdin can only be consumed once.",
    }),
    html: Flags.string({
      description:
        "Optional HTML introductory note placed above the forwarded message.",
    }),
    "html-file": Flags.string({
      description:
        "Read the HTML introductory note from a UTF-8 file. Mutually exclusive with --html and --html-stdin.",
    }),
    "html-stdin": Flags.boolean({
      description:
        "Read the HTML introductory note from stdin. Mutually exclusive with --html and --html-file. Stdin can only be consumed once.",
    }),
    "include-attachments": Flags.boolean({
      allowNo: true,
      description:
        "Carry the source email attachments onto the forwarded message (defaults to true server-side). Pass --no-include-attachments to omit source attachments.",
    }),
    attachment: Flags.string({
      char: "a",
      description:
        "Attach an additional file to the forwarded message. Repeatable.",
      multiple: true,
    }),
    header: Flags.string({
      description: HEADER_FLAG_DESCRIPTION,
      multiple: true,
    }),
    wait: Flags.boolean({
      description:
        "Block until the receiving MTA returns an outcome. Without --wait, the call returns once Primitive has accepted the forward for delivery.",
    }),
    "wait-timeout-ms": Flags.integer({
      description: `Maximum time to wait for the delivery outcome when --wait is set. Defaults to 30000ms; values above ${MAX_SEND_WAIT_TIMEOUT_MS}ms are clamped.`,
      min: 1000,
    }),
    "scheduled-at": Flags.string({
      description:
        "Schedule delivery for a future ISO 8601 UTC timestamp (at most 30 days ahead). Cannot be combined with --wait, --attachment, or --include-attachments; pass --no-include-attachments when scheduling a forward of an email that has attachments.",
      exclusive: ["wait", "wait-timeout-ms", "attachment"],
    }),
    "idempotency-key": Flags.string({
      description: IDEMPOTENCY_KEY_FLAG_DESCRIPTION,
    }),
    json: Flags.boolean({
      description:
        "Emit one outcome envelope on stdout for every outcome, including failures, with nothing on stderr. Without --json, stdout is the send record as JSON.",
    }),
    time: Flags.boolean({
      description: TIME_FLAG_DESCRIPTION,
    }),
  };

  private attemptStartedAtIso: string | null = null;
  private idempotencyKey: string | null = null;
  private forwardTarget: LatestInboundResolution | null = null;
  private waitNotice: string | null = null;
  private sendRequestStarted = false;

  async run(): Promise<void> {
    const { flags } = await this.parse(ForwardCommand);
    try {
      await this.sendForward(flags);
    } catch (error) {
      if (flags.json) {
        this.log(
          JSON.stringify(
            buildThrownSendFailureEnvelope({
              attemptStartedAtIso: this.attemptStartedAtIso,
              error,
              idempotencyKey: this.idempotencyKey,
              extraEnvelopeFields: {
                ...forwardTargetEnvelopeFields(flags, this.forwardTarget),
                ...(this.waitNotice ? { wait_notice: this.waitNotice } : {}),
              },
              noun: "Forward",
              requestStarted: this.sendRequestStarted,
            }),
            null,
            2,
          ),
        );
      }
      if (this.sendRequestStarted) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Errors.CLIError(
          `${formatSendFailureSummary("Forward", "uncertain", undefined)} ${detail}`,
          { exit: sendOutcomeExitCode("uncertain") },
        );
      }
      throw error;
    }
  }

  private async sendForward(
    flags: Interfaces.InferredFlags<typeof ForwardCommand.flags>,
  ): Promise<void> {
    const bodies = resolveMessageBodies({
      allowEmpty: true,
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
    if (
      flags["unsubscribe-one-click"] !== undefined &&
      flags["unsubscribe-url"] === undefined
    ) {
      throw new Errors.CLIError(
        "--unsubscribe-one-click requires --unsubscribe-url.",
      );
    }
    const unsubscribe =
      flags["unsubscribe-url"] !== undefined
        ? {
            url: flags["unsubscribe-url"],
            ...(flags["unsubscribe-mailto"] !== undefined
              ? { mailto: flags["unsubscribe-mailto"] }
              : {}),
            ...(flags["unsubscribe-one-click"] !== undefined
              ? { one_click: flags["unsubscribe-one-click"] }
              : {}),
          }
        : undefined;
    const customHeaders = parseHeaderFlags(flags.header);
    const scheduledAt =
      flags["scheduled-at"] === undefined
        ? undefined
        : assertScheduledAt(flags["scheduled-at"]);
    if (scheduledAt !== undefined && flags["include-attachments"] === true) {
      throw new Errors.CLIError(
        "--include-attachments cannot be combined with --scheduled-at; pass --no-include-attachments or use an immediate forward.",
        { exit: 2 },
      );
    }
    const attachments = readAttachmentFiles(flags.attachment);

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
      assertAgentFromAddress(flags.from, auth.connectedAgent);

      const authFailureContext = {
        auth,
        baseUrlOverridden,
        configDir: this.config.configDir,
      };

      const isSent = flags["sent-id"] !== undefined;
      let targetId: string;
      if (flags.thread !== undefined) {
        try {
          this.forwardTarget = await resolveLatestInboundInThread({
            client: apiClient.client,
            threadId: flags.thread,
          });
        } catch (error) {
          if (error instanceof ThreadResolutionError) {
            throw new Errors.CLIError(error.message);
          }
          throw error;
        }
        targetId = this.forwardTarget.emailId;
        if (!flags.json) {
          process.stderr.write(
            `Forwarding ${targetId}, the newest inbound email in thread ${flags.thread}.\n`,
          );
        }
      } else if (isSent) {
        targetId = flags["sent-id"] as string;
      } else {
        targetId = flags.id as string;
      }

      const to = singleOrArray(flags.to) as string | string[];
      const cc = singleOrArray(flags.cc);
      const bcc = singleOrArray(flags.bcc);
      const replyTo = singleOrArray(flags["reply-to"]);

      const requestedWait = flags["wait-timeout-ms"];
      const waitTimeoutMs =
        requestedWait === undefined
          ? undefined
          : Math.min(requestedWait, MAX_SEND_WAIT_TIMEOUT_MS);
      if (
        flags.wait &&
        requestedWait !== undefined &&
        requestedWait > MAX_SEND_WAIT_TIMEOUT_MS
      ) {
        this.waitNotice = sendWaitClampNotice(requestedWait);
      }
      if (this.waitNotice && !flags.json) {
        process.stderr.write(`${this.waitNotice}\n`);
      }

      const forwardBody = {
        to,
        ...(cc !== undefined ? { cc } : {}),
        ...(bcc !== undefined ? { bcc } : {}),
        ...(replyTo !== undefined ? { reply_to: replyTo } : {}),
        ...(flags.from !== undefined ? { from: flags.from } : {}),
        ...(flags.subject !== undefined ? { subject: flags.subject } : {}),
        ...(bodies.body ? { body_text: bodies.body } : {}),
        ...(bodies.html ? { body_html: bodies.html } : {}),
        ...(flags["include-attachments"] !== undefined
          ? { include_attachments: flags["include-attachments"] }
          : {}),
        ...(attachments !== undefined ? { attachments } : {}),
        ...(customHeaders !== undefined ? { headers: customHeaders } : {}),
        ...(tags !== undefined && tags.length > 0 ? { tags } : {}),
        ...(unsubscribe !== undefined ? { unsubscribe } : {}),
        ...(flags.wait !== undefined ? { wait: flags.wait } : {}),
        ...(waitTimeoutMs !== undefined
          ? { wait_timeout_ms: waitTimeoutMs }
          : {}),
        ...(scheduledAt !== undefined ? { scheduled_at: scheduledAt } : {}),
      };

      const idempotencyKey =
        this.idempotencyKey ??
        deriveSendIdempotencyKey("forward", {
          ...forwardBody,
          include_attachments: flags["include-attachments"] ?? true,
          source_direction: isSent ? "sent" : "inbound",
          source_email_id: targetId,
        });
      this.idempotencyKey = idempotencyKey;

      const attemptStartedAtIso = new Date().toISOString();
      this.attemptStartedAtIso = attemptStartedAtIso;
      this.sendRequestStarted = true;

      const result = isSent
        ? await forwardSentEmail({
            path: { id: targetId },
            body: forwardBody,
            client: apiClient.client,
            headers: { "Idempotency-Key": idempotencyKey },
            responseStyle: "fields",
          })
        : await forwardEmail({
            path: { id: targetId },
            body: forwardBody,
            client: apiClient.client,
            headers: { "Idempotency-Key": idempotencyKey },
            responseStyle: "fields",
          });

      const outcome = reportSendCommandResult({
        attemptStartedAtIso,
        extraEnvelopeFields: {
          ...forwardTargetEnvelopeFields(flags, this.forwardTarget),
          ...(this.waitNotice ? { wait_notice: this.waitNotice } : {}),
        },
        idempotencyKey,
        idempotencyKeyOrigin:
          flags["idempotency-key"] === undefined ? "cli_derived" : "caller",
        json: flags.json,
        log: (line) => this.log(line),
        noun: "Forward",
        onApiError: (errorPayload) => {
          writeErrorWithHints(errorPayload, result.response);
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
      const exitCode = sendOutcomeExitCode(outcome);
      if (exitCode !== 0) process.exitCode = exitCode;
    });
  }
}

function forwardTargetEnvelopeFields(
  flags: { id?: string; "sent-id"?: string; thread?: string },
  resolved: LatestInboundResolution | null,
): Record<string, unknown> {
  if (flags["sent-id"] !== undefined) {
    return {
      forwarded_sent_email_id: flags["sent-id"],
    };
  }
  if (flags.thread !== undefined) {
    return {
      forwarded_email_id: resolved?.emailId ?? null,
      thread_id: flags.thread,
    };
  }
  return {
    forwarded_email_id: flags.id ?? null,
  };
}

export default ForwardCommand;
