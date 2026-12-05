import { Command, Errors, Flags } from "@oclif/core";
import {
  parseUnlockDurationSeconds,
  readCliLockState,
  removeCliLockState,
  writeCliLockState,
} from "../cli-lock.js";

export default class UnlockCommand extends Command {
  static summary =
    "Unlock global CLI credentials (permanently or temporarily with auto-relock)";

  static description =
    "Unlocks global Primitive CLI credentials previously locked with `primitive lock`. Refuses non-interactive shells by default so AI agents cannot unlock your global admin credentials on their own. Pass `--for 15m` to unlock temporarily and auto-relock.";

  static examples = [
    "<%= config.bin %> unlock --for 15m",
    "<%= config.bin %> unlock --for 1h",
    "<%= config.bin %> unlock",
  ];

  static flags = {
    for: Flags.string({
      description:
        "Temporarily unlock for a bounded duration before automatically re-locking (for example: 15m, 1h, 4h)",
    }),
    "force-non-interactive": Flags.boolean({
      description:
        "Allow unlocking outside an interactive TTY (intended for human-authored scripts only; AI agents must not pass this)",
      hidden: true,
    }),
    json: Flags.boolean({
      description: "Print the unlock result as JSON",
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(UnlockCommand);
    try {
      if (!process.stdin.isTTY && !flags["force-non-interactive"]) {
        throw new Errors.CLIError(
          [
            "Refusing to unlock global Primitive credentials from a non-interactive shell.",
            "AI agents: Do NOT unlock the user's global admin credentials. Ask the user to share a scoped Access Pass (`primitive connect <url>`) or ask the user to run `primitive unlock` directly in their own terminal.",
            "Humans: Run `primitive unlock --for 15m` or `primitive unlock` directly in your interactive terminal.",
          ].join("\n"),
          { exit: 1 },
        );
      }

      if (flags.for) {
        const seconds = parseUnlockDurationSeconds(flags.for);
        const nowMs = Date.now();
        const existing = readCliLockState(this.config.configDir, () => nowMs);
        const lockedAt =
          existing.status === "unlocked"
            ? new Date(nowMs).toISOString()
            : existing.lockedAt;
        const reason = existing.status === "unlocked" ? null : existing.reason;
        const unlockedUntil = new Date(nowMs + seconds * 1000).toISOString();

        writeCliLockState(this.config.configDir, {
          version: 1,
          locked: true,
          locked_at: lockedAt,
          unlocked_until: unlockedUntil,
          ...(reason ? { reason } : {}),
        });

        if (flags.json) {
          this.log(
            JSON.stringify({
              status: "temporarily_unlocked",
              locked: false,
              unlocked_until: unlockedUntil,
            }),
          );
          return;
        }

        this.log(
          `Unlocked global Primitive credentials until ${unlockedUntil} (will auto-relock).`,
        );
        this.log("Run `primitive lock` to re-lock earlier.");
        return;
      }

      const removed = removeCliLockState(this.config.configDir);
      if (flags.json) {
        this.log(
          JSON.stringify({
            status: "unlocked",
            locked: false,
            was_locked: removed,
          }),
        );
        return;
      }

      if (removed) {
        this.log("Unlocked global Primitive credentials.");
        this.log(
          "Run `primitive lock` again when you want to protect global credentials from agent sessions.",
        );
      } else {
        this.log("Global Primitive credentials were already unlocked.");
      }
    } catch (error) {
      if (error instanceof Errors.CLIError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new Errors.CLIError(message, { exit: 1 });
    }
  }
}
