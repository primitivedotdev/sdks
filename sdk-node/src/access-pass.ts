import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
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
  | { kind: "session"; runtime: "claude" | "codex"; session: string }
  | { kind: "profile"; profile: string }
  | { kind: "default" };

export type AccessPassMetadata = {
  pass_id: string | null;
  key_id: string | null;
  label: string;
  mode: string;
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
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname === "::1"
  );
}

function validateAccessBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AccessPassAuthError("Access Pass URL is not a valid URL.");
  }
  const ok =
    parsed.protocol === "https:" ||
    (parsed.protocol === "http:" && isLocalhost(parsed.hostname));
  if (!ok) {
    throw new AccessPassAuthError(
      "Access Pass URL must use https (or http only for localhost).",
    );
  }
  return `${parsed.origin}/v1`;
}

export function defaultPrimitiveConfigDir(
  env: Record<string, string | undefined> = process.env,
): string {
  const explicit = env[CONFIG_DIR_ENV]?.trim();
  if (explicit) return explicit;
  if (process.platform === "win32" && env.LOCALAPPDATA?.trim()) {
    return join(env.LOCALAPPDATA.trim(), "primitive");
  }
  const xdg = env.XDG_CONFIG_HOME?.trim();
  if (xdg) return join(xdg, "primitive");
  return join(homedir(), ".config", "primitive");
}

function detectSession(
  env: Record<string, string | undefined>,
):
  | { kind: "detected"; runtime: "claude" | "codex"; session: string }
  | { kind: "none" }
  | { kind: "ambiguous" } {
  const candidates: Array<{ runtime: "claude" | "codex"; session: string }> =
    [];
  const claude = env.CLAUDE_CODE_SESSION_ID?.trim().toLowerCase();
  if (claude && SESSION_UUID_PATTERN.test(claude)) {
    candidates.push({ runtime: "claude", session: claude });
  }
  const codex = (env.CODEX_THREAD_ID ?? env.CODEX_SESSION_ID)
    ?.trim()
    .toLowerCase();
  if (codex && SESSION_UUID_PATTERN.test(codex)) {
    candidates.push({ runtime: "codex", session: codex });
  }
  const [only] = candidates;
  if (!only) return { kind: "none" };
  if (candidates.length > 1) return { kind: "ambiguous" };
  return { kind: "detected", ...only };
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
  const leading = `"'<>()`;
  const trailing = `"'<>().,;`;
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

function readJsonIfPresent(filePath: string): unknown | null {
  try {
    return JSON.parse(readFileSync(filePath, "utf8")) as unknown;
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      (error as { code?: unknown }).code === "ENOENT"
    ) {
      return null;
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new AccessPassAuthError(
      `Could not read Access Pass file at ${filePath}: ${detail}`,
    );
  }
}

function writePrivateJsonAtomic(filePath: string, data: unknown): void {
  mkdirSync(dirname(filePath), { mode: 0o700, recursive: true });
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tempPath, `${JSON.stringify(data, null, 2)}\n`, {
      mode: 0o600,
    });
    chmodSync(tempPath, 0o600);
    renameSync(tempPath, filePath);
    chmodSync(filePath, 0o600);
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
    (bindingRaw.runtime === "claude" || bindingRaw.runtime === "codex") &&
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
    api_base_url: normalizeBaseUrl(raw.api_base_url),
    pass_id: typeof raw.pass_id === "string" ? raw.pass_id : null,
    key_id: typeof raw.key_id === "string" ? raw.key_id : null,
    label:
      typeof raw.label === "string" && raw.label ? raw.label : "Agent Pass",
    mode: typeof raw.mode === "string" && raw.mode ? raw.mode : "read_only",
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

function isExpired(
  record: Pick<StoredAccessPassRecord, "expires_at" | "revoked_at">,
  now: () => number,
): boolean {
  return Boolean(record.revoked_at) || Date.parse(record.expires_at) <= now();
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
 * 1. Explicit `options.apiKey`
 * 2. `PRIMITIVE_API_KEY` environment variable
 * 3. `PRIMITIVE_AGENT_PASS_PROFILE` (fails closed if missing or expired)
 * 4. `PRIMITIVE_AGENT_PROFILE` connected agent profile (fails closed if missing)
 * 5. Active coding session Access Pass (`CLAUDE_CODE_SESSION_ID` / `CODEX_THREAD_ID` / `CODEX_SESSION_ID`)
 * 6. Default local Access Pass (`<configDir>/agent-passes/default.json`)
 *
 * Never falls back to member OAuth credentials when a bound Access Pass is expired or revoked.
 */
export function resolveAccessPassAuth(
  options: ResolveAccessPassOptions = {},
): ResolvedAccessPassAuth {
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now;
  const configDir = options.configDir ?? defaultPrimitiveConfigDir(env);

  const explicitKey = options.apiKey?.trim();
  if (explicitKey) {
    return {
      apiKey: explicitKey,
      apiBaseUrl: normalizeBaseUrl(
        options.apiBaseUrl ?? env.PRIMITIVE_API_BASE_URL,
      ),
      source: "explicit",
    };
  }

  const envKey = env.PRIMITIVE_API_KEY?.trim();
  if (envKey) {
    return {
      apiKey: envKey,
      apiBaseUrl: normalizeBaseUrl(
        options.apiBaseUrl ?? env.PRIMITIVE_API_BASE_URL,
      ),
      source: "env",
    };
  }

  const explicitPassProfile =
    options.profile?.trim() || env[AGENT_PASS_PROFILE_ENV]?.trim() || undefined;
  if (explicitPassProfile) {
    const slot = resolveSlot(configDir, env, explicitPassProfile);
    const raw = readJsonIfPresent(slot.path);
    if (!raw) {
      throw new AccessPassAuthError(
        `Access Pass profile "${explicitPassProfile}" is not saved on this machine.`,
      );
    }
    const record = parsePassRecord(raw);
    if (isExpired(record, now)) {
      throw new AccessPassAuthError(
        `Access Pass "${record.label}" for profile "${explicitPassProfile}" has expired or been revoked.`,
      );
    }
    return {
      apiKey: record.api_key,
      apiBaseUrl: options.apiBaseUrl
        ? normalizeBaseUrl(options.apiBaseUrl)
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
    const raw = readJsonIfPresent(profilePath);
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
  const raw = readJsonIfPresent(slot.path);
  if (raw) {
    const record = parsePassRecord(raw);
    if (isExpired(record, now)) {
      throw new AccessPassAuthError(
        `The bound Primitive Access Pass "${record.label}" has expired or been revoked. Request a fresh pass and reconnect.`,
      );
    }
    return {
      apiKey: record.api_key,
      apiBaseUrl: options.apiBaseUrl
        ? normalizeBaseUrl(options.apiBaseUrl)
        : record.api_base_url,
      source: "agent-pass",
      pass: toMetadata(record),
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
  const { token, apiBaseUrl } = parseAccessPassTokenOrUrl(
    tokenOrUrl,
    options.apiBaseUrl,
  );
  const hash = tokenSha256(token);
  const cachePath = join(configDir, "agent-passes", "claims", `${hash}.json`);
  const slot = resolveSlot(configDir, env, options.profile);

  const cachedRaw = readJsonIfPresent(cachePath);
  if (cachedRaw) {
    try {
      const cached = parsePassRecord(cachedRaw);
      if (!isExpired(cached, now)) {
        if (options.bindToSession !== false) {
          writePrivateJsonAtomic(slot.path, {
            ...cached,
            binding: slot.binding,
          });
        }
        return {
          client: new PrimitiveClient({
            apiKey: cached.api_key,
            apiBaseUrl: cached.api_base_url,
          }),
          pass: toMetadata(cached),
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

  const resolvedApiBaseUrl =
    typeof data.api_base_url === "string" && data.api_base_url.trim()
      ? validateAccessBaseUrl(data.api_base_url.trim())
      : apiBaseUrl;
  const expiresAt =
    typeof data.expires_at === "string" &&
    !Number.isNaN(Date.parse(data.expires_at))
      ? data.expires_at
      : new Date(now() + 4 * 60 * 60 * 1000).toISOString();

  const record: StoredAccessPassRecord = {
    version: 1,
    auth_method: "agent_pass",
    api_key: data.api_key,
    api_base_url: resolvedApiBaseUrl,
    pass_id: typeof data.pass_id === "string" ? data.pass_id : null,
    key_id: typeof data.key_id === "string" ? data.key_id : null,
    label:
      typeof data.label === "string" && data.label.trim()
        ? data.label.trim()
        : "Agent Pass",
    mode:
      typeof data.mode === "string" && data.mode.trim()
        ? data.mode.trim()
        : "read_only",
    expires_at: expiresAt,
    slice_summary:
      typeof data.slice_summary === "string" ? data.slice_summary : null,
    claimed_at: new Date(now()).toISOString(),
    revoked_at: null,
    token_sha256: hash,
    binding: slot.binding,
  };

  writePrivateJsonAtomic(cachePath, record);
  if (options.bindToSession !== false) {
    writePrivateJsonAtomic(slot.path, record);
  }

  return {
    client: new PrimitiveClient({
      apiKey: record.api_key,
      apiBaseUrl: record.api_base_url,
    }),
    pass: toMetadata(record),
    reused: false,
    preview: data.preview ?? null,
    guide: data.guide ?? null,
  };
}
