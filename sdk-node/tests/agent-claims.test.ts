import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  type AgentClaim,
  claimConflict,
  createPrimitiveClient,
  PrimitiveApiError,
  unwrapApiEnvelope,
} from "../src/client/index.js";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const AGENT_ID = "22222222-2222-4222-8222-222222222222";
const CLAIM_ID = "33333333-3333-4333-8333-333333333333";
const SENT_EMAIL_ID = "44444444-4444-4444-8444-444444444444";

function sampleClaim(overrides: Partial<AgentClaim> = {}): AgentClaim {
  return {
    id: CLAIM_ID,
    org_id: ORG_ID,
    agent_id: AGENT_ID,
    idempotency_key: "digest:2026-12-06",
    action: "digest.send",
    status: "started",
    summary: "Building daily digest",
    detail: null,
    data: {},
    run_id: "run-1",
    trace_url: null,
    activity_id: null,
    sent_email_id: null,
    revision: 1,
    status_history: [],
    started_at: "2026-12-06T00:00:00.000Z",
    completed_at: null,
    claim_expires_at: "2026-12-06T00:05:00.000Z",
    retain_until: "2026-12-13T00:00:00.000Z",
    actor: { kind: "api_key", id: AGENT_ID, label: "Digest Key" },
    updated_by: null,
    created_at: "2026-12-06T00:00:00.000Z",
    updated_at: "2026-12-06T00:00:00.000Z",
    ...overrides,
  };
}

describe("client.agents.claims resource", () => {
  it("supports claim, update, list, get, listForAgent, and getForAgent with reason and runId headers", async () => {
    const calls: Array<{
      method: string;
      path: string;
      reason: string | null;
      runId: string | null;
      body?: unknown;
    }> = [];

    const fetchMock: typeof fetch = async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      let body: unknown;
      if (req.method === "POST" || req.method === "PATCH") {
        body = await req.clone().json();
      }
      calls.push({
        method: req.method,
        path: `${url.pathname}${url.search}`,
        reason: req.headers.get("x-primitive-reason"),
        runId: req.headers.get("x-primitive-run-id"),
        body,
      });

      if (req.method === "POST" && url.pathname === "/v1/agents/me/claims") {
        return new Response(
          JSON.stringify({
            success: true,
            data: { claim: sampleClaim(), updated: false },
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      }
      if (
        req.method === "PATCH" &&
        url.pathname === `/v1/agents/me/claims/${CLAIM_ID}`
      ) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              claim: sampleClaim({
                status: "succeeded",
                revision: 2,
                sent_email_id: SENT_EMAIL_ID,
              }),
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (
        req.method === "GET" &&
        (url.pathname === "/v1/agents/me/claims" ||
          url.pathname === `/v1/agents/${AGENT_ID}/claims`)
      ) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { claims: [sampleClaim()], next_cursor: null },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (
        req.method === "GET" &&
        (url.pathname === `/v1/agents/me/claims/${CLAIM_ID}` ||
          url.pathname === `/v1/agents/${AGENT_ID}/claims/${CLAIM_ID}`)
      ) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { claim: sampleClaim() },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          success: false,
          error: { code: "not_found", message: "not found" },
        }),
        { status: 404, headers: { "content-type": "application/json" } },
      );
    };

    const client = createPrimitiveClient({
      apiKey: "pk_test",
      apiBaseUrl: "https://api.example.test/v1",
      fetch: fetchMock,
    });

    const created = await client.agents.claims.claim(
      {
        idempotency_key: "digest:2026-12-06",
        action: "digest.send",
        status: "started",
        summary: "Building daily digest",
        if_absent: true,
        claim_ttl_seconds: 300,
        retain_seconds: 604800,
      },
      { reason: "Acquire daily digest lease", runId: "run-1" },
    );
    expect(created.updated).toBe(false);
    expect(created.claim.id).toBe(CLAIM_ID);

    const updated = await client.agents.claims.update(
      CLAIM_ID,
      {
        if_revision: 1,
        status: "succeeded",
        summary: "Sent daily digest",
        sent_email_id: SENT_EMAIL_ID,
      },
      { reason: "Complete daily digest", runId: "run-1" },
    );
    expect(updated.revision).toBe(2);
    expect(updated.sent_email_id).toBe(SENT_EMAIL_ID);

    const listed = await client.agents.claims.list({ key_prefix: "digest:" });
    expect(listed.claims).toHaveLength(1);

    const fetched = await client.agents.claims.get(CLAIM_ID);
    expect(fetched.id).toBe(CLAIM_ID);

    const audited = await client.agents.claims.listForAgent(AGENT_ID, {
      key_prefix: "digest:",
    });
    expect(audited.claims).toHaveLength(1);

    const auditedOne = await client.agents.claims.getForAgent(
      AGENT_ID,
      CLAIM_ID,
    );
    expect(auditedOne.id).toBe(CLAIM_ID);

    expect(calls[0]?.reason).toBe("Acquire daily digest lease");
    expect(calls[0]?.runId).toBe("run-1");
    expect(calls[1]?.reason).toBe("Complete daily digest");
  });

  it("surfaces 409 conflict error.details.claim cleanly as PrimitiveApiError", async () => {
    const fetchMock: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: "conflict",
            message:
              "A claim with this idempotency_key already exists for this agent.",
            details: {
              reason: "already_exists",
              claim: sampleClaim(),
            },
          },
        }),
        { status: 409, headers: { "content-type": "application/json" } },
      );

    const client = createPrimitiveClient({
      apiKey: "pk_test",
      apiBaseUrl: "https://api.example.test/v1",
      fetch: fetchMock,
    });

    await expect(
      client.agents.claims.claim({
        idempotency_key: "digest:2026-12-06",
        action: "digest.send",
        status: "started",
        summary: "Duplicate worker",
        if_absent: true,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      const conflict = claimConflict(err);
      if (conflict?.kind !== "agent") return false;
      expect(conflict.reason).toBe("already_exists");
      expect(conflict.claim.id).toBe(CLAIM_ID);
      expect(conflict.error.status).toBe(409);
      return true;
    });
  });

  it("unifies thread and agent claim conflicts (already_exists and revision_mismatch) via claimConflict()", () => {
    const agentMismatch = new PrimitiveApiError("revision mismatch", {
      status: 409,
      code: "conflict",
      details: {
        reason: "revision_mismatch",
        expected_revision: 1,
        current_revision: 2,
        claim: sampleClaim({ revision: 2 }),
      },
    });
    const parsedAgent = claimConflict(agentMismatch);
    expect(parsedAgent?.kind).toBe("agent");
    if (parsedAgent?.kind === "agent") {
      expect(parsedAgent.reason).toBe("revision_mismatch");
      expect(parsedAgent.expectedRevision).toBe(1);
      expect(parsedAgent.currentRevision).toBe(2);
      expect(parsedAgent.claim.id).toBe(CLAIM_ID);
    }

    const threadExists = new PrimitiveApiError("already exists", {
      status: 409,
      code: "conflict",
      details: {
        reason: "already_exists",
        activity: { id: "55555555-5555-4555-8555-555555555555" },
      },
    });
    const parsedThread = claimConflict(threadExists);
    expect(parsedThread?.kind).toBe("thread");
    if (parsedThread?.kind === "thread") {
      expect(parsedThread.reason).toBe("already_exists");
      expect(parsedThread.activity.id).toBe(
        "55555555-5555-4555-8555-555555555555",
      );
    }

    expect(
      claimConflict(
        new PrimitiveApiError("paused", { status: 403, code: "agent_paused" }),
      ),
    ).toBeNull();
    expect(claimConflict(new Error("boom"))).toBeNull();
  });

  it("supports client.emails.list() with cursor/meta and unwrapApiEnvelope()", async () => {
    let seenReason: string | null = null;
    const fetchMock: typeof fetch = async (input, init) => {
      const req = new Request(input, init);
      seenReason = req.headers.get("x-primitive-reason");
      return new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              id: "77777777-7777-4777-8777-777777777777",
              subject: "Alert: High CPU",
            },
          ],
          meta: {
            limit: 20,
            cursor:
              "2026-12-06T00:00:00.000Z|77777777-7777-4777-8777-777777777777",
            has_more: true,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const client = createPrimitiveClient({
      apiKey: "pk_test",
      apiBaseUrl: "https://api.example.test/v1",
      fetch: fetchMock,
    });

    const page = await client.emails.list(
      { limit: 20 },
      { reason: "Scan recent alerts" },
    );
    expect(seenReason).toBe("Scan recent alerts");
    expect(page.emails).toHaveLength(1);
    expect(page.cursor).toBe(
      "2026-12-06T00:00:00.000Z|77777777-7777-4777-8777-777777777777",
    );
    expect(page.hasMore).toBe(true);
    expect(page.meta.limit).toBe(20);

    const unwrapped = unwrapApiEnvelope({
      data: { data: [1, 2], meta: { cursor: "next-1" } },
    });
    expect(unwrapped).toEqual({ data: [1, 2], meta: { cursor: "next-1" } });
  });

  it("keeps the built /client bundle free of the generated webhook validator and parser dependencies", () => {
    const distClient = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "..",
      "dist",
      "client",
      "index.js",
    );
    if (!existsSync(distClient)) return;

    const visited = new Set<string>();
    const forbidden = [
      "understanding-",
      "parse-event-",
      "operations.generated-",
      "validator/lib/isEmail",
      "mailparser",
      "nodemailer",
      "sanitize-html",
    ];
    const walk = (file: string) => {
      if (visited.has(file)) return;
      visited.add(file);
      const src = readFileSync(file, "utf8");
      for (const bad of forbidden) {
        expect(
          src,
          `${path.basename(file)} must not reference ${bad}`,
        ).not.toContain(bad);
      }
      for (const match of src.matchAll(
        /^\s*(?:import|export)\s+[^'"]*from\s+["'](\.[^"']+)["']/gm,
      )) {
        const rel = match[1];
        if (rel) walk(path.resolve(path.dirname(file), rel));
      }
    };
    walk(distClient);
    expect(visited.size).toBeGreaterThan(0);
  });
});
