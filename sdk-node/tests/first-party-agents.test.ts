import { describe, expect, it } from "vitest";
import { createFakePrimitiveClient } from "../src/testing/index.js";

describe("first-party agents fake parity (worklog, activity_summary, needs_attention)", () => {
  it("hydrates activity_summary and filters emails by needs_attention", async () => {
    const fake = createFakePrimitiveClient({
      agent: {
        name: "Datadawg Watcher",
        slug: "dd_watcher",
        addresses: [
          {
            address: "dd_watcher@example.com",
            displayName: "Datadawg Watcher",
          },
        ],
      },
    });

    const okEmail = fake.seedEmail({
      from: "alerts@datadoghq.com",
      to: "dd_watcher@example.com",
      subject: "Disk usage recovered",
      bodyText: "All clear",
    });
    const failedEmail = fake.seedEmail({
      from: "alerts@datadoghq.com",
      to: "dd_watcher@example.com",
      subject: "Primary DB unreachable",
      bodyText: "Connection refused",
    });

    await fake.activity.logThread(okEmail.threadId, {
      action: "triage.ok",
      status: "succeeded",
      summary: "Confirmed recovery, no alert sent",
    });
    await fake.activity.logThread(failedEmail.threadId, {
      action: "alert.send",
      status: "failed",
      summary: "Failed to notify on-call recipient",
    });

    const all = await fake.emails.list();
    expect(all.emails).toHaveLength(2);
    const failedRow = all.emails.find((e) => e.id === failedEmail.id);
    expect(failedRow?.activity_summary?.status).toBe("failed");
    expect(failedRow?.activity_summary?.needs_attention).toBe(true);
    expect(failedRow?.activity_summary?.attention_count).toBe(1);

    const attentionOnly = await fake.emails.list({ needs_attention: "true" });
    expect(attentionOnly.emails.map((e) => e.id)).toEqual([failedEmail.id]);

    const detail = await fake.emails.get(failedEmail.id);
    expect(detail.activity_summary?.status).toBe("failed");
    expect(detail.activity_summary?.needs_attention).toBe(true);
  });

  it("merges claims, activities, and sends in agents.worklog with status and kind filters", async () => {
    const fake = createFakePrimitiveClient({
      agent: {
        name: "Datadawg Watcher",
        slug: "dd_watcher",
        addresses: [
          {
            address: "dd_watcher@example.com",
            displayName: "Datadawg Watcher",
          },
        ],
      },
    });

    const seeded = fake.seedEmail({
      from: "alerts@datadoghq.com",
      to: "dd_watcher@example.com",
      subject: "Monitor 42 triggered",
      bodyText: "Latency spike",
    });

    await fake.agents.claims.claim({
      idempotency_key: "alert:mon:42",
      action: "alert.send",
      status: "succeeded",
      summary: "Cooldown recorded for monitor 42",
    });
    await fake.activity.logThread(seeded.threadId, {
      action: "triage.page",
      status: "failed",
      summary: "Downstream webhook timed out",
    });
    await fake.send({
      from: "dd_watcher@example.com",
      to: "alice@example.com",
      subject: "Urgent: Monitor 42",
      bodyText: "Latency spike on primary",
    });

    const all = await fake.agents.worklog();
    expect(all.items).toHaveLength(3);
    expect(new Set(all.items.map((i) => i.kind))).toEqual(
      new Set(["claim", "activity", "sent"]),
    );

    const failedOnly = await fake.agents.worklog({ status: "failed" });
    expect(failedOnly.items).toHaveLength(1);
    expect(failedOnly.items[0]?.kind).toBe("activity");

    const claimsOnly = await fake.agents.worklog({ kind: "claim" });
    expect(claimsOnly.items).toHaveLength(1);
    expect(claimsOnly.items[0]?.action).toBe("alert.send");
  });
});
