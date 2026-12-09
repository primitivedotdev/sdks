import { resolve } from "node:path";
import {
  operationManifest,
  PrimitiveApiClient,
} from "@primitivedotdev/api-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AGENT_CLAIM_LEASE_EXTENSIONS,
  NO_LEASE_FLAG,
  noLeaseBodyFields,
} from "../../src/oclif/agent-claim-leases.js";
import { createOperationCommand } from "../../src/oclif/api-command.js";
import { COMMANDS } from "../../src/oclif/index.js";

const auth = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("../../src/oclif/api-client.js", () => ({
  createAuthenticatedCliApiClient: auth.create,
}));

const CLAIM_ID = "33333333-3333-4333-8333-333333333333";

function fixture() {
  const calls: { method: string; url: URL; body: unknown }[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const request = new Request(input, init);
    const body = await request.text();
    calls.push({
      method: request.method,
      url: new URL(request.url),
      body: body ? JSON.parse(body) : undefined,
    });
    return new Response(
      JSON.stringify({
        success: true,
        data: {
          claim: { id: CLAIM_ID, claim_expires_at: null },
          updated: false,
        },
      }),
      { status: 201, headers: { "content-type": "application/json" } },
    );
  });
  auth.create.mockResolvedValue({
    apiClient: new PrimitiveApiClient({
      apiKey: "test-key",
      apiBaseUrl: "https://api.example.test/v1",
      fetch,
    }),
    auth: {},
    baseUrlOverridden: false,
  });
  return calls;
}

function claimCommand() {
  const operation = operationManifest.find(
    (op) => op.sdkName === "createMyAgentClaim",
  );
  if (!operation) throw new Error("missing operation createMyAgentClaim");
  return createOperationCommand(operation) as unknown as {
    run(argv: string[], opts: { root: string }): Promise<void>;
    flags: Record<string, { description?: string }>;
  };
}

const root = resolve(import.meta.dirname, "../..");
const BASE_ARGS = [
  "--idempotency-key",
  "digest:2026-12-06",
  "--action",
  "digest.send",
  "--summary",
  "Building daily digest",
  "--if-absent",
];

afterEach(() => {
  vi.restoreAllMocks();
  auth.create.mockReset();
  process.exitCode = undefined;
});

describe("noLeaseBodyFields", () => {
  it("sets claim_ttl_seconds to null only for --no-lease", () => {
    expect(noLeaseBodyFields({})).toEqual([]);
    expect(noLeaseBodyFields({ [NO_LEASE_FLAG]: false })).toEqual([]);
    expect(noLeaseBodyFields({ [NO_LEASE_FLAG]: true })).toEqual([
      { flag: "--no-lease", property: "claim_ttl_seconds", value: null },
    ]);
  });

  it("refuses --no-lease with --claim-ttl-seconds", () => {
    let thrown: unknown;
    try {
      noLeaseBodyFields({ [NO_LEASE_FLAG]: true, "claim-ttl-seconds": 60 });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ oclif: { exit: 2 } });
    expect(String((thrown as Error).message)).toMatch(
      /cannot go with --claim-ttl-seconds/,
    );
  });
});

describe("agents claim --no-lease", () => {
  it("is offered on agents claim only", () => {
    expect(Object.keys(AGENT_CLAIM_LEASE_EXTENSIONS)).toEqual([
      "createMyAgentClaim",
    ]);
    expect(Object.keys(COMMANDS["agents:claim"].flags ?? {})).toContain(
      "no-lease",
    );
    expect(
      Object.keys(COMMANDS["agents:claim-update"].flags ?? {}),
    ).not.toContain("no-lease");
  });

  it("documents the 300 second if_absent default on --claim-ttl-seconds", () => {
    const description = String(
      claimCommand().flags["claim-ttl-seconds"]?.description,
    );
    expect(description).toContain("defaults to 300 with if_absent");
    expect(description).toContain("never takes over");
  });

  it("sends claim_ttl_seconds: null for --no-lease", async () => {
    const calls = fixture();
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    await claimCommand().run([...BASE_ARGS, "--no-lease"], { root });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.url.pathname).toBe("/v1/agents/me/claims");
    expect(calls[0]?.body).toMatchObject({
      idempotency_key: "digest:2026-12-06",
      if_absent: true,
      claim_ttl_seconds: null,
    });
  });

  it("leaves claim_ttl_seconds out without --no-lease so the API default lease applies", async () => {
    const calls = fixture();
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    await claimCommand().run(BASE_ARGS, { root });
    expect(calls[0]?.body).not.toHaveProperty("claim_ttl_seconds");
  });

  it("overrides a --raw-body claim_ttl_seconds with --no-lease", async () => {
    const calls = fixture();
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    await claimCommand().run(
      [
        "--raw-body",
        JSON.stringify({
          idempotency_key: "digest:raw",
          action: "digest.send",
          summary: "Raw",
          if_absent: true,
          claim_ttl_seconds: 60,
        }),
        "--no-lease",
      ],
      { root },
    );
    expect(calls[0]?.body).toMatchObject({
      idempotency_key: "digest:raw",
      claim_ttl_seconds: null,
    });
  });

  it("refuses --no-lease with --claim-ttl-seconds and sends nothing", async () => {
    const calls = fixture();
    let thrown: unknown;
    try {
      await claimCommand().run(
        [...BASE_ARGS, "--no-lease", "--claim-ttl-seconds", "60"],
        { root },
      );
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ oclif: { exit: 2 } });
    expect(calls).toEqual([]);
  });
});
