import { randomUUID } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

const CLI_LOCK_FILE = "cli-lock.json";
const MIN_UNLOCK_SECONDS = 60;
const MAX_UNLOCK_SECONDS = 24 * 3600;

export class CliAuthLockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliAuthLockedError";
  }
}

export type StoredCliLock = {
  version: 1;
  locked: true;
  locked_at: string;
  unlocked_until?: string | null;
  reason?: string | null;
};

export type CliLockState =
  | { status: "unlocked"; locked: false }
  | {
      status: "temporarily_unlocked";
      locked: false;
      lockedAt: string;
      unlockedUntil: string;
      reason: string | null;
    }
  | {
      status: "locked";
      locked: true;
      lockedAt: string;
      reason: string | null;
    };

export function cliLockFilePath(configDir: string): string {
  return join(configDir, CLI_LOCK_FILE);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function readCliLockState(
  configDir: string,
  now: () => number = Date.now,
): CliLockState {
  const path = cliLockFilePath(configDir);
  let rawText: string;
  try {
    const st = lstatSync(path);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new CliAuthLockedError(
        `Refusing to read Primitive lock file at ${path}: expected a regular file.`,
      );
    }
    rawText = readFileSync(path, "utf8");
  } catch (error) {
    if (error instanceof CliAuthLockedError) throw error;
    if (
      error &&
      typeof error === "object" &&
      (error as { code?: unknown }).code === "ENOENT"
    ) {
      return { status: "unlocked", locked: false };
    }
    throw new CliAuthLockedError(
      `Could not read Primitive lock file at ${path}; failing closed. Run \`primitive unlock\` in your terminal to reset.`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new CliAuthLockedError(
      `Primitive lock file at ${path} is malformed; failing closed. Run \`primitive unlock\` in your terminal to reset.`,
    );
  }

  if (!isRecord(parsed) || parsed.locked !== true) {
    return { status: "unlocked", locked: false };
  }

  const lockedAt =
    typeof parsed.locked_at === "string" && parsed.locked_at.trim()
      ? parsed.locked_at
      : new Date(now()).toISOString();
  const reason =
    typeof parsed.reason === "string" && parsed.reason.trim()
      ? parsed.reason.trim()
      : null;
  const unlockedUntil =
    typeof parsed.unlocked_until === "string" &&
    !Number.isNaN(Date.parse(parsed.unlocked_until))
      ? parsed.unlocked_until
      : null;

  if (unlockedUntil && Date.parse(unlockedUntil) > now()) {
    return {
      status: "temporarily_unlocked",
      locked: false,
      lockedAt,
      unlockedUntil,
      reason,
    };
  }

  return {
    status: "locked",
    locked: true,
    lockedAt,
    reason,
  };
}

export function writeCliLockState(
  configDir: string,
  record: StoredCliLock,
): void {
  const path = cliLockFilePath(configDir);
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    const existing = lstatSync(path);
    if (existing.isSymbolicLink()) {
      throw new CliAuthLockedError(
        `Refusing to overwrite symlinked Primitive lock file at ${path}.`,
      );
    }
  } catch (error) {
    if (error instanceof CliAuthLockedError) throw error;
    if (
      !(
        error &&
        typeof error === "object" &&
        (error as { code?: unknown }).code === "ENOENT"
      )
    ) {
      throw error;
    }
  }
  const tempPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tempPath, `${JSON.stringify(record, null, 2)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    if (process.platform !== "win32") chmodSync(tempPath, 0o600);
    renameSync(tempPath, path);
    if (process.platform !== "win32") chmodSync(path, 0o600);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

export function removeCliLockState(configDir: string): boolean {
  const path = cliLockFilePath(configDir);
  try {
    lstatSync(path);
    rmSync(path, { force: true });
    return true;
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      (error as { code?: unknown }).code === "ENOENT"
    ) {
      return false;
    }
    throw error;
  }
}

export function parseUnlockDurationSeconds(raw: string): number {
  const trimmed = raw.trim().toLowerCase();
  const match = /^(\d+)(s|m|h|d)$/.exec(trimmed);
  if (!match?.[1] || !match[2]) {
    throw new Error(
      `Invalid duration "${raw}". Use a value like 15m, 1h, or 4h (between 1m and 24h).`,
    );
  }
  const amount = Number.parseInt(match[1], 10);
  const unit = match[2];
  const multiplier =
    unit === "s" ? 1 : unit === "m" ? 60 : unit === "h" ? 3600 : 86_400;
  const seconds = amount * multiplier;
  if (
    !Number.isFinite(seconds) ||
    seconds < MIN_UNLOCK_SECONDS ||
    seconds > MAX_UNLOCK_SECONDS
  ) {
    throw new Error(
      `Duration "${raw}" is out of range. Choose between 1m and 24h (for example: 15m, 1h, 4h).`,
    );
  }
  return seconds;
}

export function formatLockedAuthErrorMessage(
  state: Extract<CliLockState, { status: "locked" }>,
): string {
  const reasonBit = state.reason ? ` Reason: ${state.reason}.` : "";
  return [
    `Global Primitive credentials are locked (\`primitive lock\` is active).${reasonBit}`,
    "AI agents: Do NOT unlock global credentials. Ask the user to share a scoped Access Pass and claim it with `primitive connect <url>` (Access Passes work while locked without using global admin credentials).",
    "Humans: Run `primitive unlock --for 15m` (auto-relocks) or `primitive unlock` in your interactive terminal to use your global login or PRIMITIVE_API_KEY.",
  ].join("\n");
}
