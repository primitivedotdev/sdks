import { describe, expect, it } from "vitest";
import { PrimitiveClient } from "../../src/api/index.js";
import type { ActivityActor, MailActivityEvent } from "../../src/index.js";
import { createFakePrimitiveClient } from "../../src/testing/index.js";

const THREAD_ID = "11111111-1111-4111-8111-111111111111";
const AGENT_ID = "22222222-2222-4222-8222-222222222222";

function jsonResp(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("activity actor_type on the API client", () => {
  it("forwards actor_type on activity.list and activity.actors", async () => {
    const urls: URL[] = [];
    const client = new PrimitiveClient({
      apiKey: "prim_test_key",
      apiBaseUrl: "https://api.example.test/v1",
      fetch: async (input) => {
        const url = new URL((input as Request).url);
        urls.push(url);
        if (url.pathname === "/v1/activity/mail/actors") {
          return jsonResp(200, { success: true, data: { actors: [] } });
        }
        return jsonResp(200, {
          success: true,
          data: { items: [], next_cursor: null },
        });
      },
    });

    await client.activity.list({
      actor_type: "human",
      actor_ownership: "human",
    });
    await client.activity.actors({ actor_type: "agent" });
    await client.activity.list();

    expect(urls[0]?.pathname).toBe("/v1/activity/mail");
    expect(urls[0]?.searchParams.get("actor_type")).toBe("human");
    expect(urls[0]?.searchParams.get("actor_ownership")).toBe("human");
    expect(urls[1]?.pathname).toBe("/v1/activity/mail/actors");
    expect(urls[1]?.searchParams.get("actor_type")).toBe("agent");
    expect(urls[2]?.searchParams.has("actor_type")).toBe(false);
  });
});

function actor(
  label: string,
  ownership: ActivityActor["ownership"],
  agentId: string | null,
): ActivityActor {
  return {
    kind: ownership === "human" ? "member" : "org_key",
    id: null,
    label,
    ownership,
    owner_user_id: null,
    owner_label: null,
    agent_id: agentId,
    agent_connection_id: null,
    oauth_client_id: null,
  };
}

function event(
  id: string,
  minute: number,
  eventActor: ActivityActor,
): MailActivityEvent {
  return {
    id,
    source: "primitive",
    thread_id: THREAD_ID,
    email_id: null,
    sent_email_id: null,
    mailbox_address: null,
    action: "email.read",
    actor: eventActor,
    request_id: null,
    reason: null,
    run_id: null,
    metadata: {},
    occurred_at: `2026-12-06T11:${String(minute).padStart(2, "0")}:00.000Z`,
  };
}

describe("activity actor_type on FakePrimitiveClient", () => {
  it("splits humans acting as themselves from every other actor", async () => {
    const fake = createFakePrimitiveClient({
      now: () => Date.parse("2026-12-06T12:00:00.000Z"),
    });
    fake.seedPrimitiveEvent(
      event("evt-human", 1, actor("Ashley", "human", null)),
    );
    fake.seedPrimitiveEvent(
      event("evt-human-agent", 2, actor("Ashley via agent", "human", AGENT_ID)),
    );
    fake.seedPrimitiveEvent(
      event("evt-personal", 3, actor("Inbox helper", "personal_agent", null)),
    );
    fake.seedPrimitiveEvent(
      event("evt-system", 4, actor("Primitive", "system", null)),
    );
    const seeded = fake.seedEmail({
      from: "billing@example.com",
      to: "ap@example.com",
      subject: "Invoice 412",
      bodyText: "Attached",
    });
    const logged = await fake.activity.logEmail(seeded.id, {
      action: "brex.upload_invoice",
      status: "succeeded",
      summary: "Uploaded invoice 412",
    });

    const humans = await fake.activity.list({ actor_type: "human" });
    expect(humans.items.map((i) => i.id)).toEqual(["evt-human"]);

    const agents = await fake.activity.list({ actor_type: "agent" });
    expect(agents.items.map((i) => i.id).sort()).toEqual(
      [
        logged.activity.id,
        "evt-human-agent",
        "evt-personal",
        "evt-system",
      ].sort(),
    );

    const everyone = await fake.activity.list();
    expect(everyone.items).toHaveLength(5);

    const agentWorkOnly = await fake.activity.list({
      source: "agent",
      actor_type: "agent",
    });
    expect(agentWorkOnly.items.map((i) => i.id)).toEqual([logged.activity.id]);

    const noHumanWork = await fake.activity.list({
      source: "agent",
      actor_type: "human",
    });
    expect(noHumanWork.items).toHaveLength(0);
  });
});
