import { randomUUID } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { AgentSignupVerifyResult } from "@primitivedotdev/api-core";
import { DEFAULT_API_BASE_URL } from "@primitivedotdev/api-core";
import {
  AGENT_PASS_PROFILE_ENV,
  AgentPassAuthError,
  type AgentPassMetadata,
  agentPassMetadata,
  loadActiveAgentPass,
  validateAccessBaseUrl,
} from "./agent-pass.js";
import { deleteChatState } from "./chat-state.js";
import {
  CliAuthLockedError,
  formatLockedAuthErrorMessage,
  readCliLockState,
} from "./cli-lock.js";
import {
  AGENT_PROFILE_ENV,
  AgentConnectionSetupError,
  type ConnectedAgentIdentity,
  connectedAgentIdentity,
  loadConnectedAgentProfile,
  MEMBER_LOGIN_OPT_OUT,
  requireDefaultLoginProfile,
} from "./connected-agent-profile.js";

const CREDENTIALS_FILE = "credentials.json";
const CREDENTIALS_LOCK_DIR = "credentials.lock";
const CREDENTIALS_LOCK_OWNER_FILE = "owner.json";
const CREDENTIALS_LOCK_STALE_MS = 30 * 60 * 1000;
const MALFORMED_CREDENTIALS_HINT =
  "Run `primitive logout` and then `primitive signin`.";
const CREDENTIALS_LOCK_CLEANUP_SIGNALS = [
  "SIGINT",
  "SIGTERM",
  "SIGHUP",
] as const;

/** A short-lived access token in one organization, from a CLI user login. */
export type StoredCliOrgToken = {
  access_token: string;
  expires_at: string;
  oauth_grant_id: string;
  org_id: string;
  org_name: string | null;
  role: string | null;
};

/**
 * The person's own login, present when `auth_method` is `user_grant`. Its
 * identity token only lists organizations and is exchanged for per-org tokens;
 * `refresh_token` on the outer object renews it.
 */
export type StoredCliUserGrant = {
  user_grant_id: string;
  user_id: string;
  /** Identity access token (`prim_uat_`). */
  access_token: string;
  expires_at: string;
  /** The person's role in the current organization, from its exchange. */
  org_role: string | null;
  /** The grant asked for at login (`--permission`), sent on each exchange. */
  requested_grant: string | null;
  /** Tokens for organizations other than the current one, by org id. */
  org_tokens: Record<string, StoredCliOrgToken>;
};

// Disk shape for saved CLI credentials.
//
// `oauth` is the org-bound login every released CLI writes; its fields are
// unchanged. `user_grant` is a login as the person: the standard fields then
// hold the current organization's short-lived token (empty when no
// organization is selected yet), `refresh_token` renews the person's
// identity token, and `user_grant` holds the rest.
export type StoredCliCredentials = {
  auth_method: "oauth" | "user_grant";
  access_token: string;
  refresh_token: string;
  token_type: "Bearer";
  expires_at: string;
  oauth_grant_id: string;
  oauth_client_id: string;
  org_id: string;
  org_name: string | null;
  api_base_url: string;
  created_at: string;
  user_grant?: StoredCliUserGrant;
};

export type ResolvedCliAuth = {
  apiKey: string | undefined;
  apiBaseUrl: string;
  source:
    | "flag-or-env"
    | "stored"
    | "connected-profile"
    | "agent-pass"
    | "none";
  credentials: StoredCliCredentials | null;
  connectedAgent?: ConnectedAgentIdentity;
  agentPass?: AgentPassMetadata;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireString(
  value: Record<string, unknown>,
  key: keyof StoredCliCredentials,
): string {
  const raw = value[key];
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new Error(
      `Stored Primitive CLI credentials are malformed: ${key} must be a non-empty string. ${MALFORMED_CREDENTIALS_HINT}`,
    );
  }
  return raw;
}

function readStoredApiBaseUrl(raw: Record<string, unknown>): string {
  const value = raw.api_base_url ?? raw.api_base_url_2 ?? raw.api_base_url_1;
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(
      `Stored Primitive CLI credentials are malformed: api_base_url must be a non-empty string. ${MALFORMED_CREDENTIALS_HINT}`,
    );
  }
  return normalizeApiBaseUrl(value);
}

/**
 * Sentinel returned by parseCredentials when the on-disk credentials were
 * written by an API-key-based CLI. The caller treats this as "not logged in"
 * after clearing the local file. The backing API key is intentionally not
 * revoked; API keys still work when passed explicitly via --api-key/env.
 */
class LegacyApiKeyCredentialFormatError extends Error {
  constructor() {
    super("legacy_api_key_credential_format");
    this.name = "LegacyApiKeyCredentialFormatError";
  }
}

function parseCredentials(raw: unknown): StoredCliCredentials {
  if (!isRecord(raw)) {
    throw new Error(
      `Stored Primitive CLI credentials are malformed: expected a JSON object. ${MALFORMED_CREDENTIALS_HINT}`,
    );
  }

  if (raw.auth_method === "user_grant") {
    return parseUserGrantCredentials(raw);
  }

  if (raw.auth_method !== "oauth") {
    if (
      typeof raw.api_key === "string" ||
      typeof raw.key_id === "string" ||
      typeof (raw as { base_url?: unknown }).base_url === "string"
    ) {
      throw new LegacyApiKeyCredentialFormatError();
    }
    throw new Error(
      `Stored Primitive CLI credentials are malformed: auth_method must be oauth. ${MALFORMED_CREDENTIALS_HINT}`,
    );
  }

  const orgName = raw.org_name;
  if (orgName !== null && typeof orgName !== "string") {
    throw new Error(
      `Stored Primitive CLI credentials are malformed: org_name must be a string or null. ${MALFORMED_CREDENTIALS_HINT}`,
    );
  }

  const tokenType = requireString(raw, "token_type");
  if (tokenType !== "Bearer") {
    throw new Error(
      `Stored Primitive CLI credentials are malformed: token_type must be Bearer. ${MALFORMED_CREDENTIALS_HINT}`,
    );
  }

  return {
    auth_method: "oauth",
    access_token: requireString(raw, "access_token"),
    refresh_token: requireString(raw, "refresh_token"),
    token_type: "Bearer",
    expires_at: requireString(raw, "expires_at"),
    oauth_grant_id: requireString(raw, "oauth_grant_id"),
    oauth_client_id: requireString(raw, "oauth_client_id"),
    org_id: requireString(raw, "org_id"),
    org_name: orgName,
    api_base_url: readStoredApiBaseUrl(raw),
    created_at: requireString(raw, "created_at"),
  };
}

function malformed(detail: string): Error {
  return new Error(
    `Stored Primitive CLI credentials are malformed: ${detail}. ${MALFORMED_CREDENTIALS_HINT}`,
  );
}

function requireText(
  value: Record<string, unknown>,
  key: string,
  options: { allowEmpty?: boolean } = {},
): string {
  const raw = value[key];
  if (
    typeof raw !== "string" ||
    (!options.allowEmpty && raw.trim().length === 0)
  ) {
    throw malformed(`${key} must be a non-empty string`);
  }
  return raw;
}

function nullableText(value: Record<string, unknown>, key: string) {
  const raw = value[key];
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string")
    throw malformed(`${key} must be a string or null`);
  return raw;
}

function parseOrgToken(raw: unknown): StoredCliOrgToken {
  if (!isRecord(raw))
    throw malformed("user_grant.org_tokens entries must be objects");
  return {
    access_token: requireText(raw, "access_token"),
    expires_at: requireText(raw, "expires_at"),
    oauth_grant_id: requireText(raw, "oauth_grant_id"),
    org_id: requireText(raw, "org_id"),
    org_name: nullableText(raw, "org_name"),
    role: nullableText(raw, "role"),
  };
}

function parseUserGrantCredentials(
  raw: Record<string, unknown>,
): StoredCliCredentials {
  const grantRaw = raw.user_grant;
  if (!isRecord(grantRaw)) throw malformed("user_grant must be an object");
  if (raw.token_type !== "Bearer") throw malformed("token_type must be Bearer");
  const tokensRaw = grantRaw.org_tokens ?? {};
  if (!isRecord(tokensRaw))
    throw malformed("user_grant.org_tokens must be an object");
  const orgTokens: Record<string, StoredCliOrgToken> = {};
  for (const [orgId, token] of Object.entries(tokensRaw)) {
    orgTokens[orgId] = parseOrgToken(token);
  }
  // The current-organization fields are empty until an organization is
  // selected (a login whose browser organization refused the CLI).
  const orgId = requireText(raw, "org_id", { allowEmpty: true });
  return {
    access_token: requireText(raw, "access_token", { allowEmpty: true }),
    api_base_url: readStoredApiBaseUrl(raw),
    auth_method: "user_grant",
    created_at: requireText(raw, "created_at"),
    expires_at: requireText(raw, "expires_at"),
    oauth_client_id: requireText(raw, "oauth_client_id"),
    oauth_grant_id: requireText(raw, "oauth_grant_id", { allowEmpty: true }),
    org_id: orgId,
    org_name: nullableText(raw, "org_name"),
    refresh_token: requireText(raw, "refresh_token"),
    token_type: "Bearer",
    user_grant: {
      access_token: requireText(grantRaw, "access_token"),
      expires_at: requireText(grantRaw, "expires_at"),
      org_role: nullableText(grantRaw, "org_role"),
      org_tokens: orgTokens,
      requested_grant: nullableText(grantRaw, "requested_grant"),
      user_grant_id: requireText(grantRaw, "user_grant_id"),
      user_id: requireText(grantRaw, "user_id"),
    },
  };
}

export function credentialsPath(configDir: string): string {
  return join(configDir, CREDENTIALS_FILE);
}

export function credentialsLockPath(configDir: string): string {
  return join(configDir, CREDENTIALS_LOCK_DIR);
}

function normalize(url: string | undefined, fallback: string): string {
  const trimmed = url?.trim();
  if (!trimmed) return fallback;
  return trimmed.replace(/\/+$/, "");
}

function canonicalizeKnownApiBaseUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }

  const pathname = parsed.pathname.replace(/\/+$/, "");
  if (pathname !== "/api/v1") return url;

  if (
    parsed.hostname === "primitive.dev" ||
    parsed.hostname === "www.primitive.dev"
  ) {
    parsed.hostname = "api.primitive.dev";
    parsed.pathname = "/v1";
    return parsed.toString().replace(/\/+$/, "");
  }

  if (parsed.hostname === "primitive-staging-1.com") {
    parsed.hostname = "api.primitive-staging-1.com";
    parsed.pathname = "/v1";
    return parsed.toString().replace(/\/+$/, "");
  }

  return url;
}

export function normalizeApiBaseUrl(url: string | undefined): string {
  return canonicalizeKnownApiBaseUrl(normalize(url, DEFAULT_API_BASE_URL));
}

export function cliAccessTokenExpiresAt(
  expiresInSeconds: number,
  now: () => number = Date.now,
): string {
  return new Date(now() + expiresInSeconds * 1000).toISOString();
}

export function loadCliCredentials(
  configDir: string,
): StoredCliCredentials | null {
  const path = credentialsPath(configDir);
  let contents: string;
  try {
    contents = readFileSync(path, "utf8");
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      (error as { code?: unknown }).code === "ENOENT"
    ) {
      return null;
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read Primitive CLI credentials: ${detail}`);
  }

  try {
    return parseCredentials(JSON.parse(contents));
  } catch (error) {
    if (error instanceof LegacyApiKeyCredentialFormatError) {
      try {
        rmSync(path, { force: true });
        deleteChatState(configDir);
      } catch {
        // Best-effort cleanup; if unlink fails, the next CLI invocation
        // will hit this path again and try once more.
      }
      process.stderr.write(
        "Removed local Primitive CLI API-key login state. API keys are still valid when passed explicitly, but saved CLI auth now uses OAuth. Run `primitive signin` to create an OAuth session. No API key was revoked.\n",
      );
      return null;
    }
    if (error instanceof SyntaxError) {
      throw new Error(
        "Stored Primitive CLI credentials are not valid JSON. Run `primitive logout` and then `primitive signin`.",
      );
    }
    throw error;
  }
}

export function saveCliCredentials(
  configDir: string,
  credentials: StoredCliCredentials,
): void {
  requireDefaultLoginProfile();
  mkdirSync(configDir, { mode: 0o700, recursive: true });
  const path = credentialsPath(configDir);
  const tempPath = join(
    configDir,
    `${CREDENTIALS_FILE}.${process.pid}.${randomUUID()}.tmp`,
  );
  try {
    writeFileSync(tempPath, `${JSON.stringify(credentials, null, 2)}\n`, {
      mode: 0o600,
    });
    chmodSync(tempPath, 0o600);
    renameSync(tempPath, path);
    chmodSync(path, 0o600);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

export function deleteCliCredentials(configDir: string): void {
  requireDefaultLoginProfile();
  rmSync(credentialsPath(configDir), { force: true });
  deleteChatState(configDir);
}

// Turn a server-issued AgentSignupVerifyResult into stored CLI
// credentials. Lives here (not in commands/signup.ts) because the
// auto-generated `agent verify-signup` post-success hook also
// needs it, and a cross-import between api-command.ts and signup.ts
// would form a cycle. Both callers reduce to the same on-disk format
// the rest of auth.ts already speaks.
export function saveSignupCredentials(params: {
  apiBaseUrl: string;
  configDir: string;
  signup: AgentSignupVerifyResult;
}): void {
  requireDefaultLoginProfile();
  deleteChatState(params.configDir);
  saveCliCredentials(params.configDir, {
    access_token: params.signup.access_token,
    api_base_url: params.apiBaseUrl,
    auth_method: "oauth",
    created_at: new Date().toISOString(),
    expires_at: cliAccessTokenExpiresAt(params.signup.expires_in),
    oauth_client_id: params.signup.oauth_client_id,
    oauth_grant_id: params.signup.oauth_grant_id,
    org_id: params.signup.org_id,
    org_name: params.signup.org_name,
    refresh_token: params.signup.refresh_token,
    token_type: params.signup.token_type,
  });
}

export function deleteCliCredentialsLock(configDir: string): void {
  rmSync(credentialsLockPath(configDir), { force: true, recursive: true });
}

function errorCode(error: unknown): unknown {
  return error && typeof error === "object"
    ? (error as { code?: unknown }).code
    : undefined;
}

function removeStaleCliCredentialsLock(
  lockPath: string,
  staleMs: number,
  now: () => number,
): boolean {
  try {
    const stats = statSync(lockPath);
    if (now() - stats.mtimeMs < staleMs) return false;
  } catch (error) {
    if (errorCode(error) === "ENOENT") return true;
    throw error;
  }

  rmSync(lockPath, { force: true, recursive: true });
  return true;
}

function readCliCredentialsLockOwner(lockPath: string): { pid: number } | null {
  let raw: string;
  try {
    raw = readFileSync(join(lockPath, CREDENTIALS_LOCK_OWNER_FILE), "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw error;
  }

  try {
    const parsed = JSON.parse(raw);
    const pid = parsed?.pid;
    return Number.isInteger(pid) && pid > 0 ? { pid } : null;
  } catch {
    return null;
  }
}

function processIsRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = errorCode(error);
    if (code === "ESRCH") return false;
    // EPERM means another live process exists but cannot be signaled.
    return true;
  }
}

function removeRecoverableCliCredentialsLock(params: {
  isRunning: (pid: number) => boolean;
  lockPath: string;
  now: () => number;
  staleMs: number;
}): boolean {
  const owner = readCliCredentialsLockOwner(params.lockPath);
  if (owner && params.isRunning(owner.pid)) {
    return false;
  }
  if (owner) {
    rmSync(params.lockPath, { force: true, recursive: true });
    return true;
  }
  return removeStaleCliCredentialsLock(
    params.lockPath,
    params.staleMs,
    params.now,
  );
}

function writeCliCredentialsLockOwner(lockPath: string): void {
  const ownerPath = join(lockPath, CREDENTIALS_LOCK_OWNER_FILE);
  writeFileSync(
    ownerPath,
    `${JSON.stringify({
      created_at: new Date().toISOString(),
      pid: process.pid,
    })}\n`,
    { mode: 0o600 },
  );
  chmodSync(ownerPath, 0o600);
}

function installCredentialsLockSignalCleanup(lockPath: string): () => void {
  let active = true;
  const listeners = CREDENTIALS_LOCK_CLEANUP_SIGNALS.map((signal) => {
    const listener = () => {
      if (!active) return;
      active = false;
      rmSync(lockPath, { force: true, recursive: true });
      process.exit(
        signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 129,
      );
    };
    process.once(signal, listener);
    return { listener, signal };
  });

  return () => {
    if (!active) return;
    active = false;
    for (const { listener, signal } of listeners) {
      process.removeListener(signal, listener);
    }
  };
}

function credentialsLockInProgressMessage(lockPath: string): string {
  return `Another Primitive CLI credential operation is already in progress. Wait for it to finish, then retry. If no Primitive auth command is still running, run \`primitive logout --force\` to clear local CLI auth state and remove ${lockPath}.`;
}

export function acquireCliCredentialsLock(
  configDir: string,
  options: {
    installSignalHandlers?: boolean;
    isProcessRunning?: (pid: number) => boolean;
    now?: () => number;
    staleMs?: number;
  } = {},
): () => void {
  requireDefaultLoginProfile();
  mkdirSync(configDir, { mode: 0o700, recursive: true });
  const lockPath = credentialsLockPath(configDir);
  const installSignalHandlers = options.installSignalHandlers ?? true;
  const isRunning = options.isProcessRunning ?? processIsRunning;
  const now = options.now ?? Date.now;
  const staleMs = options.staleMs ?? CREDENTIALS_LOCK_STALE_MS;
  let acquired = false;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      mkdirSync(lockPath, { mode: 0o700 });
      acquired = true;
      break;
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;
      if (
        removeRecoverableCliCredentialsLock({
          isRunning,
          lockPath,
          now,
          staleMs,
        })
      ) {
        continue;
      }
      throw new Error(credentialsLockInProgressMessage(lockPath));
    }
  }
  if (!acquired) {
    throw new Error(credentialsLockInProgressMessage(lockPath));
  }

  try {
    writeCliCredentialsLockOwner(lockPath);
  } catch (error) {
    rmSync(lockPath, { force: true, recursive: true });
    throw error;
  }

  const removeSignalCleanup = installSignalHandlers
    ? installCredentialsLockSignalCleanup(lockPath)
    : () => undefined;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    removeSignalCleanup();
    rmSync(lockPath, { force: true, recursive: true });
  };
}

/**
 * Detect the PRIMITIVE_KEY vs PRIMITIVE_API_KEY rename trap.
 *
 * AGX feedback: users on older docs (or coming from other tools) set
 * `PRIMITIVE_KEY` and then cannot figure out why the CLI reports no
 * API key. The CLI reads `PRIMITIVE_API_KEY` only. Returns a stderr
 * hint when `PRIMITIVE_KEY` is set but `PRIMITIVE_API_KEY` is not,
 * otherwise null. Exported as a helper so both `doctor` and the
 * general auth-resolution path surface the same guidance from the
 * first command the user runs, instead of forcing them to discover
 * the rename via `doctor` after the fact.
 */
export function detectPrimitiveKeyEnvMisname(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const primitiveKey = env.PRIMITIVE_KEY;
  const primitiveApiKey = env.PRIMITIVE_API_KEY;
  if ((primitiveKey?.length ?? 0) > 0 && (primitiveApiKey?.length ?? 0) === 0) {
    return "PRIMITIVE_KEY is set but the CLI reads PRIMITIVE_API_KEY. Rename your env var, or re-run with PRIMITIVE_API_KEY=$PRIMITIVE_KEY.";
  }
  return null;
}

/**
 * True when a usable OAuth login session is saved on disk. Used by `pay-email`
 * to decide whether it can safely ignore an env-only `PRIMITIVE_API_KEY` in
 * favor of the payer's logged-in account (which owns the inbound challenge
 * inbox). Returns false when nothing is stored or the stored credential is
 * unreadable/legacy, so the caller falls back to whatever key did resolve
 * rather than silently dropping the user's only auth.
 */
export function hasStoredCliLogin(configDir: string): boolean {
  try {
    return loadCliCredentials(configDir) !== null;
  } catch {
    // A malformed/unreadable credential is not a usable login. Swallow here so
    // the caller can keep its existing (env/flag) auth; the next auth-resolving
    // command surfaces the malformed-credentials error on its own.
    return false;
  }
}

export function resolveCliAuth(params: {
  configDir: string;
  apiKey?: string;
  apiBaseUrl?: string;
  env?: Record<string, string | undefined>;
}): ResolvedCliAuth {
  const apiKey = params.apiKey?.trim();
  const apiBaseUrl = normalizeApiBaseUrl(params.apiBaseUrl);
  const profileName =
    (params.env ?? process.env)[AGENT_PROFILE_ENV]?.trim() || undefined;
  if (profileName !== undefined) {
    const profile = loadConnectedAgentProfile(params.configDir, profileName);
    if (!profile)
      throw new AgentConnectionSetupError(
        `Agent profile ${profileName} selected by PRIMITIVE_AGENT_PROFILE is not saved on this machine, so no login is used; run \`primitive agent status --profile ${profileName}\` to see what happened to it, or ${MEMBER_LOGIN_OPT_OUT}.`,
      );
    if (
      (apiKey && apiKey !== profile.api_key) ||
      (params.apiBaseUrl !== undefined && apiBaseUrl !== profile.api_base_url)
    ) {
      throw new AgentConnectionSetupError(
        `An explicit API key or API origin conflicts with agent profile ${profileName} selected by PRIMITIVE_AGENT_PROFILE; drop the override to act as that agent, or rerun the same command with \`PRIMITIVE_AGENT_PROFILE=\` in front of it to use the override.`,
      );
    }
    return {
      apiKey: profile.api_key,
      apiBaseUrl: profile.api_base_url,
      credentials: null,
      connectedAgent: connectedAgentIdentity(profileName, profile),
      source: "connected-profile",
    };
  }

  const env = params.env ?? process.env;
  const ambientEnvApiKey = env.PRIMITIVE_API_KEY?.trim() || undefined;
  const ambientEnvBaseUrl = env.PRIMITIVE_API_BASE_URL?.trim() || undefined;
  // An explicit --api-key or --api-base-url flag distinct from ambient env
  // conflicts with a bound Access Pass, whereas ambient PRIMITIVE_API_KEY /
  // PRIMITIVE_API_BASE_URL silently yield to the active Access Pass (matching the SDKs).
  const hasExplicitKeyOverride = Boolean(apiKey && apiKey !== ambientEnvApiKey);
  const hasExplicitBaseOverride = Boolean(
    params.apiBaseUrl !== undefined &&
      params.apiBaseUrl.trim() !== ambientEnvBaseUrl,
  );
  const passProfile = env[AGENT_PASS_PROFILE_ENV]?.trim() || undefined;
  if (passProfile !== undefined) {
    const activePass = loadActiveAgentPass({
      configDir: params.configDir,
      profile: passProfile,
      env,
    });
    if (activePass) {
      const validatedOverrideBase = hasExplicitBaseOverride
        ? validateAccessBaseUrl(apiBaseUrl)
        : undefined;
      if (
        (hasExplicitKeyOverride && apiKey !== activePass.pass.api_key) ||
        (validatedOverrideBase !== undefined &&
          validatedOverrideBase !== activePass.pass.api_base_url)
      ) {
        throw new AgentPassAuthError(
          `An explicit API key or API origin conflicts with Access Pass profile ${passProfile} selected by ${AGENT_PASS_PROFILE_ENV}; drop the override or unset ${AGENT_PASS_PROFILE_ENV}.`,
        );
      }
      return {
        apiKey: activePass.pass.api_key,
        apiBaseUrl: activePass.pass.api_base_url,
        credentials: null,
        agentPass: agentPassMetadata(activePass.pass),
        source: "agent-pass",
      };
    }
  }

  // Bound Access Passes (session or default) take precedence over ambient
  // PRIMITIVE_API_KEY and saved OAuth login, failing closed on revocation or
  // explicit flag conflict.
  const activePass = loadActiveAgentPass({
    configDir: params.configDir,
    env,
  });
  if (activePass) {
    const validatedOverrideBase = hasExplicitBaseOverride
      ? validateAccessBaseUrl(apiBaseUrl)
      : undefined;
    if (
      (hasExplicitKeyOverride && apiKey !== activePass.pass.api_key) ||
      (validatedOverrideBase !== undefined &&
        validatedOverrideBase !== activePass.pass.api_base_url)
    ) {
      throw new AgentPassAuthError(
        `An explicit API key or API origin conflicts with the active Access Pass (${activePass.pass.label}) bound to this session; run \`primitive disconnect\` or omit --api-key to use the pass.`,
      );
    }
    return {
      apiKey: activePass.pass.api_key,
      apiBaseUrl: activePass.pass.api_base_url,
      credentials: null,
      agentPass: agentPassMetadata(activePass.pass),
      source: "agent-pass",
    };
  }

  // When global CLI auth is locked (`primitive lock`), block ambient
  // PRIMITIVE_API_KEY, ad-hoc --api-key overrides, and saved OAuth login
  // so agent sessions must use a scoped Access Pass or connected profile.
  const lockState = readCliLockState(params.configDir);
  if (lockState.status === "locked") {
    throw new CliAuthLockedError(formatLockedAuthErrorMessage(lockState));
  }

  if (apiKey) {
    return {
      apiKey,
      apiBaseUrl,
      credentials: null,
      source: "flag-or-env",
    };
  }

  const credentials = loadCliCredentials(params.configDir);
  if (credentials) {
    return {
      apiKey: credentials.access_token,
      apiBaseUrl: credentials.api_base_url,
      credentials,
      source: "stored",
    };
  }

  return {
    apiKey: undefined,
    apiBaseUrl,
    credentials: null,
    source: "none",
  };
}
