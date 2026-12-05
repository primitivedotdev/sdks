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
import { dirname, join, resolve } from "node:path";
import { DEFAULT_API_BASE_URL } from "@primitivedotdev/api-core";
import { detectRuntimeSession } from "./runtime-session.js";

export const AGENT_PASS_PROFILE_ENV = "PRIMITIVE_AGENT_PASS_PROFILE";

const AGENT_PASS_DIR = "agent-passes";
const PROFILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/;
const TOKEN_PATTERN = /\b(pit_v1_[A-Za-z0-9_-]{16,256})\b/;
const EXACT_TOKEN_PATTERN = /^pit_v1_[A-Za-z0-9_-]{16,256}$/;

export class AgentPassAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentPassAuthError";
  }
}

export type AgentPassBinding =
  | { kind: "session"; runtime: string; session: string }
  | { kind: "profile"; profile: string }
  | { kind: "default" };

export type StoredAgentPass = {
  version: 1;
  auth_method: "agent_pass";
  api_key: string;
  api_base_url: string;
  pass_id: string | null;
  key_id: string | null;
  label: string;
  mode: string;
  purpose?: string | null;
  profile_hint?: string | null;
  mcp_url?: string | null;
  manage_url?: string | null;
  expires_at: string;
  slice_summary: string | null;
  claimed_at: string;
  revoked_at: string | null;
  token_sha256: string;
  binding: AgentPassBinding;
};

export type AgentPassMetadata = Omit<StoredAgentPass, "api_key">;

export type ClaimAccessPassResponse = {
  api_key: string;
  api_base_url: string;
  pass_id: string | null;
  key_id: string | null;
  label: string;
  mode: string;
  purpose: string | null;
  profile_hint: string | null;
  mcp_url: string | null;
  manage_url: string | null;
  expires_at: string;
  slice_summary: string | null;
  grant_summary: unknown;
  preview: unknown;
  guide: unknown;
};

type Env = Record<string, string | undefined>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1;
  return value.slice(0, end);
}

function normalizeBaseUrl(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_API_BASE_URL;
  return stripTrailingSlashes(trimmed);
}

function isLocalhostHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "[::1]" ||
    lower === "::1"
  );
}

export function validateAccessBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AgentPassAuthError(
      "Access Pass URL is not a valid URL. Paste the full presigned access URL or pit_v1_ token.",
    );
  }
  if (parsed.username || parsed.password) {
    throw new AgentPassAuthError(
      "Access Pass URL must not include embedded credentials.",
    );
  }
  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    parsed.protocol === "http:" && isLocalhostHostname(parsed.hostname);
  if (!isHttps && !isLocalHttp) {
    throw new AgentPassAuthError(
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

export function validateAgentPassProfileName(profile: string): string {
  const trimmed = profile.trim();
  if (!PROFILE_NAME_PATTERN.test(trimmed)) {
    throw new AgentPassAuthError(
      "Profile name must start with a letter or number and contain only letters, numbers, dots, underscores, or hyphens (at most 63 characters).",
    );
  }
  return trimmed;
}

export function agentPassTokenSha256(token: string): string {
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

export function parseAccessPassInput(
  rawInput: string,
  explicitApiBaseUrl?: string,
): { token: string; apiBaseUrl: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new AgentPassAuthError(
      "No Access Pass URL or pit_v1_ token was provided. Pass it as an argument or pipe it on stdin.",
    );
  }

  const urlMatch = extractUrlWithToken(trimmed);
  if (urlMatch) {
    const inferredBaseUrl = validateAccessBaseUrl(urlMatch.url);
    const apiBaseUrl = explicitApiBaseUrl?.trim()
      ? validateAccessBaseUrl(normalizeBaseUrl(explicitApiBaseUrl))
      : inferredBaseUrl;
    return { token: urlMatch.token, apiBaseUrl };
  }

  const tokenMatch = TOKEN_PATTERN.exec(trimmed);
  if (tokenMatch?.[1]) {
    const apiBaseUrl = explicitApiBaseUrl?.trim()
      ? validateAccessBaseUrl(normalizeBaseUrl(explicitApiBaseUrl))
      : DEFAULT_API_BASE_URL;
    return { token: tokenMatch[1], apiBaseUrl };
  }

  throw new AgentPassAuthError(
    "Could not find a valid Primitive Access Pass URL or pit_v1_ token in the input.",
  );
}

export function agentPassMetadata(pass: StoredAgentPass): AgentPassMetadata {
  const { api_key: _redacted, ...meta } = pass;
  return meta;
}

export function agentPassRootDir(configDir: string): string {
  return join(configDir, AGENT_PASS_DIR);
}

export function agentPassClaimCachePath(
  configDir: string,
  tokenHash: string,
): string {
  return join(agentPassRootDir(configDir), "claims", `${tokenHash}.json`);
}

const SAFE_SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{3,63}$/;

const EXTRA_AGENT_SESSION_VARS: ReadonlyArray<{
  runtime: string;
  variables: readonly string[];
}> = [
  { runtime: "primitive", variables: ["PRIMITIVE_SESSION_ID"] },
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

function sanitizeSessionTokenForFilename(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (SAFE_SESSION_ID_PATTERN.test(lower)) return lower;
  return createHash("sha256").update(lower).digest("hex").slice(0, 32);
}

function detectExtraAgentSession(
  env: Env,
): { runtime: string; session: string } | null {
  for (const entry of EXTRA_AGENT_SESSION_VARS) {
    for (const variable of entry.variables) {
      const value = env[variable]?.trim();
      if (!value) continue;
      return {
        runtime: entry.runtime,
        session: sanitizeSessionTokenForFilename(value),
      };
    }
  }
  return null;
}

export function resolveAgentPassSlot(params: {
  configDir: string;
  profile?: string;
  env?: Env;
}): { path: string; binding: AgentPassBinding } {
  const env = params.env ?? process.env;
  const profileName =
    params.profile?.trim() || env[AGENT_PASS_PROFILE_ENV]?.trim() || undefined;
  if (profileName) {
    const safe = validateAgentPassProfileName(profileName);
    return {
      path: join(
        agentPassRootDir(params.configDir),
        "profiles",
        `${safe}.json`,
      ),
      binding: { kind: "profile", profile: safe },
    };
  }

  // PRIMITIVE_SESSION_ID is an explicit universal override when multiple harnesses run.
  const explicitPrimitiveSession = env.PRIMITIVE_SESSION_ID?.trim();
  if (explicitPrimitiveSession) {
    const session = sanitizeSessionTokenForFilename(explicitPrimitiveSession);
    return {
      path: join(
        agentPassRootDir(params.configDir),
        "sessions",
        `primitive-${session}.json`,
      ),
      binding: { kind: "session", runtime: "primitive", session },
    };
  }

  const detected = detectRuntimeSession(env);
  if (detected.kind === "ambiguous") {
    throw new AgentPassAuthError(
      `Multiple coding agent sessions were detected in this environment (${detected.candidates.map((c) => `${c.variable}=${c.session}`).join(", ")}). Pass --profile <name> or set ${AGENT_PASS_PROFILE_ENV} to bind an Access Pass explicitly.`,
    );
  }
  if (detected.kind === "detected") {
    return {
      path: join(
        agentPassRootDir(params.configDir),
        "sessions",
        `${detected.runtime}-${detected.session}.json`,
      ),
      binding: {
        kind: "session",
        runtime: detected.runtime,
        session: detected.session,
      },
    };
  }

  const extra = detectExtraAgentSession(env);
  if (extra) {
    return {
      path: join(
        agentPassRootDir(params.configDir),
        "sessions",
        `${extra.runtime}-${extra.session}.json`,
      ),
      binding: {
        kind: "session",
        runtime: extra.runtime,
        session: extra.session,
      },
    };
  }

  return {
    path: join(agentPassRootDir(params.configDir), "default.json"),
    binding: { kind: "default" },
  };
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
        throw new AgentPassAuthError(
          `Refusing to use symlinked Access Pass directory at ${current}.`,
        );
      }
      chmodSync(current, 0o700);
    } catch (error) {
      if (error instanceof AgentPassAuthError) throw error;
      break;
    }
    if (!resolvedStop || current === resolvedStop) break;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

function assertPrivateRegularFile(filePath: string): void {
  const st = lstatSync(filePath);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new AgentPassAuthError(
      `Refusing to read Access Pass at ${filePath}: expected a regular file.`,
    );
  }
  if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
    throw new AgentPassAuthError(
      `Refusing to read Access Pass at ${filePath}: file permissions are too open. Run \`chmod 600 "${filePath}"\` or \`primitive disconnect --local-only\`.`,
    );
  }
}

function writePrivateJsonAtomic(
  filePath: string,
  data: unknown,
  privateRootDir?: string,
): void {
  const dir = dirname(filePath);
  ensurePrivateDir(dir, privateRootDir);
  try {
    const existing = lstatSync(filePath);
    if (existing.isSymbolicLink()) {
      throw new AgentPassAuthError(
        `Refusing to overwrite symlinked Access Pass file at ${filePath}.`,
      );
    }
  } catch (error) {
    if (error instanceof AgentPassAuthError) throw error;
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

function parseStoredAgentPass(raw: unknown): StoredAgentPass {
  if (!isRecord(raw) || raw.version !== 1 || raw.auth_method !== "agent_pass") {
    throw new AgentPassAuthError(
      "Saved Access Pass file is malformed. Run `primitive disconnect --local-only` and reconnect with a fresh pass.",
    );
  }
  if (typeof raw.api_key !== "string" || raw.api_key.trim().length === 0) {
    throw new AgentPassAuthError(
      "Saved Access Pass file is missing its credential. Run `primitive disconnect --local-only` and reconnect.",
    );
  }
  if (
    typeof raw.api_base_url !== "string" ||
    raw.api_base_url.trim().length === 0
  ) {
    throw new AgentPassAuthError(
      "Saved Access Pass file is missing api_base_url. Run `primitive disconnect --local-only` and reconnect.",
    );
  }
  if (
    typeof raw.expires_at !== "string" ||
    Number.isNaN(Date.parse(raw.expires_at))
  ) {
    throw new AgentPassAuthError(
      "Saved Access Pass file has an invalid expires_at timestamp. Run `primitive disconnect --local-only` and reconnect.",
    );
  }
  const bindingRaw = isRecord(raw.binding) ? raw.binding : null;
  let binding: AgentPassBinding = { kind: "default" };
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
    ...(typeof raw.manage_url === "string"
      ? { manage_url: raw.manage_url }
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

export function readAgentPassFile(filePath: string): StoredAgentPass | null {
  let rawText: string;
  try {
    assertPrivateRegularFile(filePath);
    rawText = readFileSync(filePath, "utf8");
  } catch (error) {
    if (error instanceof AgentPassAuthError) throw error;
    if (
      error &&
      typeof error === "object" &&
      (error as { code?: unknown }).code === "ENOENT"
    ) {
      return null;
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new AgentPassAuthError(`Could not read saved Access Pass: ${detail}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new AgentPassAuthError(
      "Saved Access Pass file is not valid JSON. Run `primitive disconnect --local-only` and reconnect.",
    );
  }
  return parseStoredAgentPass(parsed);
}

export function isAgentPassExpired(
  pass: Pick<StoredAgentPass, "expires_at" | "revoked_at">,
  now: () => number = Date.now,
): boolean {
  if (pass.revoked_at) return true;
  return Date.parse(pass.expires_at) <= now();
}

export function saveAgentPass(params: {
  configDir: string;
  pass: StoredAgentPass;
  slotPath: string;
}): void {
  const rootDir = agentPassRootDir(params.configDir);
  writePrivateJsonAtomic(params.slotPath, params.pass, rootDir);
  if (params.pass.token_sha256) {
    const cachePath = agentPassClaimCachePath(
      params.configDir,
      params.pass.token_sha256,
    );
    writePrivateJsonAtomic(cachePath, params.pass, rootDir);
  }
}

export function loadCachedAgentPassByToken(params: {
  configDir: string;
  token: string;
  now?: () => number;
}): StoredAgentPass | null {
  const hash = agentPassTokenSha256(params.token);
  const cachePath = agentPassClaimCachePath(params.configDir, hash);
  try {
    const cached = readAgentPassFile(cachePath);
    // Only skip locally-revoked cached passes; passes extended in place on the
    // server past their initial claim-time expires_at must still reuse the cache
    // rather than failing with 409 trying to re-claim a single-use pit_v1_ token.
    if (!cached || cached.revoked_at) return null;
    return cached;
  } catch {
    return null;
  }
}

export function extractWhoamiGrantDetails(grantData: unknown): {
  permissions: string[];
  expiresAt: string | null;
  accessPass: {
    id: string | null;
    name: string | null;
    mode: string | null;
    manageUrl: string | null;
  } | null;
} {
  if (!isRecord(grantData)) {
    return { permissions: [], expiresAt: null, accessPass: null };
  }
  const root = isRecord(grantData.data) ? grantData.data : grantData;
  const grantObj = isRecord(root.grant) ? root.grant : null;
  const rawPerms = Array.isArray(grantObj?.permissions)
    ? grantObj.permissions
    : Array.isArray(root.permissions)
      ? root.permissions
      : [];
  const permissions = rawPerms.filter(
    (p): p is string => typeof p === "string",
  );
  const rawExpires =
    typeof grantObj?.expires_at === "string" &&
    !Number.isNaN(Date.parse(grantObj.expires_at))
      ? grantObj.expires_at
      : null;
  const rawPass = isRecord(root.access_pass) ? root.access_pass : null;
  const accessPass = rawPass
    ? {
        id: typeof rawPass.id === "string" ? rawPass.id : null,
        name:
          typeof rawPass.name === "string" && rawPass.name.trim()
            ? rawPass.name.trim()
            : null,
        mode:
          typeof rawPass.mode === "string" && rawPass.mode.trim()
            ? rawPass.mode.trim()
            : null,
        manageUrl:
          typeof rawPass.manage_url === "string" && rawPass.manage_url.trim()
            ? rawPass.manage_url.trim()
            : null,
      }
    : null;
  return { permissions, expiresAt: rawExpires, accessPass };
}

export function syncAgentPassMetadataFromGrant(params: {
  configDir: string;
  pass: AgentPassMetadata;
  grantData: unknown;
  env?: Env;
}): { pass: AgentPassMetadata; permissions: string[] } {
  const details = extractWhoamiGrantDetails(params.grantData);
  const updatedMeta: AgentPassMetadata = {
    ...params.pass,
    ...(details.expiresAt ? { expires_at: details.expiresAt } : {}),
    ...(details.accessPass?.id ? { pass_id: details.accessPass.id } : {}),
    ...(details.accessPass?.name ? { label: details.accessPass.name } : {}),
    ...(details.accessPass?.mode ? { mode: details.accessPass.mode } : {}),
    ...(details.accessPass?.manageUrl
      ? { manage_url: details.accessPass.manageUrl }
      : {}),
  };
  const changed =
    updatedMeta.expires_at !== params.pass.expires_at ||
    updatedMeta.label !== params.pass.label ||
    updatedMeta.mode !== params.pass.mode ||
    updatedMeta.pass_id !== params.pass.pass_id ||
    updatedMeta.manage_url !== params.pass.manage_url;
  if (changed) {
    try {
      const explicitProfile =
        params.pass.binding.kind === "profile"
          ? params.pass.binding.profile
          : undefined;
      const slot = resolveAgentPassSlot({
        configDir: params.configDir,
        profile: explicitProfile,
        env: params.env,
      });
      const existing = readAgentPassFile(slot.path);
      if (existing && !existing.revoked_at) {
        saveAgentPass({
          configDir: params.configDir,
          slotPath: slot.path,
          pass: {
            ...existing,
            expires_at: updatedMeta.expires_at,
            label: updatedMeta.label,
            mode: updatedMeta.mode,
            pass_id: updatedMeta.pass_id,
            ...(updatedMeta.manage_url
              ? { manage_url: updatedMeta.manage_url }
              : {}),
          },
        });
      }
    } catch {
      // Best-effort local metadata sync; never fail read commands on disk write errors.
    }
  }
  return { pass: updatedMeta, permissions: details.permissions };
}

export function loadActiveAgentPass(params: {
  configDir: string;
  profile?: string;
  env?: Env;
  now?: () => number;
}): { pass: StoredAgentPass; path: string } | null {
  const env = params.env ?? process.env;
  const explicitProfile =
    params.profile?.trim() || env[AGENT_PASS_PROFILE_ENV]?.trim() || undefined;
  const slot = resolveAgentPassSlot({
    configDir: params.configDir,
    profile: explicitProfile,
    env,
  });
  const pass = readAgentPassFile(slot.path);
  if (!pass) {
    if (explicitProfile) {
      throw new AgentPassAuthError(
        `Access Pass profile "${explicitProfile}" selected by ${AGENT_PASS_PROFILE_ENV} is not saved on this machine. Run \`primitive connect --profile ${explicitProfile} <url>\` or unset ${AGENT_PASS_PROFILE_ENV}.`,
      );
    }
    return null;
  }
  if (pass.revoked_at) {
    const scopeHint =
      slot.binding.kind === "session"
        ? "this session"
        : slot.binding.kind === "profile"
          ? `profile "${slot.binding.profile}"`
          : "this machine";
    throw new AgentPassAuthError(
      `The Primitive Access Pass bound to ${scopeHint} (${pass.label}) has been revoked. Refusing to fall back to any other login. Request a fresh Access Pass and run \`primitive connect <url>\`, or run \`primitive disconnect --local-only\` to clear the binding.`,
    );
  }
  // Do not refuse locally when pass.expires_at is in the past: passes can be
  // extended in place on the server without reconnecting. Returning the bound
  // pass still prevents silent fallback to OAuth or ambient PRIMITIVE_API_KEY,
  // while letting the API accept extended passes and reject genuinely expired ones.
  return { pass, path: slot.path };
}

export function deleteAgentPass(params: {
  configDir: string;
  slotPath: string;
  tokenSha256?: string;
}): void {
  rmSync(params.slotPath, { force: true });
  if (params.tokenSha256) {
    rmSync(agentPassClaimCachePath(params.configDir, params.tokenSha256), {
      force: true,
    });
  }
}

function extractErrorMessage(payload: unknown, status: number): string {
  if (isRecord(payload)) {
    const inner = isRecord(payload.error) ? payload.error : payload;
    const message =
      typeof inner.message === "string"
        ? inner.message
        : typeof payload.message === "string"
          ? payload.message
          : null;
    const code = typeof inner.code === "string" ? inner.code : null;
    if (message && code) return `${message} (${code}, HTTP ${status})`;
    if (message) return `${message} (HTTP ${status})`;
    if (code) return `${code} (HTTP ${status})`;
  }
  return `Request failed with HTTP ${status}`;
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

export async function claimAccessPassRemote(params: {
  token: string;
  apiBaseUrl: string;
  fetch?: typeof fetch;
}): Promise<ClaimAccessPassResponse> {
  const fetchImpl = params.fetch ?? fetch;
  const endpoint = `${normalizeBaseUrl(params.apiBaseUrl)}/access/claim`;
  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({ token: params.token }),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new AgentPassAuthError(
      `Could not reach Primitive to claim the Access Pass: ${detail}`,
    );
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new AgentPassAuthError(
      `Could not claim Access Pass: ${extractErrorMessage(payload, response.status)}`,
    );
  }

  const data =
    isRecord(payload) && isRecord(payload.data) ? payload.data : payload;
  if (!isRecord(data) || typeof data.api_key !== "string" || !data.api_key) {
    throw new AgentPassAuthError(
      "Primitive returned an unexpected Access Pass claim response.",
    );
  }

  const grantSummary = isRecord(data.grant_summary) ? data.grant_summary : null;
  const expiresAt =
    typeof data.expires_at === "string" &&
    !Number.isNaN(Date.parse(data.expires_at))
      ? data.expires_at
      : new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();

  const resolvedApiBaseUrl =
    typeof data.api_base_url === "string" && data.api_base_url.trim()
      ? validateAccessBaseUrl(data.api_base_url.trim())
      : validateAccessBaseUrl(normalizeBaseUrl(params.apiBaseUrl));

  const label =
    grantSummary &&
    typeof grantSummary.label === "string" &&
    grantSummary.label.trim()
      ? grantSummary.label.trim()
      : typeof data.label === "string" && data.label.trim()
        ? data.label.trim()
        : typeof data.name === "string" && data.name.trim()
          ? data.name.trim()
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

  return {
    api_key: data.api_key,
    api_base_url: resolvedApiBaseUrl,
    pass_id:
      typeof data.pass_id === "string"
        ? data.pass_id
        : typeof data.invitation_id === "string"
          ? data.invitation_id
          : null,
    key_id: typeof data.key_id === "string" ? data.key_id : null,
    label,
    mode,
    purpose,
    profile_hint:
      typeof data.profile_hint === "string" && data.profile_hint.trim()
        ? data.profile_hint.trim()
        : null,
    mcp_url:
      typeof data.mcp_url === "string" && data.mcp_url.trim()
        ? data.mcp_url.trim()
        : null,
    manage_url:
      typeof data.manage_url === "string" && data.manage_url.trim()
        ? data.manage_url.trim()
        : null,
    expires_at: expiresAt,
    slice_summary: deriveSliceSummary(data, grantSummary),
    grant_summary: grantSummary,
    preview: data.preview ?? null,
    guide: data.guide ?? null,
  };
}

export async function revokeAccessPassRemote(params: {
  apiKey: string;
  apiBaseUrl: string;
  fetch?: typeof fetch;
}): Promise<{ revoked: boolean; alreadyRevoked: boolean }> {
  const fetchImpl = params.fetch ?? fetch;
  const endpoint = `${validateAccessBaseUrl(normalizeBaseUrl(params.apiBaseUrl))}/keys/me/revoke`;
  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${params.apiKey}`,
        accept: "application/json",
      },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new AgentPassAuthError(
      `Could not reach Primitive to revoke the Access Pass: ${detail}`,
    );
  }

  if (response.ok) {
    return { revoked: true, alreadyRevoked: false };
  }
  if (response.status === 401) {
    return { revoked: true, alreadyRevoked: true };
  }
  const payload = await response.json().catch(() => null);
  const hint =
    response.status === 403 || response.status === 404
      ? " Local credentials were kept so you can retry; revoke the pass in the Primitive dashboard or pass --local-only to remove only the local file."
      : "";
  throw new AgentPassAuthError(
    `Could not revoke Access Pass: ${extractErrorMessage(payload, response.status)}.${hint}`,
  );
}
