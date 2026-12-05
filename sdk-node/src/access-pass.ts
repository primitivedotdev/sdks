import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  DEFAULT_API_BASE_URL,
  PrimitiveClient,
  type PrimitiveClientOptions,
} from "./api/index.js";

export const AGENT_PASS_PROFILE_ENV = "PRIMITIVE_AGENT_PASS_PROFILE";
export const AGENT_PROFILE_ENV = "PRIMITIVE_AGENT_PROFILE";
export const CONFIG_DIR_ENV = "PRIMITIVE_CONFIG_DIR";

const PROFILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/;
const SESSION_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN_PATTERN = /\b(pit_v1_[A-Za-z0-9_-]{16,256})\b/;
const EXACT_TOKEN_PATTERN = /^pit_v1_[A-Za-z0-9_-]{16,256}$/;

export class AccessPassAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccessPassAuthError";
  }
}

export type AccessPassBinding =
  | { kind: "session"; runtime: string; session: string }
  | { kind: "profile"; profile: string }
  | { kind: "default" };

export type AccessPassMetadata = {
  pass_id: string | null;
  key_id: string | null;
  label: string;
  mode: string;
  purpose?: string | null;
  profile_hint?: string | null;
  mcp_url?: string | null;
  manage_url?: string | null;
  api_base_url: string;
  expires_at: string;
  slice_summary: string | null;
  claimed_at: string;
  revoked_at: string | null;
  binding: AccessPassBinding;
};

type StoredAccessPassRecord = AccessPassMetadata & {
  version: 1;
  auth_method: "agent_pass";
  api_key: string;
  token_sha256: string;
};

export type ResolvedAccessPassAuth = {
  apiKey: string;
  apiBaseUrl: string;
  source: "explicit" | "env" | "agent-profile" | "agent-pass";
  pass?: AccessPassMetadata;
};

export type ResolveAccessPassOptions = {
  apiKey?: string;
  apiBaseUrl?: string;
  configDir?: string;
  profile?: string;
  env?: Record<string, string | undefined>;
  now?: () => number;
};

export type ClaimAccessPassOptions = {
  apiBaseUrl?: string;
  configDir?: string;
  profile?: string;
  bindToSession?: boolean;
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  now?: () => number;
};

export type ClaimedAccessPassResult = {
  client: PrimitiveClient;
  pass: AccessPassMetadata;
  reused: boolean;
  grant_summary?: unknown;
  preview: unknown;
  guide: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1;
  return value.slice(0, end);
}

function normalizeBaseUrl(url: string | undefined): string {
  const trimmed = url?.trim();
  if (!trimmed) return DEFAULT_API_BASE_URL;
  return stripTrailingSlashes(trimmed);
}

function isLocalhost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "[::1]" ||
    lower === "::1"
  );
}

function validateAccessBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AccessPassAuthError("Access Pass URL is not a valid URL.");
  }
  if (parsed.username || parsed.password) {
    throw new AccessPassAuthError(
      "Access Pass URL must not include embedded credentials.",
    );
  }
  const ok =
    parsed.protocol === "https:" ||
    (parsed.protocol === "http:" && isLocalhost(parsed.hostname));
  if (!ok) {
    throw new AccessPassAuthError(
      "Access Pass URL must use https (or http only for localhost).",
    );
  }
  const cleanPath = stripTrailingSlashes(parsed.pathname);
  const lowerPath = cleanPath.toLowerCase();
  const accessMarker = "/v1/access/";
  const accessIdx = lowerPath.indexOf(accessMarker);
  let basePath: string;
  if (accessIdx !== -1) {
    basePath = cleanPath.slice(0, accessIdx + 3);
  } else if (lowerPath === "/v1" || lowerPath.endsWith("/v1")) {
    basePath = cleanPath;
  } else if (cleanPath === "" || cleanPath === "/") {
    basePath = "/v1";
  } else {
    basePath = `${cleanPath}/v1`;
  }
  return `${parsed.protocol}//${parsed.host}${basePath}`;
}

export function defaultPrimitiveConfigDir(
  env: Record<string, string | undefined> = process.env,
): string {
  const explicit = env[CONFIG_DIR_ENV]?.trim();
  if (explicit) return explicit;
  const xdg = env.XDG_CONFIG_HOME?.trim();
  if (xdg) return join(xdg, "primitive");
  if (process.platform === "win32" && env.LOCALAPPDATA?.trim()) {
    return join(env.LOCALAPPDATA.trim(), "primitive");
  }
  return join(homedir(), ".config", "primitive");
}

const SAFE_SESSION_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{3,63}$/;

const EXTRA_SESSION_VARS: ReadonlyArray<{
  runtime: string;
  variables: readonly string[];
}> = [
  {
    runtime: "antigravity",
    variables: ["ANTIGRAVITY_CONVERSATION_ID", "ANTIGRAVITY_SESSION_ID"],
  },
  { runtime: "cursor", variables: ["CURSOR_SESSION_ID", "CURSOR_TRACE_ID"] },
  {
    runtime: "windsurf",
    variables: ["WINDSURF_SESSION_ID", "CODEIUM_SESSION_ID"],
  },
  {
    runtime: "gemini",
    variables: ["GEMINI_SESSION_ID", "GEMINI_CLI_SESSION_ID"],
  },
  { runtime: "opencode", variables: ["OPENCODE_SESSION_ID"] },
  {
    runtime: "agent",
    variables: ["AIDER_SESSION_ID", "GOOSE_SESSION_ID", "AMP_THREAD_ID"],
  },
];

function sanitizeSessionId(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (SAFE_SESSION_ID_PATTERN.test(lower)) return lower;
  return createHash("sha256").update(lower).digest("hex").slice(0, 32);
}

function detectSession(
  env: Record<string, string | undefined>,
):
  | { kind: "detected"; runtime: string; session: string }
  | { kind: "none" }
  | { kind: "ambiguous" } {
  const explicitPrimitive = env.PRIMITIVE_SESSION_ID?.trim();
  if (explicitPrimitive) {
    return {
      kind: "detected",
      runtime: "primitive",
      session: sanitizeSessionId(explicitPrimitive),
    };
  }
  const candidates: Array<{ runtime: string; session: string }> = [];
  const claude = env.CLAUDE_CODE_SESSION_ID?.trim().toLowerCase();
  if (claude && SESSION_UUID_PATTERN.test(claude)) {
    candidates.push({ runtime: "claude", session: claude });
  }
  const codex = (
    env.CODEX_THREAD_ID?.trim() || env.CODEX_SESSION_ID?.trim()
  )?.toLowerCase();
  if (codex && SESSION_UUID_PATTERN.test(codex)) {
    candidates.push({ runtime: "codex", session: codex });
  }
  if (candidates.length > 1) return { kind: "ambiguous" };
  if (candidates[0]) return { kind: "detected", ...candidates[0] };
  for (const entry of EXTRA_SESSION_VARS) {
    for (const variable of entry.variables) {
      const value = env[variable]?.trim();
      if (!value) continue;
      return {
        kind: "detected",
        runtime: entry.runtime,
        session: sanitizeSessionId(value),
      };
    }
  }
  return { kind: "none" };
}

function isGlobalCliAuthLocked(configDir: string, now: () => number): boolean {
  const lockPath = join(configDir, "cli-lock.json");
  const loaded = readJsonIfPresent(lockPath, false);
  if (!loaded.exists) return false;
  if (!isRecord(loaded.value) || loaded.value.locked !== true) return false;
  const unlockedUntil =
    typeof loaded.value.unlocked_until === "string" &&
    !Number.isNaN(Date.parse(loaded.value.unlocked_until))
      ? loaded.value.unlocked_until
      : null;
  if (unlockedUntil && Date.parse(unlockedUntil) > now()) return false;
  return true;
}

function validateProfile(profile: string): string {
  const trimmed = profile.trim();
  if (!PROFILE_NAME_PATTERN.test(trimmed)) {
    throw new AccessPassAuthError(
      "Profile name must start with a letter or number and contain only letters, numbers, dots, underscores, or hyphens.",
    );
  }
  return trimmed;
}

function tokenSha256(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function trimWrapperChars(value: string): string {
  const leading = `"'<>()\`[`;
  const trailing = `"'<>()\`].,;`;
  let start = 0;
  let end = value.length;
  while (start < end && leading.includes(value[start] ?? "")) start += 1;
  while (end > start && trailing.includes(value[end - 1] ?? "")) end -= 1;
  return value.slice(start, end);
}

function extractUrlWithToken(
  input: string,
): { url: string; token: string } | null {
  for (const rawPiece of input.split(/\s+/)) {
    const piece = trimWrapperChars(rawPiece);
    const lower = piece.toLowerCase();
    if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(piece);
    } catch {
      continue;
    }
    const marker = "/v1/access/";
    const idx = parsed.pathname.toLowerCase().indexOf(marker);
    if (idx === -1) continue;
    const remainder = parsed.pathname.slice(idx + marker.length);
    const token = remainder.split("/")[0] ?? "";
    if (EXACT_TOKEN_PATTERN.test(token)) {
      return { url: piece, token };
    }
  }
  return null;
}

export function parseAccessPassTokenOrUrl(
  input: string,
  explicitApiBaseUrl?: string,
): { token: string; apiBaseUrl: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new AccessPassAuthError(
      "Provide a presigned Access Pass URL or pit_v1_ token.",
    );
  }
  const urlMatch = extractUrlWithToken(trimmed);
  if (urlMatch) {
    const inferred = validateAccessBaseUrl(urlMatch.url);
    const apiBaseUrl = explicitApiBaseUrl?.trim()
      ? validateAccessBaseUrl(normalizeBaseUrl(explicitApiBaseUrl))
      : inferred;
    return { token: urlMatch.token, apiBaseUrl };
  }
  const tokenMatch = TOKEN_PATTERN.exec(trimmed);
  if (tokenMatch?.[1]) {
    const apiBaseUrl = explicitApiBaseUrl?.trim()
      ? validateAccessBaseUrl(normalizeBaseUrl(explicitApiBaseUrl))
      : DEFAULT_API_BASE_URL;
    return { token: tokenMatch[1], apiBaseUrl };
  }
  throw new AccessPassAuthError(
    "Input does not contain a valid Primitive Access Pass URL or pit_v1_ token.",
  );
}

function ensurePrivateDir(dirPath: string, stopAtDir?: string): void {
  mkdirSync(dirPath, { mode: 0o700, recursive: true });
  if (process.platform === "win32") return;
  const resolvedStop = stopAtDir ? resolve(stopAtDir) : null;
  let current = resolve(dirPath);
  for (;;) {
    try {
      const st = lstatSync(current);
      if (st.isSymbolicLink()) {
        throw new AccessPassAuthError(
          `Refusing to use symlinked Access Pass directory at ${current}.`,
        );
      }
      chmodSync(current, 0o700);
    } catch (error) {
      if (error instanceof AccessPassAuthError) throw error;
      break;
    }
    if (!resolvedStop || current === resolvedStop) break;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

function readJsonIfPresent(
  filePath: string,
  requirePrivate = false,
): { exists: false } | { exists: true; value: unknown } {
  try {
    const st = lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new AccessPassAuthError(
        `Refusing to read Access Pass file at ${filePath}: expected a regular file.`,
      );
    }
    if (
      requirePrivate &&
      process.platform !== "win32" &&
      (st.mode & 0o077) !== 0
    ) {
      throw new AccessPassAuthError(
        `Refusing to read Access Pass file at ${filePath}: permissions are too open (expected 0600).`,
      );
    }
    return {
      exists: true,
      value: JSON.parse(readFileSync(filePath, "utf8")) as unknown,
    };
  } catch (error) {
    if (error instanceof AccessPassAuthError) throw error;
    if (
      error &&
      typeof error === "object" &&
      (error as { code?: unknown }).code === "ENOENT"
    ) {
      return { exists: false };
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new AccessPassAuthError(
      `Could not read Access Pass file at ${filePath}: ${detail}`,
    );
  }
}

function writePrivateJsonAtomic(
  filePath: string,
  data: unknown,
  privateRootDir?: string,
): void {
  ensurePrivateDir(dirname(filePath), privateRootDir);
  try {
    const existing = lstatSync(filePath);
    if (existing.isSymbolicLink()) {
      throw new AccessPassAuthError(
        `Refusing to overwrite symlinked Access Pass file at ${filePath}.`,
      );
    }
  } catch (error) {
    if (error instanceof AccessPassAuthError) throw error;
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
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tempPath, `${JSON.stringify(data, null, 2)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    if (process.platform !== "win32") chmodSync(tempPath, 0o600);
    renameSync(tempPath, filePath);
    if (process.platform !== "win32") chmodSync(filePath, 0o600);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

function parsePassRecord(raw: unknown): StoredAccessPassRecord {
  if (
    !isRecord(raw) ||
    raw.version !== 1 ||
    raw.auth_method !== "agent_pass" ||
    typeof raw.api_key !== "string" ||
    !raw.api_key.trim() ||
    typeof raw.api_base_url !== "string" ||
    !raw.api_base_url.trim() ||
    typeof raw.expires_at !== "string" ||
    Number.isNaN(Date.parse(raw.expires_at))
  ) {
    throw new AccessPassAuthError("Saved Access Pass file is malformed.");
  }
  const bindingRaw = isRecord(raw.binding) ? raw.binding : null;
  let binding: AccessPassBinding = { kind: "default" };
  if (
    bindingRaw?.kind === "session" &&
    typeof bindingRaw.runtime === "string" &&
    typeof bindingRaw.session === "string"
  ) {
    binding = {
      kind: "session",
      runtime: bindingRaw.runtime,
      session: bindingRaw.session,
    };
  } else if (
    bindingRaw?.kind === "profile" &&
    typeof bindingRaw.profile === "string"
  ) {
    binding = { kind: "profile", profile: bindingRaw.profile };
  }
  return {
    version: 1,
    auth_method: "agent_pass",
    api_key: raw.api_key,
    api_base_url: validateAccessBaseUrl(normalizeBaseUrl(raw.api_base_url)),
    pass_id: typeof raw.pass_id === "string" ? raw.pass_id : null,
    key_id: typeof raw.key_id === "string" ? raw.key_id : null,
    label:
      typeof raw.label === "string" && raw.label ? raw.label : "Agent Pass",
    mode: typeof raw.mode === "string" && raw.mode ? raw.mode : "read_only",
    ...(typeof raw.purpose === "string" ? { purpose: raw.purpose } : {}),
    ...(typeof raw.profile_hint === "string"
      ? { profile_hint: raw.profile_hint }
      : {}),
    ...(typeof raw.mcp_url === "string" ? { mcp_url: raw.mcp_url } : {}),
    ...(typeof raw.manage_url === "string" && raw.manage_url.trim()
      ? { manage_url: raw.manage_url.trim() }
      : {}),
    expires_at: raw.expires_at,
    slice_summary:
      typeof raw.slice_summary === "string" ? raw.slice_summary : null,
    claimed_at:
      typeof raw.claimed_at === "string"
        ? raw.claimed_at
        : new Date().toISOString(),
    revoked_at: typeof raw.revoked_at === "string" ? raw.revoked_at : null,
    token_sha256: typeof raw.token_sha256 === "string" ? raw.token_sha256 : "",
    binding,
  };
}

function toMetadata(record: StoredAccessPassRecord): AccessPassMetadata {
  const {
    api_key: _k,
    version: _v,
    auth_method: _m,
    token_sha256: _h,
    ...meta
  } = record;
  return meta;
}

function resolveSlot(
  configDir: string,
  env: Record<string, string | undefined>,
  explicitProfile?: string,
): { path: string; binding: AccessPassBinding } {
  const profile =
    explicitProfile?.trim() || env[AGENT_PASS_PROFILE_ENV]?.trim() || undefined;
  if (profile) {
    const safe = validateProfile(profile);
    return {
      path: join(configDir, "agent-passes", "profiles", `${safe}.json`),
      binding: { kind: "profile", profile: safe },
    };
  }
  const session = detectSession(env);
  if (session.kind === "ambiguous") {
    throw new AccessPassAuthError(
      `Multiple coding sessions detected in environment. Pass profile or set ${AGENT_PASS_PROFILE_ENV}.`,
    );
  }
  if (session.kind === "detected") {
    return {
      path: join(
        configDir,
        "agent-passes",
        "sessions",
        `${session.runtime}-${session.session}.json`,
      ),
      binding: {
        kind: "session",
        runtime: session.runtime,
        session: session.session,
      },
    };
  }
  return {
    path: join(configDir, "agent-passes", "default.json"),
    binding: { kind: "default" },
  };
}

/**
 * Resolve Primitive credentials with zero configuration for agent sessions.
 *
 * Precedence:
 * 1. Explicit `options.apiKey` (direct caller override, unless conflicting with `options.profile`)
 * 2. `options.profile` / `PRIMITIVE_AGENT_PASS_PROFILE` (fails closed if missing or expired)
 * 3. `PRIMITIVE_AGENT_PROFILE` connected agent profile (fails closed if missing)
 * 4. Active coding session Access Pass (`CLAUDE_CODE_SESSION_ID` / `CODEX_THREAD_ID` / `CODEX_SESSION_ID`) or default local pass (fails closed if expired; takes precedence over ambient `PRIMITIVE_API_KEY`)
 * 5. `PRIMITIVE_API_KEY` environment variable
 *
 * Never falls back to ambient keys or OAuth credentials when a bound Access Pass is expired or revoked.
 */
export function resolveAccessPassAuth(
  options: ResolveAccessPassOptions = {},
): ResolvedAccessPassAuth {
  const env = options.env ?? process.env;
  const configDir = options.configDir ?? defaultPrimitiveConfigDir(env);

  const explicitKey = options.apiKey?.trim();
  const explicitPassProfile =
    options.profile?.trim() || env[AGENT_PASS_PROFILE_ENV]?.trim() || undefined;

  if (explicitKey) {
    if (options.profile?.trim()) {
      throw new AccessPassAuthError("Pass either apiKey or profile, not both.");
    }
    return {
      apiKey: explicitKey,
      apiBaseUrl: normalizeBaseUrl(
        options.apiBaseUrl ?? env.PRIMITIVE_API_BASE_URL,
      ),
      source: "explicit",
    };
  }

  if (explicitPassProfile) {
    const slot = resolveSlot(configDir, env, explicitPassProfile);
    const loaded = readJsonIfPresent(slot.path, true);
    if (!loaded.exists) {
      throw new AccessPassAuthError(
        `Access Pass profile "${explicitPassProfile}" is not saved on this machine.`,
      );
    }
    const record = parsePassRecord(loaded.value);
    if (record.revoked_at) {
      throw new AccessPassAuthError(
        `Access Pass "${record.label}" for profile "${explicitPassProfile}" has been revoked.`,
      );
    }
    return {
      apiKey: record.api_key,
      apiBaseUrl: options.apiBaseUrl?.trim()
        ? validateAccessBaseUrl(normalizeBaseUrl(options.apiBaseUrl))
        : record.api_base_url,
      source: "agent-pass",
      pass: toMetadata(record),
    };
  }

  const agentProfile = env[AGENT_PROFILE_ENV]?.trim();
  if (agentProfile) {
    const safe = validateProfile(agentProfile);
    const profilePath = join(
      configDir,
      "agent-connections",
      "profiles",
      safe,
      "connection.json",
    );
    const loaded = readJsonIfPresent(profilePath, true);
    const raw = loaded.exists ? loaded.value : null;
    if (
      !isRecord(raw) ||
      typeof raw.api_key !== "string" ||
      !raw.api_key.trim()
    ) {
      throw new AccessPassAuthError(
        `Connected agent profile "${safe}" selected by ${AGENT_PROFILE_ENV} is not saved on this machine.`,
      );
    }
    return {
      apiKey: raw.api_key,
      apiBaseUrl: normalizeBaseUrl(
        options.apiBaseUrl ??
          (typeof raw.api_base_url === "string" ? raw.api_base_url : undefined),
      ),
      source: "agent-profile",
    };
  }

  const slot = resolveSlot(configDir, env);
  const loaded = readJsonIfPresent(slot.path, true);
  if (loaded.exists) {
    const record = parsePassRecord(loaded.value);
    if (record.revoked_at) {
      throw new AccessPassAuthError(
        `The bound Primitive Access Pass "${record.label}" has been revoked. Request a fresh pass and reconnect.`,
      );
    }
    return {
      apiKey: record.api_key,
      apiBaseUrl: options.apiBaseUrl?.trim()
        ? validateAccessBaseUrl(normalizeBaseUrl(options.apiBaseUrl))
        : record.api_base_url,
      source: "agent-pass",
      pass: toMetadata(record),
    };
  }

  const envKey = env.PRIMITIVE_API_KEY?.trim();
  if (envKey) {
    if (isGlobalCliAuthLocked(configDir, options.now ?? Date.now)) {
      throw new AccessPassAuthError(
        "Global Primitive credentials are locked (`primitive lock` is active). Claim a scoped Access Pass with `primitive connect <url>`, or ask the user to run `primitive unlock` in their terminal.",
      );
    }
    return {
      apiKey: envKey,
      apiBaseUrl: normalizeBaseUrl(
        options.apiBaseUrl ?? env.PRIMITIVE_API_BASE_URL,
      ),
      source: "env",
    };
  }

  throw new AccessPassAuthError(
    "No Primitive API key or active Access Pass was found. Set PRIMITIVE_API_KEY or run `primitive connect <url>`.",
  );
}

/**
 * Create a {@link PrimitiveClient} automatically from `PRIMITIVE_API_KEY`,
 * the active session's claimed Access Pass, or `PRIMITIVE_AGENT_PROFILE`.
 */
export function createClientFromSession(
  options: ResolveAccessPassOptions &
    Omit<PrimitiveClientOptions, "apiKey" | "apiBaseUrl"> = {},
): PrimitiveClient {
  const { apiKey, apiBaseUrl, configDir, profile, env, now, ...clientOpts } =
    options;
  const resolved = resolveAccessPassAuth({
    apiKey,
    apiBaseUrl,
    configDir,
    profile,
    env,
    now,
  });
  return new PrimitiveClient({
    ...clientOpts,
    apiKey: resolved.apiKey,
    apiBaseUrl: resolved.apiBaseUrl,
  });
}

function deriveSliceSummary(
  data: Record<string, unknown>,
  grantSummary: Record<string, unknown> | null,
): string | null {
  if (typeof data.slice_summary === "string" && data.slice_summary.trim()) {
    return data.slice_summary.trim();
  }
  const mailScope =
    grantSummary && isRecord(grantSummary.mail_scope)
      ? grantSummary.mail_scope
      : null;
  if (!mailScope) return null;
  if (mailScope.kind === "snapshot") {
    const label =
      typeof mailScope.snapshot_label === "string" &&
      mailScope.snapshot_label.trim()
        ? mailScope.snapshot_label.trim()
        : "Frozen snapshot";
    const count =
      typeof mailScope.snapshot_email_count === "number"
        ? mailScope.snapshot_email_count
        : null;
    return count !== null
      ? `${label} (${count} ${count === 1 ? "email" : "emails"})`
      : label;
  }
  if (mailScope.kind === "org") {
    return "Organization mailboxes";
  }
  const parts: string[] = [];
  if (Array.isArray(mailScope.addresses) && mailScope.addresses.length > 0) {
    const addrs = mailScope.addresses.filter(
      (a): a is string => typeof a === "string" && a.length > 0,
    );
    if (addrs.length > 0) parts.push(addrs.join(", "));
  }
  if (Array.isArray(mailScope.domains) && mailScope.domains.length > 0) {
    const doms = mailScope.domains.filter(
      (d): d is string => typeof d === "string" && d.length > 0,
    );
    if (doms.length > 0) parts.push(`domains: ${doms.join(", ")}`);
  }
  if (Array.isArray(mailScope.rules) && mailScope.rules.length > 0) {
    parts.push(`${mailScope.rules.length} rule(s)`);
  }
  return parts.length > 0 ? parts.join("; ") : null;
}

/**
 * Claim a presigned Primitive Access Pass URL or `pit_v1_` token and return an
 * authenticated {@link PrimitiveClient}. Claim results are cached locally with
 * `0600` permissions keyed by `sha256(token)`, so re-running a script with the
 * same pass URL reuses the claimed credential idempotently instead of failing
 * with `409 already_claimed`.
 */
export async function claimAccessPass(
  tokenOrUrl: string,
  options: ClaimAccessPassOptions = {},
): Promise<ClaimedAccessPassResult> {
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now;
  const configDir = options.configDir ?? defaultPrimitiveConfigDir(env);
  const passRootDir = join(configDir, "agent-passes");
  const { token, apiBaseUrl } = parseAccessPassTokenOrUrl(
    tokenOrUrl,
    options.apiBaseUrl,
  );
  const hash = tokenSha256(token);
  const cachePath = join(passRootDir, "claims", `${hash}.json`);
  const slot =
    options.bindToSession === false
      ? null
      : resolveSlot(configDir, env, options.profile);

  const cachedLoaded = readJsonIfPresent(cachePath, true);
  if (cachedLoaded.exists) {
    try {
      const cached = parsePassRecord(cachedLoaded.value);
      if (!cached.revoked_at) {
        const effective: StoredAccessPassRecord = slot
          ? { ...cached, binding: slot.binding }
          : cached;
        if (slot) {
          writePrivateJsonAtomic(slot.path, effective, passRootDir);
        }
        return {
          client: new PrimitiveClient({
            apiKey: effective.api_key,
            apiBaseUrl: effective.api_base_url,
          }),
          pass: toMetadata(effective),
          reused: true,
          preview: null,
          guide: null,
        };
      }
    } catch {
      // Ignore corrupt cache and attempt a fresh claim.
    }
  }

  const fetchImpl = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(`${apiBaseUrl}/access/claim`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({ token }),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new AccessPassAuthError(`Could not claim Access Pass: ${detail}`);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      isRecord(payload) &&
      isRecord(payload.error) &&
      typeof payload.error.message === "string"
        ? payload.error.message
        : `HTTP ${response.status}`;
    throw new AccessPassAuthError(`Could not claim Access Pass: ${message}`);
  }

  const data =
    isRecord(payload) && isRecord(payload.data) ? payload.data : payload;
  if (!isRecord(data) || typeof data.api_key !== "string" || !data.api_key) {
    throw new AccessPassAuthError(
      "Primitive returned an unexpected Access Pass claim response.",
    );
  }

  const grantSummary = isRecord(data.grant_summary) ? data.grant_summary : null;
  const resolvedApiBaseUrl =
    typeof data.api_base_url === "string" && data.api_base_url.trim()
      ? validateAccessBaseUrl(data.api_base_url.trim())
      : apiBaseUrl;
  const expiresAt =
    typeof data.expires_at === "string" &&
    !Number.isNaN(Date.parse(data.expires_at))
      ? data.expires_at
      : new Date(now() + 4 * 60 * 60 * 1000).toISOString();

  const label =
    grantSummary &&
    typeof grantSummary.label === "string" &&
    grantSummary.label.trim()
      ? grantSummary.label.trim()
      : typeof data.label === "string" && data.label.trim()
        ? data.label.trim()
        : "Agent Pass";

  const mode =
    grantSummary &&
    typeof grantSummary.mode === "string" &&
    grantSummary.mode.trim()
      ? grantSummary.mode.trim()
      : typeof data.mode === "string" && data.mode.trim()
        ? data.mode.trim()
        : "read_only";

  const purpose =
    typeof data.purpose === "string" && data.purpose.trim()
      ? data.purpose.trim()
      : grantSummary &&
          typeof grantSummary.purpose === "string" &&
          grantSummary.purpose.trim()
        ? grantSummary.purpose.trim()
        : null;

  const record: StoredAccessPassRecord = {
    version: 1,
    auth_method: "agent_pass",
    api_key: data.api_key,
    api_base_url: resolvedApiBaseUrl,
    pass_id: typeof data.pass_id === "string" ? data.pass_id : null,
    key_id: typeof data.key_id === "string" ? data.key_id : null,
    label,
    mode,
    ...(purpose ? { purpose } : {}),
    ...(typeof data.profile_hint === "string" && data.profile_hint.trim()
      ? { profile_hint: data.profile_hint.trim() }
      : {}),
    ...(typeof data.mcp_url === "string" && data.mcp_url.trim()
      ? { mcp_url: data.mcp_url.trim() }
      : {}),
    ...(typeof data.manage_url === "string" && data.manage_url.trim()
      ? { manage_url: data.manage_url.trim() }
      : {}),
    expires_at: expiresAt,
    slice_summary: deriveSliceSummary(data, grantSummary),
    claimed_at: new Date(now()).toISOString(),
    revoked_at: null,
    token_sha256: hash,
    binding: slot ? slot.binding : { kind: "default" },
  };

  writePrivateJsonAtomic(cachePath, record, passRootDir);
  if (slot) {
    writePrivateJsonAtomic(slot.path, record, passRootDir);
  }

  return {
    client: new PrimitiveClient({
      apiKey: record.api_key,
      apiBaseUrl: record.api_base_url,
    }),
    pass: toMetadata(record),
    reused: false,
    grant_summary: grantSummary,
    preview: data.preview ?? null,
    guide: data.guide ?? null,
  };
}
