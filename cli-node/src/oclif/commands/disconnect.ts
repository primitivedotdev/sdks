import { lstatSync } from "node:fs";
import { Command, Errors, Flags } from "@oclif/core";
import {
  AgentPassAuthError,
  deleteAgentPass,
  readAgentPassFile,
  resolveAgentPassSlot,
  revokeAccessPassRemote,
  type StoredAgentPass,
} from "../agent-pass.js";

export default class DisconnectCommand extends Command {
  static summary = "Revoke and clear the active Primitive Access Pass";

  static description =
    "Revoke the Access Pass bound to the current coding session (or --profile) via POST /v1/keys/me/revoke and remove its local 0600 credential file. Use --local-only to clear an expired or unreadable local binding without contacting the API.";

  static examples = [
    "<%= config.bin %> disconnect",
    "<%= config.bin %> disconnect --profile invoices",
    "<%= config.bin %> disconnect --local-only --json",
  ];

  static flags = {
    profile: Flags.string({
      description: "Disconnect a named Access Pass profile",
    }),
    "local-only": Flags.boolean({
      description:
        "Delete the local Access Pass file without calling POST /v1/keys/me/revoke",
    }),
    json: Flags.boolean({
      description: "Print disconnect status as JSON",
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(DisconnectCommand);
    try {
      const slot = resolveAgentPassSlot({
        configDir: this.config.configDir,
        profile: flags.profile,
      });

      let stored: StoredAgentPass | null = null;
      let unreadableSlot = false;
      try {
        stored = readAgentPassFile(slot.path);
      } catch (error) {
        if (!flags["local-only"]) {
          const detail = error instanceof Error ? error.message : String(error);
          throw new AgentPassAuthError(
            `Saved Access Pass could not be read for remote revocation (${detail}). Revoke it in the Primitive dashboard or re-run with --local-only to delete the local file.`,
          );
        }
        try {
          lstatSync(slot.path);
          unreadableSlot = true;
        } catch {
          unreadableSlot = false;
        }
      }

      if (!stored && !unreadableSlot) {
        const scopeHint =
          slot.binding.kind === "session"
            ? "this session"
            : slot.binding.kind === "profile"
              ? `profile "${slot.binding.profile}"`
              : "this machine";
        if (flags.json) {
          this.log(
            JSON.stringify({
              status: "not_connected",
              binding: slot.binding,
              revoked: false,
            }),
          );
          return;
        }
        this.log(`No active Access Pass is bound to ${scopeHint}.`);
        return;
      }

      let revoked = false;
      let alreadyRevoked = false;
      if (!flags["local-only"] && stored) {
        const result = await revokeAccessPassRemote({
          apiKey: stored.api_key,
          apiBaseUrl: stored.api_base_url,
        });
        revoked = result.revoked;
        alreadyRevoked = result.alreadyRevoked;
      }

      deleteAgentPass({
        configDir: this.config.configDir,
        slotPath: slot.path,
        tokenSha256: stored?.token_sha256 || undefined,
      });

      if (flags.json) {
        this.log(
          JSON.stringify({
            status: "disconnected",
            label: stored?.label ?? null,
            binding: slot.binding,
            revoked,
            already_revoked: alreadyRevoked,
            local_only: Boolean(flags["local-only"]),
          }),
        );
        return;
      }

      const name = stored?.label ? ` "${stored.label}"` : "";
      if (flags["local-only"]) {
        this.log(
          `Cleared local Access Pass${name} binding without contacting Primitive.`,
        );
      } else if (alreadyRevoked) {
        this.log(
          `Disconnected Access Pass${name} (key was already expired or revoked on Primitive).`,
        );
      } else {
        this.log(`Revoked and disconnected Access Pass${name}.`);
      }
    } catch (error) {
      const message =
        error instanceof AgentPassAuthError || error instanceof Error
          ? error.message
          : String(error);
      throw new Errors.CLIError(message, { exit: 1 });
    }
  }
}
