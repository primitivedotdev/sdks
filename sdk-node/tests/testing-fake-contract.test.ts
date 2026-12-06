import type {
  ChangeMessage,
  ThreadActivity,
  ThreadActivityStatus,
} from "@primitivedotdev/api-core";
import { describe, expect, it } from "vitest";
import {
  claimConflict,
  createPrimitiveApiError,
  type EmailRowSummary,
  PrimitiveApiError,
  toEmailRowSummary,
} from "../src/client/index.js";
import { createFakePrimitiveClient } from "../src/testing/index.js";
import contractCases from "./fixtures/agent-claims-contract-cases.json" with {
  type: "json",
};

interface StepExpect {
  ok: boolean;
  status?: number;
  code?: string;
  reason?: string;
  updated?: boolean;
  revision?: number;
  retain_until_null?: boolean;
  retain_delta_from_now_seconds?: number;
  has_claim_details?: boolean;
  has_paused_details?: boolean;
  sent_count?: number;
  claim_revision?: number;
  claim_status?: ThreadActivityStatus;
  linked_sent_email?: boolean;
  same_sent_email_as?: string;
}

interface ContractStep {
  op: string;
  as?: string;
  ref?: string;
  claim_ref?: string;
  key?: string;
  idempotency_key?: string;
  action?: string;
  status?: ThreadActivityStatus | "active" | "paused" | "retired";
  summary?: string;
  if_absent?: boolean;
  claim_ttl_seconds?: number;
  reclaim_statuses?: Array<"failed" | "needs_review">;
  retain_seconds?: number;
  if_revision?: number;
  seconds?: number;
  expect?: StepExpect;
}

describe("@primitivedotdev/sdk/testing shared contract parity", () => {
  for (const testCase of contractCases.cases) {
    it(`${testCase.id}: ${testCase.description}`, async () => {
      const initial = testCase.initial_agent as {
        bound: boolean;
        status: "active" | "paused" | "retired";
        paused_reason?: string;
      };
      const fake = createFakePrimitiveClient({
        now: () => Date.parse("2026-12-06T12:00:00.000Z"),
        agent: initial.bound
          ? {
              status: initial.status,
              pausedReason: initial.paused_reason ?? null,
            }
          : null,
      });

      const claimIds = new Map<string, string>();
      const sentIds = new Map<string, string>();

      for (const rawStep of testCase.steps) {
        const step = rawStep as ContractStep;
        if (step.op === "set_agent_status") {
          if (step.status === "paused") fake.pause("Paused");
          else if (step.status === "retired") fake.retire();
          else fake.resume();
          continue;
        }
        if (step.op === "advance_time_seconds") {
          fake.advanceTime((step.seconds ?? 0) * 1000);
          continue;
        }
        const expected = step.expect;
        if (!expected) continue;

        if (step.op === "claim") {
          try {
            const res = await fake.agents.claims.claim({
              idempotency_key: step.key ?? "",
              action: step.action ?? "",
              status: (step.status as ThreadActivityStatus) ?? "started",
              summary: step.summary ?? "",
              if_absent: step.if_absent,
              ...(step.claim_ttl_seconds !== undefined
                ? { claim_ttl_seconds: step.claim_ttl_seconds }
                : {}),
              ...(step.reclaim_statuses !== undefined
                ? { reclaim_statuses: step.reclaim_statuses }
                : {}),
              ...(step.retain_seconds !== undefined
                ? { retain_seconds: step.retain_seconds }
                : {}),
            });
            expect(expected.ok).toBe(true);
            if (step.as) claimIds.set(step.as, res.claim.id);
            if (expected.updated !== undefined) {
              expect(res.updated).toBe(expected.updated);
            }
            if (expected.revision !== undefined) {
              expect(res.claim.revision).toBe(expected.revision);
            }
            if (expected.status !== undefined) {
              expect(res.claim.status).toBe(expected.status);
            }
            if (expected.retain_until_null) {
              expect(res.claim.retain_until).toBeNull();
            }
          } catch (err) {
            expect(expected.ok).toBe(false);
            expect(err).toBeInstanceOf(PrimitiveApiError);
            const apiErr = err as PrimitiveApiError;
            expect(apiErr.status).toBe(expected.status);
            expect(apiErr.code).toBe(expected.code);
            if (expected.has_claim_details) {
              const conflict = claimConflict(apiErr);
              expect(conflict?.kind).toBe("agent");
            }
            if (expected.has_paused_details) {
              expect(apiErr.details?.paused_at).toBeTruthy();
              expect(apiErr.details?.paused_reason).toBeTruthy();
            }
          }
          continue;
        }

        if (step.op === "update_claim") {
          const id = step.ref ? claimIds.get(step.ref) : undefined;
          if (!id) throw new Error(`Missing claim id for ref ${step.ref}`);
          try {
            const updated = await fake.agents.claims.update(id, {
              if_revision: step.if_revision,
              status: step.status as ThreadActivityStatus,
              summary: step.summary,
              ...(step.retain_seconds !== undefined
                ? { retain_seconds: step.retain_seconds }
                : {}),
            });
            expect(expected.ok).toBe(true);
            if (expected.revision !== undefined) {
              expect(updated.revision).toBe(expected.revision);
            }
            if (expected.status !== undefined) {
              expect(updated.status).toBe(expected.status);
            }
            if (expected.retain_delta_from_now_seconds !== undefined) {
              expect(updated.retain_until).toBeTruthy();
              const retainMs = updated.retain_until
                ? Date.parse(updated.retain_until)
                : 0;
              const deltaSec = Math.round(
                (retainMs - fake.now().getTime()) / 1000,
              );
              expect(deltaSec).toBe(expected.retain_delta_from_now_seconds);
            }
          } catch (err) {
            expect(expected.ok).toBe(false);
            expect(err).toBeInstanceOf(PrimitiveApiError);
            const apiErr = err as PrimitiveApiError;
            expect(apiErr.status).toBe(expected.status);
            expect(apiErr.code).toBe(expected.code);
            if (expected.reason) {
              expect(apiErr.details?.reason).toBe(expected.reason);
            }
            if (expected.has_claim_details) {
              expect(claimConflict(apiErr)?.kind).toBe("agent");
            }
          }
          continue;
        }

        if (step.op === "send_with_complete_claim") {
          const claimId = step.claim_ref
            ? claimIds.get(step.claim_ref)
            : undefined;
          if (!claimId) {
            throw new Error(`Missing claim id for ref ${step.claim_ref}`);
          }
          try {
            const sent = await fake.send(
              {
                from: "alerts@example.com",
                to: "oncall@example.com",
                subject: "Alert",
                bodyText: "Monitor firing",
                completeClaim: {
                  kind: "agent",
                  claim_id: claimId,
                  if_revision: step.if_revision ?? 1,
                  summary: step.summary,
                  ...(step.retain_seconds !== undefined
                    ? { retain_seconds: step.retain_seconds }
                    : {}),
                },
              },
              { idempotencyKey: step.idempotency_key },
            );
            expect(expected.ok).toBe(true);
            if (step.as) sentIds.set(step.as, sent.id);
            if (expected.same_sent_email_as) {
              expect(sent.id).toBe(sentIds.get(expected.same_sent_email_as));
              expect(sent.idempotency?.replayed).toBe(true);
            }
            if (expected.sent_count !== undefined) {
              expect(fake.sentEmails).toHaveLength(expected.sent_count);
            }
            const claimAfter = await fake.agents.claims.get(claimId);
            expect(claimAfter.revision).toBe(expected.claim_revision);
            expect(claimAfter.status).toBe(expected.claim_status);
            if (expected.linked_sent_email) {
              expect(claimAfter.sent_email_id).toBe(sent.id);
            }
          } catch (err) {
            expect(expected.ok).toBe(false);
            expect(err).toBeInstanceOf(PrimitiveApiError);
            const apiErr = err as PrimitiveApiError;
            expect(apiErr.status).toBe(expected.status);
            expect(apiErr.code).toBe(expected.code);
            if (expected.reason) {
              expect(apiErr.details?.reason).toBe(expected.reason);
            }
            if (expected.has_claim_details) {
              expect(claimConflict(apiErr)?.kind).toBe("agent");
            }
            if (expected.sent_count !== undefined) {
              expect(fake.sentEmails).toHaveLength(expected.sent_count);
            }
          }
        }
      }
    });
  }
});

describe("@primitivedotdev/sdk/testing controls, overloads, and EmailRowSummary", () => {
  it("enforces claimed-address display names and bare-address auto-stamping", async () => {
    const fake = createFakePrimitiveClient();
    fake.claimAddress("watcher@example.com", "Alert Watcher");

    const me = await fake.agents.me();
    expect(me.addresses).toHaveLength(1);
    expect(me.addresses[0]?.display_name).toBe("Alert Watcher");

    await fake.send({
      from: "watcher@example.com",
      to: "oncall@example.com",
      subject: "Hello",
      bodyText: "Body",
    });
    expect(fake.sentEmails[0]?.from).toBe(
      '"Alert Watcher" <watcher@example.com>',
    );

    await expect(
      fake.send({
        from: '"Wrong Name" <watcher@example.com>',
        to: "oncall@example.com",
        subject: "Hello",
        bodyText: "Body",
      }),
    ).rejects.toMatchObject({ status: 403, code: "display_name_mismatch" });
    expect(fake.sentEmails).toHaveLength(1);
  });

  it("supports fault injection on send and claim operations without mutating state", async () => {
    const fake = createFakePrimitiveClient();
    fake.failNext(
      "send",
      createPrimitiveApiError("Simulated relay outage", {
        status: 503,
        code: "service_unavailable",
      }),
    );

    await expect(
      fake.send({
        from: "watcher@example.com",
        to: "oncall@example.com",
        subject: "Retry me",
        bodyText: "Body",
      }),
    ).rejects.toMatchObject({ status: 503, code: "service_unavailable" });
    expect(fake.sentEmails).toHaveLength(0);

    const ok = await fake.send({
      from: "watcher@example.com",
      to: "oncall@example.com",
      subject: "Retry me",
      bodyText: "Body",
    });
    expect(ok.id).toBeTruthy();
    expect(fake.sentEmails).toHaveLength(1);
  });

  it("filters activity by ref_system/ref_id, narrows source: 'agent' overload, and completes thread claims on reply", async () => {
    const fake = createFakePrimitiveClient({
      now: () => Date.parse("2026-12-06T12:00:00.000Z"),
    });
    const seeded = fake.seedEmail({
      from: "pager@monitoring.test",
      to: "watcher@example.com",
      subject: "Monitor 7 triggered",
      text: "High CPU",
    });

    const claimed = await fake.activity.logEmail(seeded.id, {
      action: "monitor.triage",
      status: "started",
      summary: "Triaging monitor 7",
      external_ref: { system: "datadog", id: "monitor:7" },
      data: { page_number: 101 },
      idempotency_key: `triage:${seeded.id}`,
      if_absent: true,
      claim_ttl_seconds: 300,
    });

    const replyRes = await fake.reply(seeded.id, {
      text: "Acknowledged",
      completeClaim: {
        kind: "thread",
        thread_id: seeded.threadId,
        activity_id: claimed.activity.id,
        if_revision: claimed.activity.revision,
        summary: "Triaged and replied",
      },
    });

    const agentFeed = await fake.activity.list({
      source: "agent",
      action: "monitor.triage",
      ref_system: "datadog",
      ref_id: "monitor:7",
      since: "2026-12-06T00:00:00.000Z",
    });
    const typedItems: ThreadActivity[] = agentFeed.items;
    expect(typedItems).toHaveLength(1);
    expect(typedItems[0]?.status).toBe("succeeded");
    expect(typedItems[0]?.sent_email_id).toBe(replyRes.id);

    await expect(
      fake.activity.list({ ref_id: "monitor:7" }),
    ).rejects.toMatchObject({ status: 400, code: "validation_error" });

    const listed = await fake.emails.list();
    const polled = await fake.changes.poll();
    const firstEmail = listed.emails[0];
    const firstChangeMessage = (
      polled.changes[0] as { message?: ChangeMessage } | undefined
    )?.message;
    if (!firstEmail || !firstChangeMessage) {
      throw new Error("Expected seeded email and change message");
    }
    const fromBackfill: EmailRowSummary = toEmailRowSummary(firstEmail);
    const fromChange: EmailRowSummary = toEmailRowSummary(firstChangeMessage);
    expect(fromBackfill.id).toBe(fromChange.id);
    expect(fromBackfill.threadId).toBe(fromChange.threadId);
    expect(fromBackfill.direction).toBe("inbound");
    expect(fromChange.direction).toBe("inbound");
  });

  it("refuses completeClaim combined with scheduledAt or repeat", async () => {
    const fake = createFakePrimitiveClient();
    const { claim } = await fake.agents.claims.claim({
      idempotency_key: "alert:1",
      action: "alert.send",
      status: "started",
      summary: "Working",
      if_absent: true,
    });
    await expect(
      fake.send({
        from: "watcher@example.com",
        to: "oncall@example.com",
        subject: "Later",
        bodyText: "Body",
        scheduledAt: "2026-12-07T12:00:00.000Z",
        completeClaim: {
          kind: "agent",
          claim_id: claim.id,
          if_revision: claim.revision,
        },
      }),
    ).rejects.toMatchObject({ status: 400, code: "validation_error" });
  });
});
