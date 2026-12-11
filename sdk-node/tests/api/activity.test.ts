import { describe, expect, it } from "vitest";
import {
  PRIMITIVE_REASON_HEADER,
  PRIMITIVE_RUN_ID_HEADER,
  PrimitiveClient,
  validateActivityReason,
  validateActivityRunId,
} from "../../src/api/index.js";

const THREAD_ID = "11111111-1111-4111-8111-111111111111";
const EMAIL_ID = "22222222-2222-4222-8222-222222222222";
const ACTIVITY_ID = "33333333-3333-4333-8333-333333333333";

const SAMPLE_ACTOR = {
  kind: "org_key",
  id: "44444444-4444-4444-8444-444444444444",
  label: "Invoice Bot",
  ownership: "personal_agent",
  owner_user_id: "55555555-5555-4555-8555-555555555555",
  owner_label: "Ashley",
  agent_connection_id: null,
  oauth_client_id: null,
};

const SAMPLE_ACTIVITY = {
  id: ACTIVITY_ID,
  source: "agent",
  thread_id: THREAD_ID,
  email_id: EMAIL_ID,
  sent_email_id: null,
  actor: SAMPLE_ACTOR,
  kind: "action",
  action: "brex.upload_invoice",
  status: "succeeded",
  summary: "Uploaded invoice to Brex",
  detail: null,
  external_ref: {
    system: "brex",
    id: "inv_42",
    url: "https://dashboard.brex.com/expenses/inv_42",
    label: "Brex #inv_42",
  },
  data: { amount_cents: 42000 },
  run_id: "run_1",
  trace_url: null,
  idempotency_key: "inv_42:v1",
  visibility: "thread",
  revision: 1,
  status_history: [],
  started_at: "2026-12-04T19:00:00.000Z",
  completed_at: "2026-12-04T19:00:01.000Z",
  updated_by: null,
  created_at: "2026-12-04T19:00:00.000Z",
  updated_at: "2026-12-04T19:00:01.000Z",
  occurred_at: "2026-12-04T19:00:00.000Z",
};

function jsonResp(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("sdk-node activity resource and reason/runId headers", () => {
  it("validates reason and runId consistently", () => {
    expect(validateActivityReason("  Check  invoices\t")).toBe(
      "Check invoices",
    );
    expect(validateActivityRunId("  run_2026-12-04:1  ")).toBe(
      "run_2026-12-04:1",
    );
    expect(() => validateActivityReason("bad\r\nheader")).toThrow(TypeError);
    expect(() => validateActivityReason("bad \u2019 unicode")).toThrow(
      TypeError,
    );
    expect(() => validateActivityReason("\ufeffbom")).toThrow(TypeError);
    expect(() => validateActivityReason("\x1fctrl")).toThrow(TypeError);
    expect(() => validateActivityReason("   ")).toThrow(TypeError);
    // The server refuses a reason under 3 characters, so the client does too.
    expect(() => validateActivityReason("ok")).toThrow(/at least 3/);
    expect(() => validateActivityReason("  a\t ")).toThrow(/at least 3/);
    expect(validateActivityReason(" abc ")).toBe("abc");
    expect(
      () => new PrimitiveClient({ apiKey: "prim_test_key", reason: "ok" }),
    ).toThrow(/at least 3/);
    expect(() => validateActivityRunId("has space")).toThrow(TypeError);
    expect(() => validateActivityRunId("run_1\n")).toThrow(TypeError);
  });

  it("attaches client default and per-call X-Primitive-Reason and X-Primitive-Run-Id headers", async () => {
    const seen: Array<{ method: string; url: string; headers: Headers }> = [];
    const client = new PrimitiveClient({
      apiKey: "prim_test_key",
      apiBaseUrl: "https://api.example.test/v1",
      reason: "Default invoice pass",
      runId: "run_default_1",
      fetch: async (input) => {
        const req = input as Request;
        seen.push({
          method: req.method,
          url: req.url,
          headers: new Headers(req.headers),
        });
        const path = new URL(req.url).pathname;
        if (
          req.method === "POST" &&
          path === `/v1/threads/${THREAD_ID}/activities`
        ) {
          return jsonResp(201, {
            success: true,
            data: { activity: SAMPLE_ACTIVITY, updated: false },
          });
        }
        if (
          req.method === "POST" &&
          path === `/v1/emails/${EMAIL_ID}/activities`
        ) {
          return jsonResp(201, {
            success: true,
            data: { activity: SAMPLE_ACTIVITY, updated: false },
          });
        }
        if (
          req.method === "PATCH" &&
          path === `/v1/threads/${THREAD_ID}/activities/${ACTIVITY_ID}`
        ) {
          return jsonResp(200, {
            success: true,
            data: {
              activity: {
                ...SAMPLE_ACTIVITY,
                status: "needs_review",
                revision: 2,
              },
            },
          });
        }
        if (
          req.method === "GET" &&
          path === `/v1/threads/${THREAD_ID}/timeline`
        ) {
          return jsonResp(200, {
            success: true,
            data: {
              thread_id: THREAD_ID,
              items: [SAMPLE_ACTIVITY],
              next_cursor: null,
            },
          });
        }
        if (req.method === "GET" && path === "/v1/activity/mail") {
          return jsonResp(200, {
            success: true,
            data: { items: [SAMPLE_ACTIVITY], next_cursor: null },
          });
        }
        if (req.method === "GET" && path === "/v1/activity/mail/actors") {
          return jsonResp(200, {
            success: true,
            data: {
              actors: [
                {
                  actor: SAMPLE_ACTOR,
                  threads_touched: 3,
                  verified_events: 9,
                  work_total: 3,
                  work_succeeded: 2,
                  work_failed: 1,
                  work_needs_review: 0,
                  work_started: 0,
                  work_skipped: 0,
                  recent_actions: ["brex.upload_invoice"],
                  first_active_at: "2026-12-01T00:00:00.000Z",
                  last_active_at: "2026-12-04T19:00:00.000Z",
                },
              ],
            },
          });
        }
        return jsonResp(404, {
          success: false,
          error: { code: "not_found", message: "not found" },
        });
      },
    });

    const created = await client.activity.logThread(
      THREAD_ID,
      {
        action: "brex.upload_invoice",
        status: "succeeded",
        summary: "Uploaded invoice to Brex",
      },
      { idempotencyKey: "inv_42:v1" },
    );
    expect(created.activity.id).toBe(ACTIVITY_ID);
    expect(seen[0]?.headers.get(PRIMITIVE_REASON_HEADER)).toBe(
      "Default invoice pass",
    );
    expect(seen[0]?.headers.get(PRIMITIVE_RUN_ID_HEADER)).toBe("run_default_1");
    expect(seen[0]?.headers.get("Idempotency-Key")).toBe("inv_42:v1");

    // Per-call reason & runId override client defaults
    await client.activity.logEmail(
      EMAIL_ID,
      { summary: "Anchored to email" },
      { reason: "Override reason", runId: "run_override_2" },
    );
    expect(seen[1]?.headers.get(PRIMITIVE_REASON_HEADER)).toBe(
      "Override reason",
    );
    expect(seen[1]?.headers.get(PRIMITIVE_RUN_ID_HEADER)).toBe(
      "run_override_2",
    );

    const updated = await client.activity.update(THREAD_ID, ACTIVITY_ID, {
      status: "needs_review",
    });
    expect(updated.activity.revision).toBe(2);

    const timeline = await client.activity.timeline(THREAD_ID, {
      source: "all",
      limit: 20,
    });
    expect(timeline.items).toHaveLength(1);

    const feed = await client.activity.list({ attention: "true", limit: 10 });
    expect(feed.items).toHaveLength(1);

    const actors = await client.activity.actors({ limit: 10 });
    expect(actors.actors).toHaveLength(1);
    expect(actors.actors[0]?.actor.label).toBe("Invoice Bot");

    await expect(client.activity.list({ format: "csv" })).rejects.toThrow(
      TypeError,
    );
    await expect(client.activity.timeline("not-a-uuid")).rejects.toThrow(
      TypeError,
    );

    // Per-call reason: null / runId: null clears client defaults for that single request
    await client.activity.actors({ limit: 5 }, { reason: null, runId: null });
    expect(seen.at(-1)?.headers.has(PRIMITIVE_REASON_HEADER)).toBe(false);
    expect(seen.at(-1)?.headers.has(PRIMITIVE_RUN_ID_HEADER)).toBe(false);

    // Clearing only reason preserves client default runId, and also clears case-insensitive raw header
    await client.activity.actors(
      { limit: 5 },
      { reason: null, headers: { "x-primitive-reason": "should-be-cleared" } },
    );
    expect(seen.at(-1)?.headers.has(PRIMITIVE_REASON_HEADER)).toBe(false);
    expect(seen.at(-1)?.headers.get(PRIMITIVE_RUN_ID_HEADER)).toBe(
      "run_default_1",
    );

    // Client defaults remain intact on the next call
    await client.activity.actors({ limit: 5 });
    expect(seen.at(-1)?.headers.get(PRIMITIVE_REASON_HEADER)).toBe(
      "Default invoice pass",
    );
    expect(seen.at(-1)?.headers.get(PRIMITIVE_RUN_ID_HEADER)).toBe(
      "run_default_1",
    );
  });

  it("forwards and clears reason and runId on inbox.stream and inbox.waitForNext", async () => {
    const seen: Headers[] = [];
    const sampleEmail = {
      id: EMAIL_ID,
      sender: "billing@acme.test",
      recipient: "agent@company.test",
      subject: "Invoice #42",
      status: "received",
      domain: "company.test",
      created_at: "2026-12-04T19:00:00.000Z",
      received_at: "2026-12-04T19:00:00.000Z",
    };

    const client = new PrimitiveClient({
      apiKey: "prim_test_key",
      apiBaseUrl: "https://api.example.test/v1",
      reason: "Default inbox pass",
      runId: "run_inbox_default",
      fetch: async (input) => {
        const req = input as Request;
        seen.push(new Headers(req.headers));
        return jsonResp(200, {
          success: true,
          data: [sampleEmail],
          meta: { cursor: "cur_1" },
        });
      },
    });

    const controller = new AbortController();
    for await (const email of client.inbox.stream({
      reason: "Tail vendor invoices",
      runId: "run_stream_1",
      signal: controller.signal,
    })) {
      expect(email.id).toBe(EMAIL_ID);
      controller.abort();
      break;
    }
    expect(seen[0]?.get(PRIMITIVE_REASON_HEADER)).toBe("Tail vendor invoices");
    expect(seen[0]?.get(PRIMITIVE_RUN_ID_HEADER)).toBe("run_stream_1");

    const next = await client.inbox.waitForNext({
      reason: "Wait for confirmation",
      runId: "run_wait_2",
    });
    expect(next?.id).toBe(EMAIL_ID);
    expect(seen[1]?.get(PRIMITIVE_REASON_HEADER)).toBe("Wait for confirmation");
    expect(seen[1]?.get(PRIMITIVE_RUN_ID_HEADER)).toBe("run_wait_2");

    // Passing null clears client defaults on waitForNext and stream
    await client.inbox.waitForNext({ reason: null, runId: null });
    expect(seen[2]?.has(PRIMITIVE_REASON_HEADER)).toBe(false);
    expect(seen[2]?.has(PRIMITIVE_RUN_ID_HEADER)).toBe(false);
  });
});
