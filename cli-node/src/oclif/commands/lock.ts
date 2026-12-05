import { Command, Errors, Flags } from "@oclif/core";
import {
  readCliLockState,
  type StoredCliLock,
  writeCliLockState,
} from "../cli-lock.js";

export default class LockCommand extends Command {
  static summary =
    "Lock global CLI credentials so agents must use scoped Access Passes";

  static description =
    "Blocks global OAuth login (credentials.json), ambient PRIMITIVE_API_KEY, and ad-hoc --api-key overrides until you run `primitive unlock` in an interactive terminal. Scoped Access Passes (`primitive connect <url>`) and connected agent profiles (PRIMITIVE_AGENT_PROFILE) continue to work normally while locked.";

  static examples = [
    "<%= config.bin %> lock",
    "<%= config.bin %> lock --reason 'Keep admin login safe from local agent sessions'",
    "<%= config.bin %> lock --status",
  ];

  static flags = {
    reason: Flags.string({
      description:
        "Optional note shown when a locked global credential is blocked",
    }),
    status: Flags.boolean({
      description: "Show the current lock status without changing it",
    }),
    json: Flags.boolean({
      description: "Print the lock status as JSON",
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(LockCommand);
    try {
      if (flags.status) {
        const state = readCliLockState(this.config.configDir);
        if (flags.json) {
          this.log(JSON.stringify(state));
          return;
        }
        if (state.status === "locked") {
          this.log(
            `Global Primitive credentials are LOCKED (since ${state.lockedAt}).`,
          );
          if (state.reason) this.log(`Reason: ${state.reason}`);
          this.log(
            "Allowed while locked: scoped Access Passes (`primitive connect <url>`) and PRIMITIVE_AGENT_PROFILE.",
          );
          this.log(
            "To temporarily use your global login: `primitive unlock --for 15m`.",
          );
          return;
        }
        if (state.status === "temporarily_unlocked") {
          this.log(
            `Global Primitive credentials are temporarily unlocked until ${state.unlockedUntil} (will auto-relock).`,
          );
          this.log("Run `primitive lock` to re-lock immediately.");
          return;
        }
        this.log("Global Primitive credentials are unlocked.");
        this.log(
          "Run `primitive lock` to prevent agent sessions from accidentally using your global login or PRIMITIVE_API_KEY.",
        );
        return;
      }

      const nowIso = new Date().toISOString();
      const reason = flags.reason?.trim() || null;
      const record: StoredCliLock = {
        version: 1,
        locked: true,
        locked_at: nowIso,
        unlocked_until: null,
        ...(reason ? { reason } : {}),
      };
      writeCliLockState(this.config.configDir, record);

      if (flags.json) {
        this.log(
          JSON.stringify({
            status: "locked",
            locked: true,
            locked_at: nowIso,
            reason,
          }),
        );
        return;
      }

      this.log("Locked global Primitive credentials on this machine.");
      this.log(
        "Blocked: saved OAuth login, ambient PRIMITIVE_API_KEY, and ad-hoc --api-key overrides.",
      );
      this.log(
        "Allowed: scoped Access Passes (`primitive connect <url>`) and PRIMITIVE_AGENT_PROFILE.",
      );
      this.log(
        "When you need your global login in your terminal: run `primitive unlock --for 15m` (auto-relocks) or `primitive unlock`.",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Errors.CLIError(message, { exit: 1 });
    }
  }
}
