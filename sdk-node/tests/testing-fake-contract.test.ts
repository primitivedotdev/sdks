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
  idempotent_replay?: boolean;
  baseline?: boolean;
  count?: number;
  has_more?: boolean;
  has_next_cursor?: boolean;
  has_cursor?: boolean;
  first_kind?: string;
  first_message_direction?: string;
  first_message_from_verified?: boolean;
  first_message_sender?: string;
  first_from_verified?: boolean;
  first_sender?: string;
  body_text?: string;
  body_source?: string;
  no_legacy_text_field?: boolean;
}

interface ContractStep {
  op: string;
  as?: string;
  ref?: string;
  claim_ref?: string;
  email_ref?: string;
  since_ref?: string;
  cursor_ref?: string;
  since?: string;
  key?: string;
  idempotency_key?: string;
  action?: string;
  status?: ThreadActivityStatus | "active" | "paused" | "retired";
  reason?: string;
  summary?: string;
  if_absent?: boolean;
  claim_ttl_seconds?: number;
  reclaim_statuses?: Array<"failed" | "needs_review">;
  retain_seconds?: number;
  if_revision?: number;
  seconds?: number;
  limit?: number;
  expand?: "message";
  source?: "all" | "agent" | "primitive";
  from?: string;
  sender?: string;
  from_verified?: boolean;
  to?: string;
  subject?: string;
  body_text?: string;
  fail_after_accept?: boolean;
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
      const emailIds = new Map<string, string>();
      const cursors = new Map<string, string>();

      for (const rawStep of testCase.steps) {
        const step = rawStep as ContractStep;
        if (step.op === "set_agent_status") {
          if (step.status === "paused") fake.pause(step.reason ?? "Paused");
          else if (step.status === "retired") fake.retire();
          else fake.resume();
          continue;
        }
        if (step.op === "advance_time_seconds") {
          fake.advanceTime((step.seconds ?? 0) * 1000);
          continue;
        }
        if (step.op === "seed_email") {
          const seeded = fake.seedEmail({
            from: step.from ?? "alerts@example.com",
            ...(step.sender !== undefined ? { sender: step.sender } : {}),
            ...(step.from_verified !== undefined
              ? { fromVerified: step.from_verified }
              : {}),
            to: step.to ?? "watcher@example.com",
            subject: step.subject ?? "Subject",
            bodyText: step.body_text ?? "",
          });
          if (step.as) emailIds.set(step.as, seeded.id);
          continue;
        }

        const expected = step.expect;
        if (!expected) continue;

        const assertApiError = (err: unknown) => {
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
          if (expected.has_paused_details) {
            expect(apiErr.details?.paused_at).toBeTruthy();
            expect(apiErr.details?.paused_reason).toBeTruthy();
          }
        };

        if (step.op === "agents_me") {
          try {
            await fake.agents.me();
            expect(expected.ok).toBe(true);
          } catch (err) {
            assertApiError(err);
          }
          continue;
        }

        if (step.op === "changes_poll") {
          const since = step.since_ref
            ? cursors.get(step.since_ref)
            : step.since;
          try {
            const page = await fake.changes.poll({
              ...(since !== undefined ? { since } : {}),
              ...(step.limit !== undefined ? { limit: step.limit } : {}),
              ...(step.expand !== undefined ? { expand: step.expand } : {}),
            });
            expect(expected.ok).toBe(true);
            if (step.as) cursors.set(step.as, page.next_cursor);
            if (expected.baseline !== undefined) {
              expect(page.baseline).toBe(expected.baseline);
            }
            if (expected.count !== undefined) {
              expect(page.changes).toHaveLength(expected.count);
            }
            if (expected.has_more !== undefined) {
              expect(page.has_more).toBe(expected.has_more);
            }
            if (expected.has_next_cursor !== undefined) {
              expect(Boolean(page.next_cursor)).toBe(expected.has_next_cursor);
            }
            const first = page.changes[0];
            if (expected.first_kind !== undefined) {
              expect(first?.kind).toBe(expected.first_kind);
            }
            if (expected.first_message_direction !== undefined) {
              expect(first?.message?.direction).toBe(
                expected.first_message_direction,
              );
            }
            if (
              expected.first_message_from_verified !== undefined &&
              first?.message &&
              first.message.direction === "inbound"
            ) {
              expect(first.message.from_verified).toBe(
                expected.first_message_from_verified,
              );
            }
            if (
              expected.first_message_sender !== undefined &&
              first?.message &&
              first.message.direction === "inbound"
            ) {
              expect(first.message.sender).toBe(expected.first_message_sender);
            }
          } catch (err) {
            assertApiError(err);
          }
          continue;
        }

        if (step.op === "emails_list") {
          const cursor = step.cursor_ref
            ? cursors.get(step.cursor_ref)
            : undefined;
          try {
            const res = await fake.emails.list({
              ...(step.limit !== undefined ? { limit: step.limit } : {}),
              ...(cursor !== undefined ? { cursor } : {}),
            });
            expect(expected.ok).toBe(true);
            if (step.as && res.cursor) cursors.set(step.as, res.cursor);
            if (expected.count !== undefined) {
              expect(res.emails).toHaveLength(expected.count);
            }
            if (expected.has_more !== undefined) {
              expect(res.hasMore).toBe(expected.has_more);
            }
            if (expected.has_cursor !== undefined) {
              expect(res.cursor !== null).toBe(expected.has_cursor);
            }
            if (expected.first_from_verified !== undefined) {
              expect(res.emails[0]?.from_verified).toBe(
                expected.first_from_verified,
              );
            }
            if (expected.first_sender !== undefined) {
              expect(res.emails[0]?.sender).toBe(expected.first_sender);
            }
          } catch (err) {
            assertApiError(err);
          }
          continue;
        }

        if (step.op === "emails_readable") {
          const emailId = step.email_ref
            ? emailIds.get(step.email_ref)
            : undefined;
          if (!emailId)
            throw new Error(`Missing email id for ${step.email_ref}`);
          try {
            const readable = await fake.emails.readable(emailId);
            expect(expected.ok).toBe(true);
            if (expected.body_text !== undefined) {
              expect(readable.body_text).toBe(expected.body_text);
            }
            if (expected.body_source !== undefined) {
              expect(readable.body_source).toBe(expected.body_source);
            }
            if (expected.no_legacy_text_field) {
              expect("text" in readable).toBe(false);
            }
          } catch (err) {
            assertApiError(err);
          }
          continue;
        }

        if (step.op === "claims_list") {
          const cursor = step.cursor_ref
            ? cursors.get(step.cursor_ref)
            : undefined;
          try {
            const res = await fake.agents.claims.list({
              ...(step.limit !== undefined ? { limit: step.limit } : {}),
              ...(cursor !== undefined ? { cursor } : {}),
            });
            expect(expected.ok).toBe(true);
            if (step.as && res.next_cursor) {
              cursors.set(step.as, res.next_cursor);
            }
            if (expected.count !== undefined) {
              expect(res.claims).toHaveLength(expected.count);
            }
            if (expected.has_next_cursor !== undefined) {
              expect(res.next_cursor !== null).toBe(expected.has_next_cursor);
            }
          } catch (err) {
            assertApiError(err);
          }
          continue;
        }

        if (step.op === "activity_list") {
          const cursor = step.cursor_ref
            ? cursors.get(step.cursor_ref)
            : undefined;
          try {
            const res = await fake.activity.list({
              ...(step.source !== undefined ? { source: step.source } : {}),
              ...(step.limit !== undefined ? { limit: step.limit } : {}),
              ...(cursor !== undefined ? { cursor } : {}),
            });
            expect(expected.ok).toBe(true);
            if (step.as && res.next_cursor) {
              cursors.set(step.as, res.next_cursor);
            }
            if (expected.count !== undefined) {
              expect(res.items).toHaveLength(expected.count);
            }
            if (expected.has_next_cursor !== undefined) {
              expect(res.next_cursor !== null).toBe(expected.has_next_cursor);
            }
          } catch (err) {
            assertApiError(err);
          }
          continue;
        }

        if (step.op === "log_activity") {
          const emailId = step.email_ref
            ? emailIds.get(step.email_ref)
            : undefined;
          if (!emailId)
            throw new Error(`Missing email id for ${step.email_ref}`);
          try {
            const res = await fake.activity.logEmail(emailId, {
              action: step.action ?? "monitor.triage",
              status: (step.status as ThreadActivityStatus) ?? "succeeded",
              summary: step.summary ?? "Summary",
              ...(step.key !== undefined ? { idempotency_key: step.key } : {}),
              ...(step.if_absent !== undefined
                ? { if_absent: step.if_absent }
                : {}),
            });
            expect(expected.ok).toBe(true);
            expect(res.activity.id).toBeTruthy();
          } catch (err) {
            assertApiError(err);
          }
          continue;
        }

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
            assertApiError(err);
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
            assertApiError(err);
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
          if (step.fail_after_accept) {
            fake.failNextAfterCommit(
              "send",
              createPrimitiveApiError("Dropped HTTP response after accept", {
                status: 504,
                code: "gateway_timeout",
              }),
            );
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
            if (expected.idempotent_replay) {
              expect(sent.idempotentReplay).toBe(true);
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
            assertApiError(err);
            if (expected.sent_count !== undefined) {
              expect(fake.sentEmails).toHaveLength(expected.sent_count);
            }
            if (expected.claim_revision !== undefined) {
              const claimAfter = await fake.agents.claims.get(claimId);
              expect(claimAfter.revision).toBe(expected.claim_revision);
            }
            if (expected.claim_status !== undefined) {
              const claimAfter = await fake.agents.claims.get(claimId);
              expect(claimAfter.status).toBe(expected.claim_status);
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

  it("supports pre-commit fault injection on send without mutating state", async () => {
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

  it("filters activity by ref_system/ref_id, narrows source: 'agent' overload, and preserves fromVerified and envelope sender in toEmailRowSummary", async () => {
    const fake = createFakePrimitiveClient({
      now: () => Date.parse("2026-12-06T12:00:00.000Z"),
    });
    const baseline = await fake.changes.poll();
    expect(baseline.baseline).toBe(true);
    expect(baseline.changes).toHaveLength(0);

    const seeded = fake.seedEmail({
      from: "alerts@datadoghq.com",
      sender: "bounces+123@datadoghq.com",
      fromName: "Datadog Alerts",
      fromVerified: true,
      to: "watcher@example.com",
      subject: "Monitor 7 triggered",
      bodyText: "High CPU",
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
    const polled = await fake.changes.poll({
      since: baseline.next_cursor,
      expand: "message",
    });
    const firstEmail = listed.emails[0];
    const firstChange = polled.changes[0];
    const firstChangeMessage = firstChange?.message as
      | ChangeMessage
      | null
      | undefined;
    if (!firstEmail || !firstChangeMessage) {
      throw new Error("Expected seeded email and expanded change message");
    }
    const fromBackfill: EmailRowSummary = toEmailRowSummary(firstEmail);
    const fromChange: EmailRowSummary = toEmailRowSummary(firstChangeMessage);
    expect(fromBackfill.id).toBe(fromChange.id);
    expect(fromBackfill.threadId).toBe(fromChange.threadId);
    expect(fromBackfill.direction).toBe("inbound");
    expect(fromChange.direction).toBe("inbound");
    expect(fromBackfill.fromVerified).toBe(true);
    expect(fromChange.fromVerified).toBe(true);
    expect(fromBackfill.sender).toBe("bounces+123@datadoghq.com");
    expect(fromChange.sender).toBe("bounces+123@datadoghq.com");
    expect(fromBackfill.fromHeaderEmail).toBe("alerts@datadoghq.com");
    expect(fromChange.fromHeaderEmail).toBe("alerts@datadoghq.com");
    expect(fromBackfill.fromName).toBe("Datadog Alerts");
    expect(fromBackfill.recipient).toBe("watcher@example.com");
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

  describe.each(["forward", "forwardSent"] as const)("%s bodies", (method) => {
    const from = "alice@example.com";
    const to = "watcher@example.com";
    const subject = "Q&A <draft>";
    const sourceText = "1 < 2 & 3\nsecond line";
    const sourceHtml = "<p>Source <b>HTML</b></p>";
    const noteText = "See <this> & reply\nthanks";
    const noteHtml = "<p>Note <i>HTML</i></p>";
    const headerText = [
      "---------- Forwarded message ---------",
      `From: ${from}`,
      `Subject: ${subject}`,
      `To: ${to}`,
    ].join("\n");
    const headerHtml = [
      "<div>---------- Forwarded message ---------",
      `From: ${from}`,
      "Subject: Q&amp;A &lt;draft&gt;",
      `To: ${to}</div>`,
    ].join("<br>\n");
    const escapedNote = "<div>See &lt;this&gt; &amp; reply<br>\nthanks</div>";
    const escapedSource = "<div>1 &lt; 2 &amp; 3<br>\nsecond line</div>";

    it.each([
      {
        name: "HTML source and plain note",
        html: sourceHtml,
        note: { text: noteText },
        expectedText: `${noteText}\n\n${headerText}\n\n${sourceText}`,
        expectedHtml: [escapedNote, headerHtml, sourceHtml],
      },
      {
        name: "plain source and HTML note",
        html: undefined,
        note: { html: noteHtml },
        expectedText: `${headerText}\n\n${sourceText}`,
        expectedHtml: [noteHtml, headerHtml, escapedSource],
      },
      {
        name: "HTML source and HTML note",
        html: sourceHtml,
        note: { bodyText: noteText, bodyHtml: noteHtml },
        expectedText: `${noteText}\n\n${headerText}\n\n${sourceText}`,
        expectedHtml: [noteHtml, headerHtml, sourceHtml],
      },
      {
        name: "plain source and plain note",
        html: undefined,
        note: { text: noteText },
        expectedText: `${noteText}\n\n${headerText}\n\n${sourceText}`,
        expectedHtml: null,
      },
    ])("composes $name", async ({ html, note, expectedText, expectedHtml }) => {
      const fake = createFakePrimitiveClient();
      const input = { to: "ops@example.com", from: to, ...note };
      if (method === "forward") {
        const { id } = fake.seedEmail({
          from,
          to,
          subject,
          text: sourceText,
          html,
        });
        await fake.forward(id, input);
      } else {
        const { id } = await fake.send({
          from,
          to,
          subject,
          bodyText: sourceText,
          bodyHtml: html,
        });
        await fake.forwardSent(id, input);
      }
      const forwarded = fake.sentEmails.at(-1);
      expect(forwarded?.bodyText).toBe(expectedText);
      expect(forwarded?.bodyHtml).toBe(expectedHtml?.join("\n<br>\n") ?? null);
    });
  });
});
