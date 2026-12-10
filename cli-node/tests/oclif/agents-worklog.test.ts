import { describe, expect, it } from "vitest";
import { formatWorklogItems } from "../../src/oclif/commands/agents-worklog.js";
import {
  buildCreateGrant,
  buildUpdatedGrant,
} from "../../src/oclif/commands/keys.js";

describe("formatWorklogItems", () => {
  it("formats claims, activities, and sends into readable lines", () => {
    const out = formatWorklogItems([
      {
        id: "11111111-1111-4111-8111-111111111111",
        kind: "claim",
        created_at: "2026-12-06T12:00:00Z",
        updated_at: "2026-12-06T12:05:00Z",
        status: "succeeded",
        action: "alert.send",
        summary: "Sent Datadog page alert",
        detail: null,
        thread_id: null,
        email_id: null,
        sent_email_id: "22222222-2222-4222-8222-222222222222",
        claim_id: "11111111-1111-4111-8111-111111111111",
        external_ref: { system: "datadog", id: "mon-7", url: null },
        run_id: "run-1",
        from_address: null,
        to_addresses: null,
        subject: null,
      },
      {
        id: "33333333-3333-4333-8333-333333333333",
        kind: "sent",
        created_at: "2026-12-06T12:04:00Z",
        updated_at: "2026-12-06T12:04:00Z",
        status: "failed",
        action: "email.sent",
        summary: "Urgent DB alert",
        detail: null,
        thread_id: null,
        email_id: null,
        sent_email_id: "33333333-3333-4333-8333-333333333333",
        claim_id: null,
        external_ref: null,
        run_id: null,
        from_address: "dd_watcher@example.com",
        to_addresses: ["alice@example.com", "bob@example.com"],
        subject: "Urgent DB alert",
      },
    ]);
    expect(out).toContain("claim");
    expect(out).toContain("[datadog:mon-7]");
    expect(out).toContain("-> alice@example.com, bob@example.com");
    expect(out).toContain("failed");
  });

  it("prints a friendly empty message", () => {
    expect(formatWorklogItems([])).toBe("No worklog entries found.");
  });
});

describe("keys 4-limit scoping helpers", () => {
  it("builds independent send_scope, reply_scope, and include_agent_addresses on create", () => {
    const res = buildCreateGrant({
      permissions: ["mail:read", "mail:send", "mail:reply"],
      addresses: [],
      domains: [],
      rules: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
      allMailboxes: false,
      sendAddresses: ["dd_watcher@example.com"],
      replyAddresses: ["dd_watcher@example.com"],
      includeAgentAddresses: true,
    });
    expect(res).toEqual({
      ok: true,
      grant: {
        preset: "custom",
        permissions: ["mail:read", "mail:send", "mail:reply"],
        rules: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
        include_agent_addresses: true,
        send_scope: { addresses: ["dd_watcher@example.com"] },
        reply_scope: { addresses: ["dd_watcher@example.com"] },
      },
    });
  });

  it("preserves send_scope, reply_scope, and include_agent_addresses on grant updates", () => {
    const res = buildUpdatedGrant(
      {
        template: null,
        permissions: ["mail:read", "mail:send"],
        mail_scope: {
          rules: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
          include_agent_addresses: true,
        },
        send_scope: { addresses: ["dd_watcher@example.com"] },
        reply_scope: { domains: ["example.com"] },
        resources: null,
      },
      { add: ["mail:reply"], remove: [] },
    );
    expect(res).toEqual({
      ok: true,
      permissions: ["mail:read", "mail:reply", "mail:send"],
      grant: {
        preset: "custom",
        permissions: ["mail:read", "mail:reply", "mail:send"],
        rules: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
        include_agent_addresses: true,
        send_scope: { addresses: ["dd_watcher@example.com"] },
        reply_scope: { domains: ["example.com"] },
      },
    });
  });
});
