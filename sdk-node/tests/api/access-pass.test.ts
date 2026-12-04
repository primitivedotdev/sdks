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
            pass_id: "pass_sdk_1",
            key_id: "key_sdk_1",
            label: "Contracts review",
            mode: "read_only",
            expires_at: new Date(Date.now() + 3600_000).toISOString(),
            slice_summary: "Contracts & legal (4 emails)",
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
    expect(claimCalls).toBe(1);

    // Re-running with the same URL reuses the 0600 local cache idempotently.
    const second = await claimAccessPass(url, {
      configDir,
      env,
      fetch: mockFetch,
    });
    expect(second.reused).toBe(true);
    expect(claimCalls).toBe(1);

    const sessionPath = join(
      configDir,
      "agent-passes",
      "sessions",
      `claude-${SESSION_UUID}.json`,
    );
    expect(statSync(sessionPath).mode & 0o777).toBe(0o600);

    // Zero-arg session auto-resolution picks up the bound pass.
    const resolved = resolveAccessPassAuth({ configDir, env });
    expect(resolved.source).toBe("agent-pass");
    expect(resolved.apiKey).toBe("pm_live_sdk_pass_123");

    const client = createClientFromSession({ configDir, env });
    expect(client).toBeDefined();

    // Expired pass fails closed.
    expect(() =>
      resolveAccessPassAuth({
        configDir,
        env,
        now: () => Date.now() + 7200_000,
      }),
    ).toThrow(AccessPassAuthError);
  });

  it("rejects insecure non-localhost URLs", () => {
    expect(() =>
      parseAccessPassTokenOrUrl(`http://example.com/v1/access/${TOKEN}`),
    ).toThrow(AccessPassAuthError);
  });
});
