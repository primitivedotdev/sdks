import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AGENT_PASS_PROFILE_ENV,
  AgentPassAuthError,
  agentPassTokenSha256,
  claimAccessPassRemote,
  deleteAgentPass,
  loadActiveAgentPass,
  loadCachedAgentPassByToken,
  parseAccessPassInput,
  resolveAgentPassSlot,
  revokeAccessPassRemote,
  type StoredAgentPass,
  saveAgentPass,
  syncAgentPassMetadataFromGrant,
} from "../../src/oclif/agent-pass.js";
import { agentPassErrorHint } from "../../src/oclif/api-command.js";
import { resolveCliAuth, saveCliCredentials } from "../../src/oclif/auth.js";
import {
  CliAuthLockedError,
  parseUnlockDurationSeconds,
  readCliLockState,
  removeCliLockState,
  writeCliLockState,
} from "../../src/oclif/cli-lock.js";
import { parseApiHeaderFlag } from "../../src/oclif/commands/api.js";
import {
  focusProfile,
  resolveFocus,
  saveFocus,
} from "../../src/oclif/focus.js";

const SESSION_UUID = "11111111-1111-4111-8111-111111111111";
const SAMPLE_TOKEN = "pit_v1_AbCdEfGhIjKlMnOpQrStUvWxYz012345";

function makeStoredPass(
  overrides: Partial<StoredAgentPass> = {},
): StoredAgentPass {
  return {
    version: 1,
    auth_method: "agent_pass",
    api_key: "pm_live_secret_pass_key_12345",
    api_base_url: "https://api.primitive.dev/v1",
    pass_id: "pass_123",
    key_id: "key_123",
    label: "Invoices Q1",
    mode: "read_only",
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    slice_summary: "Invoices & receipts (12 emails)",
    claimed_at: new Date().toISOString(),
    revoked_at: null,
    token_sha256: agentPassTokenSha256(SAMPLE_TOKEN),
    binding: { kind: "session", runtime: "claude", session: SESSION_UUID },
    ...overrides,
  };
}

describe("agent pass helpers and fail-closed auth resolution", () => {
  let configDir: string;

  beforeEach(() => {
    configDir = mkdtempSync(join(tmpdir(), "primitive-pass-test-"));
  });

  afterEach(() => {
    rmSync(configDir, { recursive: true, force: true });
  });

  it("parses presigned URLs, bare tokens, and clipboard snippets", () => {
    const fromUrl = parseAccessPassInput(
      `https://api.primitive.dev/v1/access/${SAMPLE_TOKEN}`,
    );
    expect(fromUrl).toEqual({
      token: SAMPLE_TOKEN,
      apiBaseUrl: "https://api.primitive.dev/v1",
    });

    const fromSnippet = parseAccessPassInput(
      `Connect using: \`https://www.primitive.dev/api/v1/access/${SAMPLE_TOKEN}\`\n`,
    );
    expect(fromSnippet.token).toBe(SAMPLE_TOKEN);
    expect(fromSnippet.apiBaseUrl).toBe("https://www.primitive.dev/api/v1");

    const fromBare = parseAccessPassInput(SAMPLE_TOKEN);
    expect(fromBare.token).toBe(SAMPLE_TOKEN);

    expect(() =>
      parseAccessPassInput(`http://example.com/v1/access/${SAMPLE_TOKEN}`),
    ).toThrow(AgentPassAuthError);
    expect(() =>
      parseAccessPassInput(
        `https://user:pass@api.primitive.dev/v1/access/${SAMPLE_TOKEN}`,
      ),
    ).toThrow(AgentPassAuthError);
  });

  it("prefers a session-bound Access Pass over saved OAuth login and fails closed on expiry", () => {
    saveCliCredentials(configDir, {
      auth_method: "oauth",
      access_token: "oauth_access_token",
      refresh_token: "oauth_refresh_token",
      token_type: "Bearer",
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
      oauth_grant_id: "grant_1",
      oauth_client_id: "client_1",
      org_id: "org_1",
      org_name: "Acme",
      api_base_url: "https://api.primitive.dev/v1",
      created_at: new Date().toISOString(),
    });

    const env = { CLAUDE_CODE_SESSION_ID: SESSION_UUID };
    const slot = resolveAgentPassSlot({ configDir, env });
    expect(slot.binding).toEqual({
      kind: "session",
      runtime: "claude",
      session: SESSION_UUID,
    });

    const active = makeStoredPass();
    saveAgentPass({ configDir, pass: active, slotPath: slot.path });
    expect(statSync(slot.path).mode & 0o777).toBe(0o600);

    const resolved = resolveCliAuth({ configDir, env });
    expect(resolved.source).toBe("agent-pass");
    expect(resolved.apiKey).toBe(active.api_key);
    expect(resolved.agentPass?.label).toBe("Invoices Q1");
    expect("api_key" in (resolved.agentPass ?? {})).toBe(false);

    // Active session pass MUST NOT silently escalate to ambient PRIMITIVE_API_KEY.
    expect(() =>
      resolveCliAuth({ configDir, env, apiKey: "prim_ambient_other_key" }),
    ).toThrow(AgentPassAuthError);

    // A pass whose local expires_at is in the past still resolves to the bound
    // pass (without falling back to OAuth or ambient keys) so passes extended in
    // place on the server keep working without reconnecting.
    const locallyPastExpiry = makeStoredPass({
      expires_at: new Date(Date.now() - 1000).toISOString(),
    });
    saveAgentPass({ configDir, pass: locallyPastExpiry, slotPath: slot.path });
    const resolvedPastLocalExpiry = resolveCliAuth({ configDir, env });
    expect(resolvedPastLocalExpiry.source).toBe("agent-pass");
    expect(resolvedPastLocalExpiry.apiKey).toBe(locallyPastExpiry.api_key);
    expect(() =>
      resolveCliAuth({ configDir, env, apiKey: "prim_ambient_other_key" }),
    ).toThrow(AgentPassAuthError);

    // Once locally marked revoked, resolution MUST fail closed rather than falling back to OAuth or ambient key.
    const revoked = makeStoredPass({
      revoked_at: new Date().toISOString(),
    });
    saveAgentPass({ configDir, pass: revoked, slotPath: slot.path });
    expect(() => resolveCliAuth({ configDir, env })).toThrow(
      AgentPassAuthError,
    );
    expect(() =>
      resolveCliAuth({ configDir, env, apiKey: "prim_ambient_other_key" }),
    ).toThrow(AgentPassAuthError);

    // After local delete, OAuth works again for non-bound sessions.
    deleteAgentPass({
      configDir,
      slotPath: slot.path,
      tokenSha256: active.token_sha256,
    });
    const afterClear = resolveCliAuth({ configDir, env });
    expect(afterClear.source).toBe("stored");
  });

  it("caches claimed passes by token sha256 and enforces profile fail-closed semantics", () => {
    const env = { [AGENT_PASS_PROFILE_ENV]: "invoices" };
    expect(() => resolveCliAuth({ configDir, env })).toThrow(
      AgentPassAuthError,
    );

    const slot = resolveAgentPassSlot({ configDir, env });
    const pass = makeStoredPass({
      binding: { kind: "profile", profile: "invoices" },
    });
    saveAgentPass({ configDir, pass, slotPath: slot.path });

    const cached = loadCachedAgentPassByToken({
      configDir,
      token: SAMPLE_TOKEN,
    });
    expect(cached?.api_key).toBe(pass.api_key);

    // Re-claiming a pass past its initial local expires_at still reuses the cached key
    // (server may have extended the pass in place), while revoked passes are never reused.
    const pastLocalPass = makeStoredPass({
      binding: { kind: "profile", profile: "invoices" },
      expires_at: new Date(Date.now() - 60_000).toISOString(),
    });
    saveAgentPass({ configDir, pass: pastLocalPass, slotPath: slot.path });
    const cachedPastLocal = loadCachedAgentPassByToken({
      configDir,
      token: SAMPLE_TOKEN,
    });
    expect(cachedPastLocal?.api_key).toBe(pastLocalPass.api_key);

    const revokedPass = makeStoredPass({
      binding: { kind: "profile", profile: "invoices" },
      revoked_at: new Date().toISOString(),
    });
    saveAgentPass({ configDir, pass: revokedPass, slotPath: slot.path });
    expect(
      loadCachedAgentPassByToken({ configDir, token: SAMPLE_TOKEN }),
    ).toBeNull();

    // Restore active pass for loadActiveAgentPass assertion.
    saveAgentPass({ configDir, pass, slotPath: slot.path });
    const loaded = loadActiveAgentPass({ configDir, env });
    expect(loaded?.pass.label).toBe("Invoices Q1");
  });

  it("syncs live grant metadata into local pass files, formats 401/403 pass hints, bypasses global focus, and parses -H headers", async () => {
    const env = { CLAUDE_CODE_SESSION_ID: SESSION_UUID };
    const slot = resolveAgentPassSlot({ configDir, env });
    const initial = makeStoredPass({
      expires_at: new Date(Date.now() - 10_000).toISOString(),
    });
    saveAgentPass({ configDir, pass: initial, slotPath: slot.path });

    const initialAuth = resolveCliAuth({ configDir, env });
    if (!initialAuth.agentPass) {
      throw new Error("expected active agentPass");
    }

    const extendedAt = new Date(Date.now() + 4 * 3600_000).toISOString();
    const synced = syncAgentPassMetadataFromGrant({
      configDir,
      pass: initialAuth.agentPass,
      env,
      grantData: {
        data: {
          grant: {
            permissions: ["mail:read", "mail.draft:reply"],
            expires_at: extendedAt,
          },
          access_pass: {
            id: "pass_123",
            name: "Invoices Q1 (expanded)",
            mode: "read_and_draft",
            manage_url: "https://on.primitive.dev/passes/pass_123",
          },
        },
      },
    });
    expect(synced.permissions).toEqual(["mail:read", "mail.draft:reply"]);
    expect(synced.pass.expires_at).toBe(extendedAt);
    expect(synced.pass.manage_url).toBe(
      "https://on.primitive.dev/passes/pass_123",
    );

    const reloaded = loadActiveAgentPass({ configDir, env });
    expect(reloaded?.pass.expires_at).toBe(extendedAt);
    expect(reloaded?.pass.mode).toBe("read_and_draft");
    expect(reloaded?.pass.label).toBe("Invoices Q1 (expanded)");
    expect(reloaded?.pass.manage_url).toBe(
      "https://on.primitive.dev/passes/pass_123",
    );

    const auth = resolveCliAuth({ configDir, env });
    if (!auth.agentPass) {
      throw new Error("expected synced agentPass");
    }
    const hint401 = agentPassErrorHint(auth.agentPass, "unauthorized");
    expect(hint401).toContain(
      "https://on.primitive.dev/passes/pass_123?action=extend&add=4h",
    );
    expect(hint401).toContain("primitive disconnect --local-only");
    expect(hint401).not.toContain("primitive signin");

    const hint403 = agentPassErrorHint(auth.agentPass, "grant_forbidden");
    expect(hint403).toContain(
      "https://on.primitive.dev/passes/pass_123?action=expand",
    );

    // Global focus must be bypassed when an Access Pass is active (without querying domains).
    const memberProfile = focusProfile(configDir, {});
    saveFocus(memberProfile, "org_1", () => ({
      choice: { domains: [{ id: "dom_1", name: "example.com" }] },
      chosen_at: new Date().toISOString(),
    }));
    let domainsCalled = false;
    const activeFocus = await resolveFocus({
      surface: "inbound",
      configDir,
      auth,
      client: {} as never,
      flags: {},
      readDomains: async () => {
        domainsCalled = true;
        return {
          orgId: "org_1",
          domains: [
            { id: "dom_1", name: "example.com" },
            { id: "dom_2", name: "other.com" },
          ],
        };
      },
    });
    expect(domainsCalled).toBe(false);
    expect(activeFocus.params).toEqual({});
    expect(activeFocus.meta).toBeNull();

    // `primitive api -H` supports both curl-style `Header: value` and `Name=value`.
    expect(parseApiHeaderFlag("X-Primitive-Reason: urgent triage")).toEqual([
      "X-Primitive-Reason",
      "urgent triage",
    ]);
    expect(parseApiHeaderFlag("X-Primitive-Run-Id=run_123")).toEqual([
      "X-Primitive-Run-Id",
      "run_123",
    ]);
  });

  it("lets active Access Passes dominate ambient PRIMITIVE_API_KEY, isolates universal agent runtimes, and enforces primitive lock", () => {
    saveCliCredentials(configDir, {
      auth_method: "oauth",
      access_token: "oauth_admin_token",
      refresh_token: "oauth_refresh_token",
      token_type: "Bearer",
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
      oauth_grant_id: "grant_admin",
      oauth_client_id: "client_1",
      org_id: "org_1",
      org_name: "Acme",
      api_base_url: "https://api.primitive.dev/v1",
      created_at: new Date().toISOString(),
    });

    // Universal runtime detection (e.g. Antigravity / Cursor / PRIMITIVE_SESSION_ID)
    const agyEnv = {
      ANTIGRAVITY_CONVERSATION_ID: "conv-abc-1234",
      PRIMITIVE_API_KEY: "prim_ambient_admin_key",
    };
    const agySlot = resolveAgentPassSlot({ configDir, env: agyEnv });
    expect(agySlot.binding).toEqual({
      kind: "session",
      runtime: "antigravity",
      session: "conv-abc-1234",
    });

    const pass = makeStoredPass({ binding: agySlot.binding });
    saveAgentPass({ configDir, pass, slotPath: agySlot.path });

    // Ambient PRIMITIVE_API_KEY silently yields to the active Access Pass (matching SDKs).
    const resolvedWithAmbient = resolveCliAuth({
      configDir,
      env: agyEnv,
      apiKey: agyEnv.PRIMITIVE_API_KEY,
    });
    expect(resolvedWithAmbient.source).toBe("agent-pass");
    expect(resolvedWithAmbient.apiKey).toBe(pass.api_key);

    // Explicit distinct --api-key override still fails closed against the active pass.
    expect(() =>
      resolveCliAuth({
        configDir,
        env: agyEnv,
        apiKey: "prim_explicit_flag_key",
      }),
    ).toThrow(AgentPassAuthError);

    // `primitive lock` blocks global OAuth and PRIMITIVE_API_KEY in non-pass sessions,
    // while keeping active Access Passes working seamlessly.
    writeCliLockState(configDir, {
      version: 1,
      locked: true,
      locked_at: new Date().toISOString(),
      reason: "Protect admin login",
    });
    expect(readCliLockState(configDir).status).toBe("locked");

    // Bound Access Pass STILL works while locked.
    const lockedPassAuth = resolveCliAuth({ configDir, env: agyEnv });
    expect(lockedPassAuth.source).toBe("agent-pass");
    expect(lockedPassAuth.apiKey).toBe(pass.api_key);

    // Unbound session cannot touch global OAuth or ambient PRIMITIVE_API_KEY while locked.
    expect(() => resolveCliAuth({ configDir, env: {} })).toThrow(
      CliAuthLockedError,
    );
    expect(() =>
      resolveCliAuth({
        configDir,
        env: { PRIMITIVE_API_KEY: "prim_ambient_admin_key" },
        apiKey: "prim_ambient_admin_key",
      }),
    ).toThrow(CliAuthLockedError);

    // Temporary unlock (`--for 15m`) allows global login until expiry, then auto-relocks.
    expect(parseUnlockDurationSeconds("15m")).toBe(900);
    const nowMs = Date.now();
    writeCliLockState(configDir, {
      version: 1,
      locked: true,
      locked_at: new Date(nowMs).toISOString(),
      unlocked_until: new Date(nowMs + 900_000).toISOString(),
    });
    expect(readCliLockState(configDir, () => nowMs + 1000).status).toBe(
      "temporarily_unlocked",
    );
    expect(readCliLockState(configDir, () => nowMs + 901_000).status).toBe(
      "locked",
    );
    const unlockedAuth = resolveCliAuth({ configDir, env: {} });
    expect(unlockedAuth.source).toBe("stored");

    // Permanent unlock removes the lock file.
    expect(removeCliLockState(configDir)).toBe(true);
    expect(readCliLockState(configDir).status).toBe("unlocked");
  });

  it("claims and revokes Access Passes via HTTP endpoints", async () => {
    const calls: Array<{ url: string; method: string; auth: string | null }> =
      [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method: init?.method ?? "GET",
        auth: headers.get("authorization"),
      });
      if (url.endsWith("/access/claim")) {
        return new Response(
          JSON.stringify({
            data: {
              api_key: "pm_live_claimed_key_999",
              key_id: "key_999",
              key_prefix: "pm_live_clai",
              org_id: "org_999",
              api_base_url: "https://api.primitive.dev/v1",
              mcp_url: "https://www.primitive.dev/mcp",
              profile_hint: "inbox-triage",
              purpose: "Draft replies for urgent emails",
              expires_at: new Date(Date.now() + 7200_000).toISOString(),
              grant_summary: {
                mode: "read_and_draft",
                label: "Inbox triage",
                purpose: "Draft replies for urgent emails",
                permissions: ["mail:read", "mail.draft:reply"],
                mail_scope: {
                  kind: "snapshot",
                  addresses: [],
                  domains: [],
                  rules: ["snap_1"],
                  snapshot_id: "snap_1",
                  snapshot_label: "Needs reply",
                  snapshot_email_count: 5,
                },
                can: ["Read mail"],
                cannot: ["Send mail"],
                rate_limit_per_minute: 60,
              },
              guide: "Use GET /v1/emails and POST /v1/emails/:id/drafts",
              preview: { total_matched: 5, recent_emails: [] },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ data: { revoked: true } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const claimed = await claimAccessPassRemote({
      token: SAMPLE_TOKEN,
      apiBaseUrl: "https://api.primitive.dev/v1",
      fetch: mockFetch,
    });
    expect(claimed.api_key).toBe("pm_live_claimed_key_999");
    expect(claimed.label).toBe("Inbox triage");
    expect(claimed.mode).toBe("read_and_draft");
    expect(claimed.slice_summary).toBe("Needs reply (5 emails)");
    expect(claimed.purpose).toBe("Draft replies for urgent emails");
    expect(claimed.profile_hint).toBe("inbox-triage");
    expect(claimed.mcp_url).toBe("https://www.primitive.dev/mcp");

    const revoked = await revokeAccessPassRemote({
      apiKey: claimed.api_key,
      apiBaseUrl: claimed.api_base_url,
      fetch: mockFetch,
    });
    expect(revoked).toEqual({ revoked: true, alreadyRevoked: false });
    expect(calls[1]?.auth).toBe("Bearer pm_live_claimed_key_999");

    // 403 and 404 must fail closed instead of pretending revocation succeeded.
    for (const status of [403, 404]) {
      await expect(
        revokeAccessPassRemote({
          apiKey: claimed.api_key,
          apiBaseUrl: claimed.api_base_url,
          fetch: async () =>
            new Response(
              JSON.stringify({
                error: { message: "Forbidden", code: "forbidden" },
              }),
              { status },
            ),
        }),
      ).rejects.toThrow(AgentPassAuthError);
    }
  });
});
