import { Args, Command, Errors, Flags } from "@oclif/core";
import {
  AGENT_PASS_PROFILE_ENV,
  AgentPassAuthError,
  agentPassMetadata,
  agentPassTokenSha256,
  claimAccessPassRemote,
  loadCachedAgentPassByToken,
  parseAccessPassInput,
  readAgentPassFile,
  resolveAgentPassSlot,
  type StoredAgentPass,
  saveAgentPass,
} from "../agent-pass.js";
import { hasStoredCliLogin } from "../auth.js";

async function readStdinText(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function formatBinding(pass: StoredAgentPass): string {
  if (pass.binding.kind === "session") {
    return `${pass.binding.runtime} session ${pass.binding.session}`;
  }
  if (pass.binding.kind === "profile") {
    return `profile ${pass.binding.profile} (select with ${AGENT_PASS_PROFILE_ENV}=${pass.binding.profile})`;
  }
  return "default local pass binding";
}

export default class ConnectCommand extends Command {
  static summary = "Claim a Primitive Access Pass for this agent session";

  static description =
    "Claim a presigned Primitive Access Pass URL or pit_v1_ token, save the scoped credential locally with 0600 permissions bound to the active coding session (or --profile), and print the pass guide and scope summary without ever printing the secret API key. Re-running with the same pass reuses the local claim cache idempotently.";

  static examples = [
    "<%= config.bin %> connect https://api.primitive.dev/v1/access/pit_v1_example",
    "echo 'https://api.primitive.dev/v1/access/pit_v1_example' | <%= config.bin %> connect --json",
    "<%= config.bin %> connect --profile invoices pit_v1_example",
  ];

  static args = {
    pass: Args.string({
      description:
        "Presigned Access Pass URL (https://.../v1/access/pit_v1_...) or pit_v1_ token. Omit to read from piped stdin.",
      required: false,
    }),
  };

  static flags = {
    profile: Flags.string({
      description:
        "Bind the claimed pass to a named local profile instead of auto-detecting the active session",
    }),
    "api-base-url": Flags.string({
      description:
        "Override the API base URL when claiming a bare pit_v1_ token",
      hidden: true,
    }),
    json: Flags.boolean({
      description:
        "Print safe pass metadata, preview, and guide as JSON (never prints the API key)",
    }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ConnectCommand);
    try {
      const rawInput = args.pass ?? (await readStdinText());
      const hasExplicitUrl = /https?:\/\//i.test(rawInput);
      const effectiveBaseUrlOverride =
        flags["api-base-url"] ??
        (hasExplicitUrl ? undefined : process.env.PRIMITIVE_API_BASE_URL);
      const { token, apiBaseUrl } = parseAccessPassInput(
        rawInput,
        effectiveBaseUrlOverride,
      );
      const slot = resolveAgentPassSlot({
        configDir: this.config.configDir,
        profile: flags.profile,
      });
      const revokeCommand =
        slot.binding.kind === "profile"
          ? `primitive disconnect --profile ${slot.binding.profile}`
          : "primitive disconnect";
      const tokenHash = agentPassTokenSha256(token);

      // Warn when overwriting an active, non-revoked pass in this slot.
      try {
        const existing = readAgentPassFile(slot.path);
        if (
          existing &&
          !existing.revoked_at &&
          existing.token_sha256 !== tokenHash
        ) {
          process.stderr.write(
            `Warning: replacing active Access Pass "${existing.label}" in this slot without revoking it. Run \`${revokeCommand}\` before connecting if you want to revoke the previous pass.\n`,
          );
        }
      } catch {
        // Malformed or unreadable existing slot will be replaced below.
      }

      if (
        slot.binding.kind === "default" &&
        (hasStoredCliLogin(this.config.configDir) ||
          Boolean(process.env.PRIMITIVE_API_KEY?.trim()))
      ) {
        process.stderr.write(
          "Note: No agent session ID was detected, so this Access Pass is active as the default local binding and overrides your global CLI auth until cleared. Use `--profile <name>` to isolate it, or `primitive disconnect --local-only` when done.\n",
        );
      }

      const cached = loadCachedAgentPassByToken({
        configDir: this.config.configDir,
        token,
      });
      if (cached) {
        const rebound: StoredAgentPass = {
          ...cached,
          binding: slot.binding,
        };
        saveAgentPass({
          configDir: this.config.configDir,
          pass: rebound,
          slotPath: slot.path,
        });
        const meta = agentPassMetadata(rebound);
        if (flags.json) {
          this.log(
            JSON.stringify({
              status: "reused",
              pass: meta,
              skill_command: "primitive skill",
              revoke_command: revokeCommand,
            }),
          );
          return;
        }
        this.log(`Reused saved Access Pass "${meta.label}" (${meta.mode}).`);
        this.log(`Bound to: ${formatBinding(rebound)}`);
        this.log(`Expires at: ${meta.expires_at}`);
        if (meta.slice_summary) this.log(`Scope: ${meta.slice_summary}`);
        if (meta.manage_url)
          this.log(`Manage / extend / promote: ${meta.manage_url}`);
        this.log(
          "Live scoped skill: `primitive skill` (or `primitive skill install`)",
        );
        this.log(
          `This pass expires automatically. Only run \`${revokeCommand}\` if explicitly asked to revoke access early.`,
        );
        return;
      }

      const claimed = await claimAccessPassRemote({ token, apiBaseUrl });
      const stored: StoredAgentPass = {
        version: 1,
        auth_method: "agent_pass",
        api_key: claimed.api_key,
        api_base_url: claimed.api_base_url,
        pass_id: claimed.pass_id,
        key_id: claimed.key_id,
        label: claimed.label,
        mode: claimed.mode,
        ...(claimed.purpose ? { purpose: claimed.purpose } : {}),
        ...(claimed.profile_hint ? { profile_hint: claimed.profile_hint } : {}),
        ...(claimed.mcp_url ? { mcp_url: claimed.mcp_url } : {}),
        ...(claimed.manage_url ? { manage_url: claimed.manage_url } : {}),
        expires_at: claimed.expires_at,
        slice_summary: claimed.slice_summary,
        claimed_at: new Date().toISOString(),
        revoked_at: null,
        token_sha256: tokenHash,
        binding: slot.binding,
      };
      saveAgentPass({
        configDir: this.config.configDir,
        pass: stored,
        slotPath: slot.path,
      });

      const meta = agentPassMetadata(stored);

      if (flags.json) {
        this.log(
          JSON.stringify({
            status: "connected",
            pass: meta,
            preview: claimed.preview,
            guide: claimed.guide,
            skill_command: "primitive skill",
            revoke_command: revokeCommand,
          }),
        );
        return;
      }

      this.log(`Connected with Access Pass "${meta.label}" (${meta.mode}).`);
      this.log(`Bound to: ${formatBinding(stored)}`);
      this.log(`Expires at: ${meta.expires_at}`);
      if (meta.slice_summary) this.log(`Scope: ${meta.slice_summary}`);
      if (meta.manage_url)
        this.log(`Manage / extend / promote: ${meta.manage_url}`);
      this.log(
        "Live scoped skill: `primitive skill` (or `primitive skill install`)",
      );
      if (typeof claimed.guide === "string" && claimed.guide.trim()) {
        this.log("");
        this.log(claimed.guide.trim());
      } else if (claimed.guide && typeof claimed.guide === "object") {
        this.log("");
        this.log(JSON.stringify(claimed.guide, null, 2));
      }
      if (claimed.preview) {
        this.log("");
        this.log(`Preview: ${JSON.stringify(claimed.preview)}`);
      }
      this.log("");
      this.log(
        `This pass expires automatically. Do not auto-revoke after answering; only run \`${revokeCommand}\` if the user explicitly asks to end access.`,
      );
    } catch (error) {
      const message =
        error instanceof AgentPassAuthError || error instanceof Error
          ? error.message
          : String(error);
      throw new Errors.CLIError(message, { exit: 1 });
    }
  }
}
