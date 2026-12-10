import { describe, expect, it, vi } from "vitest";
import { operations } from "../src/api/index.js";
import {
  PrimitiveApiError,
  PrimitiveClient,
  unwrapApiResult,
} from "../src/client/index.js";

const EMAIL_ID = "11111111-1111-4111-8111-111111111111";
const AGENT_ID = "22222222-2222-4222-8222-222222222222";
const ORG_ID = "33333333-3333-4333-8333-333333333333";

function mockJsonFetch(
  handler: (req: Request) => { status?: number; body: unknown },
) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req =
      input instanceof Request ? input : new Request(String(input), init);
    const { status = 200, body } = handler(req);
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  });
}

describe("SDK Phase 1 ergonomics and /client entry point", () => {
  it("supports cc and bcc on client.send() while keeping to strict", async () => {
    let capturedBody: Record<string, unknown> | null = null;
    const fetchMock = mockJsonFetch((req) => {
      void req;
      return {
        body: {
          success: true,
          data: {
            id: EMAIL_ID,
            message_id: "<msg@acme.test>",
            status: "queued",
          },
        },
      };
    });
    const capturingFetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req =
          input instanceof Request ? input : new Request(String(input), init);
        capturedBody = (await req.clone().json()) as Record<string, unknown>;
        return fetchMock(req);
      },
    );

    const client = new PrimitiveClient({
      apiKey: "prim_test",
      fetch: capturingFetch as unknown as typeof fetch,
    });

    await client.send({
      from: "alerts@acme.test",
      to: "alice@acme.test",
      cc: ["bob@acme.test", "carol@acme.test"],
      bcc: "audit@acme.test",
      subject: "Alert",
      bodyText: "Monitor tripped",
    });

    expect(capturedBody).toMatchObject({
      from: "alerts@acme.test",
      to: "alice@acme.test",
      cc: ["bob@acme.test", "carol@acme.test"],
      bcc: "audit@acme.test",
    });

    await expect(
      client.send({
        from: "alerts@acme.test",
        to: "alice@acme.test",
        cc: [],
        subject: "Alert",
        bodyText: "Monitor tripped",
      }),
    ).rejects.toThrow(TypeError);
  });

  it("supports client.changes.poll(), client.emails.readable(), client.emails.conversation(), and client.agents.me() with reason/runId", async () => {
    const seen: Array<{
      url: string;
      reason: string | null;
      runId: string | null;
    }> = [];
    const fetchMock = mockJsonFetch((req) => {
      seen.push({
        url: req.url,
        reason: req.headers.get("x-primitive-reason"),
        runId: req.headers.get("x-primitive-run-id"),
      });
      if (req.url.includes("/changes")) {
        return {
          body: {
            success: true,
            data: { items: [], cursor: "c1", has_more: false },
          },
        };
      }
      if (req.url.includes("/readable")) {
        return {
          body: {
            success: true,
            data: { id: EMAIL_ID, subject: "Alert", text: "Body" },
          },
        };
      }
      if (req.url.includes("/conversation")) {
        return {
          body: {
            success: true,
            data: { thread_id: EMAIL_ID, emails: [], activities: [] },
          },
        };
      }
      if (req.url.includes("/agents/me")) {
        return {
          body: {
            success: true,
            data: {
              agent: {
                id: AGENT_ID,
                org_id: ORG_ID,
                slug: "dd-watcher",
                name: "Datadog Watcher",
                description: null,
                ownership_kind: "org",
                operator_kind: "internal",
                status: "active",
                paused_at: null,
                paused_reason: null,
                addresses: [
                  {
                    id: EMAIL_ID,
                    address: "alerts@acme.test",
                    display_name: "Datadog Watcher",
                    history_access_from: "2026-12-05T00:00:00.000Z",
                  },
                ],
              },
            },
          },
        };
      }
      return {
        status: 404,
        body: {
          success: false,
          error: { code: "not_found", message: "not found" },
        },
      };
    });

    const client = new PrimitiveClient({
      apiKey: "prim_test",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const changes = await client.changes.poll(
      { limit: 25 },
      { reason: "Poll feed", runId: "run_1" },
    );
    expect(changes).toMatchObject({ cursor: "c1", has_more: false });

    const readable = await client.emails.readable(EMAIL_ID, undefined, {
      reason: "Read alert",
      runId: "run_2",
    });
    expect(readable).toMatchObject({ id: EMAIL_ID, subject: "Alert" });

    const conv = await client.emails.conversation(
      EMAIL_ID,
      { include_activity: "true" },
      { reason: "Check thread", runId: "run_3" },
    );
    expect(conv).toMatchObject({ thread_id: EMAIL_ID });

    const me = await client.agents.me({ reason: "Self check", runId: "run_4" });
    expect(me.slug).toBe("dd-watcher");
    expect(me.addresses[0]?.display_name).toBe("Datadog Watcher");

    expect(seen).toHaveLength(4);
    expect(seen[0]).toMatchObject({ reason: "Poll feed", runId: "run_1" });
    expect(seen[1]).toMatchObject({ reason: "Read alert", runId: "run_2" });
    expect(seen[2]).toMatchObject({ reason: "Check thread", runId: "run_3" });
    expect(seen[3]).toMatchObject({ reason: "Self check", runId: "run_4" });
  });

  it("attaches reason and runId on generated operations and unwraps results via unwrapApiResult", async () => {
    let seenReason: string | null = null;
    let seenRunId: string | null = null;
    const fetchMock = mockJsonFetch((req) => {
      seenReason = req.headers.get("x-primitive-reason");
      seenRunId = req.headers.get("x-primitive-run-id");
      return {
        status: 403,
        body: {
          success: false,
          error: {
            code: "agent_paused",
            message: "This agent is paused: alert storm",
            details: {
              agent_id: AGENT_ID,
              paused_reason: "alert storm",
              paused_at: "2026-12-06T00:00:00.000Z",
            },
          },
        },
      };
    });

    const client = new PrimitiveClient({
      apiKey: "prim_test",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const rawResult = await operations.listChanges({
      client: client.client,
      reason: "Direct generated op",
      runId: "run_gen_1",
      responseStyle: "fields",
    });

    expect(seenReason).toBe("Direct generated op");
    expect(seenRunId).toBe("run_gen_1");
    expect(() => unwrapApiResult(rawResult, "changes")).toThrow(
      PrimitiveApiError,
    );
  });

  it("allows constructing PrimitiveApiError without payload in tests", () => {
    const err = new PrimitiveApiError("paused", {
      status: 403,
      code: "agent_paused",
    });
    expect(err).toBeInstanceOf(PrimitiveApiError);
    expect(err.status).toBe(403);
    expect(err.code).toBe("agent_paused");
    expect(err.payload).toBeUndefined();

    const bare = new PrimitiveApiError("bare error");
    expect(bare.message).toBe("bare error");
    expect(bare.payload).toBeUndefined();
  });
});
