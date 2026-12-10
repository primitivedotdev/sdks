import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AccessPassAuthError,
  claimAccessPass,
  createClientFromSession,
  parseAccessPassTokenOrUrl,
  resolveAccessPassAuth,
} from "../../src/access-pass.js";

const SESSION_UUID = "22222222-2222-4222-8222-222222222222";
const TOKEN = "pit_v1_ZyXwVuTsRqPoNmLkJiHgFeDcBa987654";

describe("Node SDK Access Pass helpers", () => {
  let configDir: string;

  beforeEach(() => {
    configDir = mkdtempSync(join(tmpdir(), "primitive-sdk-pass-"));
  });

  afterEach(() => {
    rmSync(configDir, { recursive: true, force: true });
  });

  it("claims idempotently via local 0600 cache and auto-resolves in the session", async () => {
    let claimCalls = 0;
    const mockFetch: typeof fetch = async () => {
      claimCalls += 1;
      return new Response(
        JSON.stringify({
          data: {
            api_key: "pm_live_sdk_pass_123",
            key_id: "key_sdk_1",
            key_prefix: "pm_live_sdk",
            org_id: "org_sdk_1",
            api_base_url: "https://api.primitive.dev/v1",
            mcp_url: "https://www.primitive.dev/mcp",
            manage_url: "https://on.primitive.dev/passes/pass_sdk_1",
            profile_hint: "contracts-review",
            purpose: "Review Q4 contracts",
            expires_at: new Date(Date.now() + 3600_000).toISOString(),
            grant_summary: {
              mode: "read_only",
              label: "Contracts review",
              purpose: "Review Q4 contracts",
              permissions: ["mail:read"],
              mail_scope: {
                kind: "snapshot",
                addresses: [],
                domains: [],
                rules: ["snap_1"],
                snapshot_id: "snap_1",
                snapshot_label: "Contracts & legal",
                snapshot_email_count: 4,
              },
              can: ["Read mail"],
              cannot: ["Send mail"],
              rate_limit_per_minute: 60,
            },
            guide: "Guide text",
            preview: { total_matched: 4, recent_emails: [] },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const env = { CLAUDE_CODE_SESSION_ID: SESSION_UUID };
    const url = `https://api.primitive.dev/v1/access/${TOKEN}`;

    const first = await claimAccessPass(url, {
      configDir,
      env,
      fetch: mockFetch,
    });
    expect(first.reused).toBe(false);
    expect(first.pass.label).toBe("Contracts review");
    expect(first.pass.slice_summary).toBe("Contracts & legal (4 emails)");
    expect(first.pass.purpose).toBe("Review Q4 contracts");
    expect(first.pass.manage_url).toBe(
      "https://on.primitive.dev/passes/pass_sdk_1",
    );
    expect(claimCalls).toBe(1);

    // Re-running with the same URL reuses the 0600 local cache idempotently,
    // even past initial local expires_at (server may have extended the pass).
    const second = await claimAccessPass(url, {
      configDir,
      env,
      fetch: mockFetch,
      now: () => Date.now() + 7200_000,
    });
    expect(second.reused).toBe(true);
    expect(second.pass.manage_url).toBe(
      "https://on.primitive.dev/passes/pass_sdk_1",
    );
    expect(claimCalls).toBe(1);

    const sessionPath = join(
      configDir,
      "agent-passes",
      "sessions",
      `claude-${SESSION_UUID}.json`,
    );
    expect(statSync(sessionPath).mode & 0o777).toBe(0o600);

    // Zero-arg session auto-resolution picks up the bound pass even when ambient PRIMITIVE_API_KEY is set.
    const resolved = resolveAccessPassAuth({
      configDir,
      env: { ...env, PRIMITIVE_API_KEY: "prim_ambient_ignored" },
    });
    expect(resolved.source).toBe("agent-pass");
    expect(resolved.apiKey).toBe("pm_live_sdk_pass_123");

    const client = createClientFromSession({ configDir, env });
    expect(client).toBeDefined();

    // A pass past its initial local expires_at still binds to the pass (so server-side
    // extensions work with zero reconnect) and never falls back to ambient PRIMITIVE_API_KEY.
    const resolvedPastLocal = resolveAccessPassAuth({
      configDir,
      env: { ...env, PRIMITIVE_API_KEY: "prim_ambient_ignored" },
      now: () => Date.now() + 7200_000,
    });
    expect(resolvedPastLocal.source).toBe("agent-pass");
    expect(resolvedPastLocal.apiKey).toBe("pm_live_sdk_pass_123");
  });

  it("rejects insecure non-localhost URLs and preserves /api/v1 base paths", () => {
    expect(() =>
      parseAccessPassTokenOrUrl(`http://example.com/v1/access/${TOKEN}`),
    ).toThrow(AccessPassAuthError);
    expect(
      parseAccessPassTokenOrUrl(
        `\`https://www.primitive.dev/api/v1/access/${TOKEN}\``,
      ),
    ).toEqual({
      token: TOKEN,
      apiBaseUrl: "https://www.primitive.dev/api/v1",
    });
  });
});
