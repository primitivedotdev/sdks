import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { hostname as osHostname, platform as osPlatform } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Command, Flags } from "@oclif/core";
import {
  type CreateAgentRequestInput,
  type CreateAgentRequestResult,
  createAgentRequest,
  createPrimitiveApiClient,
  DEFAULT_API_BASE_URL,
  type PollAgentRequestResult,
  pollAgentRequest,
} from "@primitivedotdev/api-core";
import {
  API_BASE_URL_FLAG_DESCRIPTION,
  extractErrorPayload,
  writeErrorWithHints,
} from "../api-command.js";
import {
  generateEnrollmentKeyPair,
  openEnrollmentSecret,
} from "../enrollment-crypto.js";
import { shownLine } from "../terminal-text.js";
import { listFlag, STORE_SECRET_NOTICE } from "./keys.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CANONICAL_CAPABILITIES = new Set([
  "read",
  "triage",
  "draft",
  "reply",
  "send",
]);

export type SavedEnrollmentState = {
  request_id: string;
  poll_token: string;
  public_key: string;
  private_key: string;
  approval_url: string;
  verification_code: string;
  expires_at: string;
  poll_interval_seconds: number;
  api_base_url: string;
};

/**
 * Expand capability inputs, mapping the `alert` alias to `triage,send` and
 * deduplicating while preserving order.
 */
export function expandRequestedCapabilities(
  raw: readonly string[],
): { ok: true; capabilities: string[] } | { ok: false; message: string } {
  const out: string[] = [];
  for (const entry of raw) {
    const lower = entry.trim().toLowerCase();
    if (!lower) continue;
    const expanded = lower === "alert" ? ["triage", "send"] : [lower];
    for (const cap of expanded) {
      if (!CANONICAL_CAPABILITIES.has(cap)) {
        return {
          ok: false,
          message: `Unknown capability "${entry}". Allowed values: read, triage, draft, reply, send, alert.`,
        };
      }
      if (!out.includes(cap)) out.push(cap);
    }
  }
  if (out.length === 0) {
    return {
      ok: false,
      message:
        "Pass at least one capability with --can (for example --can triage,alert,reply).",
    };
  }
  return { ok: true, capabilities: out };
}

function stateDir(configDir: string): string {
  return join(configDir, "agent-requests");
}

export function stateFilePath(configDir: string, requestId: string): string {
  if (!UUID_RE.test(requestId)) {
    throw new Error(`Invalid request id "${requestId}".`);
  }
  return join(stateDir(configDir), `${requestId.toLowerCase()}.json`);
}

function writePrivateFileAtomic(filePath: string, content: string): void {
  const resolved = resolve(filePath);
  const parent = dirname(resolved);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const tmpPath = join(
    parent,
    `.tmp-${process.pid}-${randomBytes(8).toString("hex")}`,
  );
  try {
    writeFileSync(tmpPath, content, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    chmodSync(tmpPath, 0o600);
    renameSync(tmpPath, resolved);
    chmodSync(resolved, 0o600);
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    } catch {
      // Best-effort cleanup of temp file.
    }
    throw err;
  }
}

export function saveEnrollmentState(
  configDir: string,
  state: SavedEnrollmentState,
): string {
  const dir = stateDir(configDir);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const filePath = stateFilePath(configDir, state.request_id);
  writePrivateFileAtomic(filePath, `${JSON.stringify(state, null, 2)}\n`);
  return filePath;
}

export function loadEnrollmentState(
  configDir: string,
  requestId: string,
): SavedEnrollmentState | null {
  const filePath = stateFilePath(configDir, requestId);
  if (!existsSync(filePath)) return null;
  const raw = readFileSync(filePath, "utf8");
  const parsed = JSON.parse(raw) as Partial<SavedEnrollmentState>;
  if (
    typeof parsed.request_id !== "string" ||
    typeof parsed.poll_token !== "string" ||
    typeof parsed.public_key !== "string" ||
    typeof parsed.private_key !== "string"
  ) {
    throw new Error(
      `Saved enrollment state at ${filePath} is incomplete or corrupted.`,
    );
  }
  return {
    request_id: parsed.request_id,
    poll_token: parsed.poll_token,
    public_key: parsed.public_key,
    private_key: parsed.private_key,
    approval_url: parsed.approval_url ?? "",
    verification_code: parsed.verification_code ?? "",
    expires_at: parsed.expires_at ?? "",
    poll_interval_seconds:
      typeof parsed.poll_interval_seconds === "number" &&
      parsed.poll_interval_seconds >= 1
        ? parsed.poll_interval_seconds
        : 3,
    api_base_url: parsed.api_base_url ?? DEFAULT_API_BASE_URL,
  };
}

export function deleteEnrollmentState(
  configDir: string,
  requestId: string,
): void {
  try {
    const filePath = stateFilePath(configDir, requestId);
    if (existsSync(filePath)) unlinkSync(filePath);
  } catch {
    // Best-effort cleanup of single-use enrollment keypair state.
  }
}

/** Extract `-- <cmd...>` tokens when `--secret-cmd` is passed. */
export function extractSecretCmdArgv(argv: readonly string[]): string[] {
  const sepIdx = argv.indexOf("--");
  if (sepIdx < 0) return [];
  return argv.slice(sepIdx + 1);
}

function deliverSecret(options: {
  secret: string;
  outPath?: string;
  secretCmd?: readonly string[];
  printSecret: boolean;
  json: boolean;
  metadata: Record<string, unknown>;
  log: (line: string) => void;
}): void {
  const { secret, outPath, secretCmd, printSecret, json, metadata, log } =
    options;

  if (outPath) {
    writePrivateFileAtomic(outPath, `${secret}\n`);
    if (json) {
      log(
        JSON.stringify(
          {
            ...metadata,
            secret_delivery: "file",
            secret_path: resolve(outPath),
          },
          null,
          2,
        ),
      );
      return;
    }
    log(`Approved. API key written to ${resolve(outPath)} (mode 0600).`);
    return;
  }

  if (secretCmd && secretCmd.length > 0) {
    const [program, ...args] = secretCmd;
    if (!program) {
      throw new Error("--secret-cmd requires a command after --.");
    }
    const result = spawnSync(program, args, {
      input: secret,
      stdio: json ? ["pipe", "pipe", "pipe"] : ["pipe", "inherit", "inherit"],
      shell: false,
      ...(json ? { encoding: "utf8" as const } : {}),
    });
    if (result.error) {
      throw new Error(
        `Failed to run secret command "${program}": ${result.error.message}`,
      );
    }
    if (result.status !== 0) {
      const stderrDetail =
        json && typeof result.stderr === "string" && result.stderr.trim()
          ? ` (${result.stderr.trim()})`
          : "";
      throw new Error(
        `Secret command "${program}" exited with status ${result.status ?? "unknown"}${stderrDetail}.`,
      );
    }
    if (json) {
      log(
        JSON.stringify(
          {
            ...metadata,
            secret_delivery: "secret_cmd",
            secret_cmd_program: program,
          },
          null,
          2,
        ),
      );
      return;
    }
    log(`Approved. API key piped on stdin to ${program}.`);
    return;
  }

  if (printSecret) {
    if (json) {
      log(
        JSON.stringify(
          {
            ...metadata,
            api_key: secret,
            notice: STORE_SECRET_NOTICE,
          },
          null,
          2,
        ),
      );
      return;
    }
    process.stderr.write(`${STORE_SECRET_NOTICE}\n\n`);
    log(secret);
    return;
  }

  throw new Error(
    "No secret delivery sink configured. Pass --out <path>, --secret-cmd -- <cmd...>, or --print-secret.",
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms);
  });
}

function unwrapData<T>(raw: unknown): T {
  return ((raw as { data?: T } | undefined)?.data ?? raw) as T;
}

export class AgentsRequestCommand extends Command {
  static summary = "Request a new or upgraded first-party agent";

  static description =
    `Create a pending first-party agent enrollment request, print an approval link and verification code, and wait for human approval.

No existing Primitive API key is required to run this command. The human approver reviews the requested permissions, 30-day rule preview, address claim, and recipient allowlist in the browser, types the 8-character verification code manually, and can narrow any setting before approving.

When approved, the server seals the newly minted API key to an ephemeral X25519 keypair held only by this CLI. Specify how to store the secret with one of:
  --out <path>                Write the secret to a 0600 file (recommended)
  --secret-cmd -- <cmd...>    Pipe the secret to a secret manager over stdin
  --print-secret              Print the secret once on stdout

Pass --no-wait to print the link and exit immediately; pick up the approved secret later with --resume <request-id> plus one of the secret sinks above.`;

  static examples = [
    `<%= config.bin %> agents request --name "Datadawg Watcher" --address dd_watcher@example.com --read-rule "Datadog On-Call page emails" --send-to alice@example.com,bob@example.com --can triage,alert,reply --why "Triage Datadog pages and alert on urgent ones" --out ~/.secrets/dd_watcher.key`,
    `<%= config.bin %> agents request --name "Triage Bot" --can triage --why "Classify incoming support threads" --no-wait`,
    `<%= config.bin %> agents request --resume 0f0e0d0c-0b0a-4908-8706-050403020100 --out ~/.secrets/triage.key`,
  ];

  static flags = {
    "api-base-url": Flags.string({
      description: API_BASE_URL_FLAG_DESCRIPTION,
      env: "PRIMITIVE_API_BASE_URL",
      hidden: true,
    }),
    name: Flags.string({
      description: "Display name for the requested agent identity.",
    }),
    address: Flags.string({
      description: "Optional mailbox address to claim for the agent.",
    }),
    "display-name": Flags.string({
      description:
        "Canonical From display name for the claimed address (defaults to --name).",
    }),
    "read-rule": Flags.string({
      description:
        "Plain-English description of the email rule defining which mail the agent may read.",
    }),
    "read-address": Flags.string({
      description:
        "Mailbox address to request read access to (repeatable, or comma-separated).",
      multiple: true,
    }),
    "read-domain": Flags.string({
      description:
        "Domain to request read access to (repeatable, or comma-separated).",
      multiple: true,
    }),
    "send-as": Flags.string({
      description:
        "From address the agent may initiate new mail as (repeatable, or comma-separated).",
      multiple: true,
    }),
    "send-domain": Flags.string({
      description:
        "Domain the agent may initiate new mail from (repeatable, or comma-separated).",
      multiple: true,
    }),
    "reply-as": Flags.string({
      description:
        "From address the agent may reply as (repeatable, or comma-separated).",
      multiple: true,
    }),
    "reply-domain": Flags.string({
      description:
        "Domain the agent may reply from (repeatable, or comma-separated).",
      multiple: true,
    }),
    "send-to": Flags.string({
      description:
        "Allowed recipient email addresses across To, Cc, and Bcc (repeatable, or comma-separated).",
      multiple: true,
    }),
    "allow-reply-to-sender": Flags.boolean({
      description:
        "Allow replying to the original sender in To even when --send-to is restricted.",
      default: false,
    }),
    "include-agent-addresses": Flags.boolean({
      description:
        "Automatically include this agent's active claimed addresses in its read and send scopes (pass --no-include-agent-addresses to disable).",
      allowNo: true,
      default: true,
    }),
    can: Flags.string({
      description:
        "Capabilities to request: read, triage, draft, reply, send, alert (repeatable, or comma-separated).",
      multiple: true,
    }),
    why: Flags.string({
      description: "Plain-English explanation shown to the human approver.",
    }),
    upgrade: Flags.string({
      description:
        "Existing agent UUID to request upgraded access for (shown as a diff on the approval page).",
    }),
    "no-wait": Flags.boolean({
      description:
        "Create the request, print the approval URL and verification code, and exit without polling.",
      default: false,
      exclusive: ["resume"],
    }),
    resume: Flags.string({
      description:
        "Resume polling and pick up the sealed secret for a previously created request UUID.",
      exclusive: ["no-wait"],
    }),
    out: Flags.string({
      description:
        "Write the approved API key secret directly to this file with 0600 permissions.",
    }),
    "secret-cmd": Flags.boolean({
      description:
        "Pipe the approved API key secret over stdin to the command given after `--`.",
      default: false,
    }),
    "print-secret": Flags.boolean({
      description: "Print the approved API key secret once on stdout.",
      default: false,
    }),
    json: Flags.boolean({
      description: "Print structured JSON output.",
      default: false,
    }),
  };

  async run(): Promise<void> {
    // Split out `-- <cmd...>` before oclif parses flags when --secret-cmd is used.
    const secretCmdArgv = extractSecretCmdArgv(this.argv);
    const sepIdx = this.argv.indexOf("--");
    const parseArgv = sepIdx >= 0 ? this.argv.slice(0, sepIdx) : this.argv;

    const { flags } = await this.parse(AgentsRequestCommand, parseArgv);

    const sinkCount =
      (flags.out ? 1 : 0) +
      (flags["secret-cmd"] ? 1 : 0) +
      (flags["print-secret"] ? 1 : 0);
    if (sinkCount > 1) {
      this.error(
        "Specify at most one secret sink: --out, --secret-cmd, or --print-secret.",
        { exit: 2 },
      );
    }
    if (flags["secret-cmd"] && secretCmdArgv.length === 0) {
      this.error(
        "--secret-cmd requires the target command after `--` (for example: --secret-cmd -- security add-generic-password ...).",
        { exit: 2 },
      );
    }
    if (!flags["secret-cmd"] && sepIdx >= 0 && secretCmdArgv.length > 0) {
      this.error(
        "Unexpected arguments after `--`. Pass --secret-cmd before `-- <cmd...>` to pipe the secret to a command.",
        { exit: 2 },
      );
    }
    if ((flags.resume || !flags["no-wait"]) && sinkCount === 0) {
      this.error(
        "Choose where to store the approved API key: pass --out <path>, --secret-cmd -- <cmd...>, or --print-secret (or pass --no-wait to decide later with --resume).",
        { exit: 2 },
      );
    }
    if (flags.json && !flags["no-wait"] && !flags.resume) {
      this.error(
        "--json cannot be combined with blocking approval wait because the approval link and verification code would not be emitted before polling. Run with --no-wait --json first, then resume with --resume <request_id> --out <path> --json.",
        { exit: 2 },
      );
    }

    const baseUrl =
      flags["api-base-url"]?.trim() ||
      process.env.PRIMITIVE_API_BASE_URL?.trim() ||
      DEFAULT_API_BASE_URL;

    let state: SavedEnrollmentState;

    if (flags.resume) {
      const requestId = flags.resume.trim();
      if (!UUID_RE.test(requestId)) {
        this.error("--resume expects a valid request UUID.", { exit: 2 });
      }
      const loaded = loadEnrollmentState(this.config.configDir, requestId);
      if (!loaded) {
        this.error(
          `No saved enrollment state found for request ${requestId} in ${stateDir(this.config.configDir)}.`,
          { exit: 1 },
        );
      }
      state = {
        ...loaded,
        api_base_url: flags["api-base-url"]?.trim() || loaded.api_base_url,
      };
    } else {
      const name = flags.name?.trim();
      const why = flags.why?.trim();
      if (!name) {
        this.error("--name is required unless resuming with --resume.", {
          exit: 2,
        });
      }
      if (!why) {
        this.error("--why is required unless resuming with --resume.", {
          exit: 2,
        });
      }
      if (flags.upgrade && !UUID_RE.test(flags.upgrade.trim())) {
        this.error("--upgrade expects a valid agent UUID.", { exit: 2 });
      }

      const capsResult = expandRequestedCapabilities(listFlag(flags.can));
      if (!capsResult.ok) {
        this.error(capsResult.message, { exit: 2 });
      }

      const keyPair = generateEnrollmentKeyPair();
      const readAddresses = listFlag(flags["read-address"]);
      const readDomains = listFlag(flags["read-domain"]);
      const sendAddresses = listFlag(flags["send-as"]);
      const sendDomains = listFlag(flags["send-domain"]);
      const replyAddresses = listFlag(flags["reply-as"]);
      const replyDomains = listFlag(flags["reply-domain"]);
      const allowedRecipients = listFlag(flags["send-to"]);

      const body: CreateAgentRequestInput = {
        name,
        ...(flags.address?.trim() ? { address: flags.address.trim() } : {}),
        ...(flags["display-name"]?.trim()
          ? { display_name: flags["display-name"].trim() }
          : {}),
        ...(flags["read-rule"]?.trim()
          ? { read_rule_description: flags["read-rule"].trim() }
          : {}),
        ...(readAddresses.length > 0 ? { read_addresses: readAddresses } : {}),
        ...(readDomains.length > 0 ? { read_domains: readDomains } : {}),
        ...(sendAddresses.length > 0 ? { send_addresses: sendAddresses } : {}),
        ...(sendDomains.length > 0 ? { send_domains: sendDomains } : {}),
        ...(replyAddresses.length > 0
          ? { reply_addresses: replyAddresses }
          : {}),
        ...(replyDomains.length > 0 ? { reply_domains: replyDomains } : {}),
        ...(allowedRecipients.length > 0
          ? { allowed_recipients: allowedRecipients }
          : {}),
        ...(flags["allow-reply-to-sender"]
          ? { allow_reply_to_sender: true }
          : {}),
        include_agent_addresses: flags["include-agent-addresses"],
        capabilities: capsResult.capabilities,
        why,
        requester_pubkey: keyPair.publicKey,
        ...(flags.upgrade?.trim()
          ? { upgrade_agent_id: flags.upgrade.trim() }
          : {}),
        requester_metadata: {
          hostname: osHostname().slice(0, 255),
          os: osPlatform().slice(0, 64),
          cli_version: this.config.version.slice(0, 64),
          cwd: process.cwd().slice(0, 512),
        },
      };

      const apiClient = createPrimitiveApiClient({ apiBaseUrl: baseUrl });
      const createdRes = await createAgentRequest({
        client: apiClient.client,
        body,
      });
      if (createdRes.error !== undefined || !createdRes.response?.ok) {
        const payload = extractErrorPayload(createdRes.error);
        if (flags.json) {
          process.stderr.write(`${JSON.stringify(payload)}\n`);
        } else {
          writeErrorWithHints(payload);
        }
        process.exitCode = 1;
        return;
      }

      const created = unwrapData<CreateAgentRequestResult>(createdRes.data);
      state = {
        request_id: created.request_id,
        poll_token: created.poll_token,
        public_key: keyPair.publicKey,
        private_key: keyPair.privateKey,
        approval_url: created.approval_url,
        verification_code: created.verification_code,
        expires_at: created.expires_at,
        poll_interval_seconds: created.poll_interval_seconds,
        api_base_url: baseUrl,
      };
      saveEnrollmentState(this.config.configDir, state);

      if (flags["no-wait"]) {
        if (flags.json) {
          this.log(
            JSON.stringify(
              {
                status: "pending",
                request_id: state.request_id,
                approval_url: state.approval_url,
                verification_code: state.verification_code,
                expires_at: state.expires_at,
                resume_command: `primitive agents request --resume ${state.request_id} --out <path>`,
              },
              null,
              2,
            ),
          );
          return;
        }
        this.log(`Approval link:     ${shownLine(state.approval_url)}`);
        this.log(`Verification code: ${shownLine(state.verification_code)}`);
        this.log(`Expires:           ${shownLine(state.expires_at)}`);
        this.log("");
        this.log(
          `Ask the approver to open the link and type the code above. Resume later with:`,
        );
        this.log(
          `  primitive agents request --resume ${state.request_id} --out <path>`,
        );
        return;
      }

      if (!flags.json) {
        process.stderr.write(
          `Approval link:     ${shownLine(state.approval_url)}\n`,
        );
        process.stderr.write(
          `Verification code: ${shownLine(state.verification_code)}\n`,
        );
        process.stderr.write(
          `Expires:           ${shownLine(state.expires_at)}\n`,
        );
        process.stderr.write(
          `\nWaiting for approval... (Ctrl-C to exit; resume anytime with \`primitive agents request --resume ${state.request_id} --out <path>\`)\n`,
        );
      }
    }

    const apiClient = createPrimitiveApiClient({
      apiBaseUrl: state.api_base_url,
    });
    const intervalMs = Math.max(1, state.poll_interval_seconds) * 1000;

    for (;;) {
      const pollRes = await pollAgentRequest({
        client: apiClient.client,
        body: {
          request_id: state.request_id,
          poll_token: state.poll_token,
        },
      });
      if (pollRes.error !== undefined || !pollRes.response?.ok) {
        const status = pollRes.response?.status;
        if (status === 429) {
          await sleep(Math.max(intervalMs, 5000));
          continue;
        }
        const payload = extractErrorPayload(pollRes.error);
        if (flags.json) {
          process.stderr.write(`${JSON.stringify(payload)}\n`);
        } else {
          writeErrorWithHints(payload);
        }
        process.exitCode = 1;
        return;
      }

      const polled = unwrapData<PollAgentRequestResult>(pollRes.data);

      if (polled.status === "pending") {
        await sleep(intervalMs);
        continue;
      }

      if (polled.status === "approved") {
        if (!polled.sealed_secret) {
          this.error(
            `Agent request ${state.request_id} reported approved without a sealed secret.`,
            { exit: 1 },
          );
        }
        const plaintext = openEnrollmentSecret(
          state.private_key,
          state.public_key,
          polled.sealed_secret,
          state.request_id,
        );
        deleteEnrollmentState(this.config.configDir, state.request_id);
        deliverSecret({
          secret: plaintext,
          outPath: flags.out,
          secretCmd: flags["secret-cmd"] ? secretCmdArgv : undefined,
          printSecret: flags["print-secret"],
          json: flags.json,
          metadata: {
            status: "approved",
            request_id: state.request_id,
            agent_id: polled.agent_id ?? null,
            key_id: polled.key_id ?? null,
            key_prefix: polled.key_prefix ?? null,
            rule_id: polled.rule_id ?? null,
            summary: polled.summary ?? null,
          },
          log: (line) => this.log(line),
        });
        return;
      }

      if (polled.status === "denied") {
        deleteEnrollmentState(this.config.configDir, state.request_id);
        if (flags.json) {
          this.log(
            JSON.stringify(
              { status: "denied", request_id: state.request_id },
              null,
              2,
            ),
          );
        } else {
          process.stderr.write(
            `Agent request ${state.request_id} was denied by the approver.\n`,
          );
        }
        process.exitCode = 1;
        return;
      }

      if (polled.status === "expired") {
        deleteEnrollmentState(this.config.configDir, state.request_id);
        if (flags.json) {
          this.log(
            JSON.stringify(
              { status: "expired", request_id: state.request_id },
              null,
              2,
            ),
          );
        } else {
          process.stderr.write(
            `Agent request ${state.request_id} expired before pickup.\n`,
          );
        }
        process.exitCode = 1;
        return;
      }

      if (polled.status === "picked_up") {
        deleteEnrollmentState(this.config.configDir, state.request_id);
        if (flags.json) {
          this.log(
            JSON.stringify(
              { status: "picked_up", request_id: state.request_id },
              null,
              2,
            ),
          );
        } else {
          process.stderr.write(
            `Agent request ${state.request_id} was already picked up. The sealed secret can only be retrieved once.\n`,
          );
        }
        process.exitCode = 1;
        return;
      }

      await sleep(intervalMs);
    }
  }
}
