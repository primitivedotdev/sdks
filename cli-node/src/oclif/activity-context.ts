import { AsyncLocalStorage } from "node:async_hooks";
import { Errors } from "@oclif/core";

export const PRIMITIVE_REASON_ENV = "PRIMITIVE_REASON";
export const PRIMITIVE_RUN_ID_ENV = "PRIMITIVE_RUN_ID";
export const PRIMITIVE_REASON_HEADER = "X-Primitive-Reason";
export const PRIMITIVE_RUN_ID_HEADER = "X-Primitive-Run-Id";

// Matches the server: a shorter reason passes header parsing but is refused
// with 403 access_reason_required where the organization requires one.
const MIN_REASON_LENGTH = 3;
const MAX_REASON_LENGTH = 500;
const RUN_ID_PATTERN = /^[A-Za-z0-9._:/-]{1,128}$/;
const WRAPPED_ACTIVITY_CONTEXT = Symbol.for(
  "primitive.cli.activityContextFlags",
);

type Env = Record<string, string | undefined>;

type ScopedActivityContext = {
  reason?: string;
  runId?: string;
};

const activityContextStore = new AsyncLocalStorage<ScopedActivityContext>();

export type DeclaredFlagSpec = {
  type?: string;
  char?: string;
  aliases?: readonly string[];
};

function hasDisallowedReasonChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) {
      return true;
    }
  }
  return false;
}

/** Validate and normalize an X-Primitive-Reason value. */
export function validateActivityReason(
  raw: string,
  sourceLabel = "--reason",
): string {
  if (/[\r\n\0]/.test(raw)) {
    throw new Errors.CLIError(
      `${sourceLabel} must not contain newline or null control characters.`,
      { exit: 2 },
    );
  }
  const normalized = raw.replace(/[ \t]+/g, " ").trim();
  if (!normalized) {
    throw new Errors.CLIError(`${sourceLabel} must not be empty.`, { exit: 2 });
  }
  if (normalized.length < MIN_REASON_LENGTH) {
    throw new Errors.CLIError(
      `${sourceLabel} must be at least ${MIN_REASON_LENGTH} characters.`,
      { exit: 2 },
    );
  }
  if (hasDisallowedReasonChars(normalized)) {
    throw new Errors.CLIError(
      `${sourceLabel} must contain only printable ASCII characters.`,
      { exit: 2 },
    );
  }
  if (normalized.length > MAX_REASON_LENGTH) {
    throw new Errors.CLIError(
      `${sourceLabel} must be at most ${MAX_REASON_LENGTH} characters.`,
      { exit: 2 },
    );
  }
  return normalized;
}

const ACTIVITY_HEADER_NAME = /x-primitive-(reason|run-id)/i;

/**
 * True when an API error is about the activity headers. The server reports a
 * malformed X-Primitive-Reason or X-Primitive-Run-Id as `validation_error`
 * naming the header in its message or details; `activity_header_invalid` is
 * matched too.
 */
export function isActivityHeaderError(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const outer = payload as { error?: unknown };
  const error = (
    outer.error && typeof outer.error === "object" ? outer.error : payload
  ) as { code?: unknown; message?: unknown; details?: unknown };
  if (error.code === "activity_header_invalid") return true;
  if (error.code !== "validation_error") return false;
  const message = typeof error.message === "string" ? error.message : "";
  const details =
    error.details === undefined ? "" : JSON.stringify(error.details);
  return ACTIVITY_HEADER_NAME.test(`${message} ${details}`);
}

/** Validate and normalize an X-Primitive-Run-Id value. */
export function validateActivityRunId(
  raw: string,
  sourceLabel = "--run-id",
): string {
  const trimmed = raw.trim();
  if (!trimmed || !RUN_ID_PATTERN.test(trimmed)) {
    throw new Errors.CLIError(
      `${sourceLabel} must be 1 to 128 characters matching [A-Za-z0-9._:/-].`,
      { exit: 2 },
    );
  }
  return trimmed;
}

/**
 * Read optional activity context headers (`X-Primitive-Reason` and
 * `X-Primitive-Run-Id`) from scoped CLI flags and environment variables. Safe
 * to attach across all auth modes (API key, OAuth, connected agent, and Access
 * Pass).
 */
export function cliActivityHeadersFromEnv(
  env: Env = process.env,
): Record<string, string> | undefined {
  const store =
    env === process.env ? activityContextStore.getStore() : undefined;
  const headers: Record<string, string> = {};
  const rawReason = store?.reason ?? env[PRIMITIVE_REASON_ENV];
  if (rawReason !== undefined && rawReason.trim().length > 0) {
    headers[PRIMITIVE_REASON_HEADER] = validateActivityReason(
      rawReason,
      store?.reason !== undefined ? "--reason" : PRIMITIVE_REASON_ENV,
    );
  }
  const rawRunId = store?.runId ?? env[PRIMITIVE_RUN_ID_ENV];
  if (rawRunId !== undefined && rawRunId.trim().length > 0) {
    headers[PRIMITIVE_RUN_ID_HEADER] = validateActivityRunId(
      rawRunId,
      store?.runId !== undefined ? "--run-id" : PRIMITIVE_RUN_ID_ENV,
    );
  }
  return Object.keys(headers).length > 0 ? headers : undefined;
}

function buildFlagSets(declaredFlags: Record<string, unknown> | undefined): {
  optionTokens: Set<string>;
  knownTokens: Set<string>;
} {
  const optionTokens = new Set<string>();
  const knownTokens = new Set<string>([
    "--json",
    "--help",
    "-h",
    "--reason",
    "--run-id",
  ]);
  if (!declaredFlags) return { optionTokens, knownTokens };

  for (const [name, rawSpec] of Object.entries(declaredFlags)) {
    const spec =
      rawSpec && typeof rawSpec === "object"
        ? (rawSpec as DeclaredFlagSpec)
        : undefined;
    const isOption = spec?.type === "option";
    const tokens = [`--${name}`];
    if (typeof spec?.char === "string" && spec.char.length === 1) {
      tokens.push(`-${spec.char}`);
    }
    if (Array.isArray(spec?.aliases)) {
      for (const alias of spec.aliases) {
        if (typeof alias === "string" && alias.length > 0) {
          tokens.push(alias.length === 1 ? `-${alias}` : `--${alias}`);
        }
      }
    }
    for (const token of tokens) {
      knownTokens.add(token);
      if (isOption) optionTokens.add(token);
    }
  }
  return { optionTokens, knownTokens };
}

export function extractActivityContextFlags(
  argv: readonly string[],
  options: {
    extractReason: boolean;
    extractRunId: boolean;
    declaredFlags?: Record<string, unknown>;
  },
): {
  argv: string[];
  reason?: string;
  runId?: string;
} {
  const { optionTokens, knownTokens } = buildFlagSets(options.declaredFlags);
  const remaining: string[] = [];
  let reason: string | undefined;
  let runId: string | undefined;
  let afterSeparator = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] ?? "";
    if (afterSeparator) {
      remaining.push(token);
      continue;
    }
    if (token === "--") {
      afterSeparator = true;
      remaining.push(token);
      continue;
    }
    if (options.extractReason) {
      if (token === "--reason") {
        const next = argv[i + 1];
        if (next === undefined || next === "--" || knownTokens.has(next)) {
          throw new Errors.CLIError("Flag --reason expects a value.", {
            exit: 2,
          });
        }
        reason = validateActivityReason(next, "--reason");
        i += 1;
        continue;
      }
      if (token.startsWith("--reason=")) {
        reason = validateActivityReason(
          token.slice("--reason=".length),
          "--reason",
        );
        continue;
      }
    }
    if (options.extractRunId) {
      if (token === "--run-id") {
        const next = argv[i + 1];
        if (next === undefined || next === "--" || knownTokens.has(next)) {
          throw new Errors.CLIError("Flag --run-id expects a value.", {
            exit: 2,
          });
        }
        runId = validateActivityRunId(next, "--run-id");
        i += 1;
        continue;
      }
      if (token.startsWith("--run-id=")) {
        runId = validateActivityRunId(
          token.slice("--run-id=".length),
          "--run-id",
        );
        continue;
      }
    }
    remaining.push(token);
    if (optionTokens.has(token) && i + 1 < argv.length) {
      // Preserve the value belonging to a declared option flag untouched.
      remaining.push(argv[i + 1] ?? "");
      i += 1;
    }
  }

  return { argv: remaining, reason, runId };
}

type RunnableCommand = {
  argv: string[];
  _run(): Promise<unknown>;
  [WRAPPED_ACTIVITY_CONTEXT]?: boolean;
};

type CommandClass = {
  flags?: Record<string, unknown>;
  prototype: RunnableCommand;
};

/**
 * Enable `--reason <text>` and `--run-id <id>` globally on every command that
 * does not already own a flag with that name. Scopes the values to the single
 * command execution via AsyncLocalStorage without mutating `process.env`.
 */
export function attachActivityContextFlags(
  commands: Record<string, unknown>,
): void {
  const seen = new Set<unknown>();
  for (const entry of Object.values(commands)) {
    if (typeof entry !== "function" || seen.has(entry)) continue;
    seen.add(entry);
    const commandClass = entry as CommandClass;
    if (Object.hasOwn(commandClass.prototype, WRAPPED_ACTIVITY_CONTEXT)) {
      continue;
    }
    const declaredFlags = commandClass.flags ?? {};
    const extractReason = !("reason" in declaredFlags);
    const extractRunId = !("run-id" in declaredFlags);
    if (!extractReason && !extractRunId) continue;

    const originalRun = commandClass.prototype._run;
    commandClass.prototype[WRAPPED_ACTIVITY_CONTEXT] = true;
    commandClass.prototype._run = async function (this: RunnableCommand) {
      const extracted = extractActivityContextFlags(this.argv, {
        extractReason,
        extractRunId,
        declaredFlags,
      });
      if (extracted.reason === undefined && extracted.runId === undefined) {
        return originalRun.call(this);
      }
      this.argv = extracted.argv;
      const previous = activityContextStore.getStore();
      return activityContextStore.run(
        {
          reason: extracted.reason ?? previous?.reason,
          runId: extracted.runId ?? previous?.runId,
        },
        () => originalRun.call(this),
      );
    };
  }
}
