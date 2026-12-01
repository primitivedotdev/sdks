import { randomUUID } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { EmailDetail } from "@primitivedotdev/api-core";
import { afterEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  apiKey: "pconn_unfollow_fixture",
  apiBaseUrl: "https://api.example.test/v1",
  connectedAgent: undefined as
    | { profileName: string; agentAddress: string }
    | undefined,
}));
vi.mock("../../src/oclif/auth.js", async (original) => ({
  ...(await original<typeof import("../../src/oclif/auth.js")>()),
  resolveCliAuth: () => auth,
}));

import ThreadsUnfollowCommand from "../../src/oclif/commands/threads-unfollow.js";
import {
  followEmailConversation,
  readConversationFollow,
} from "../../src/oclif/conversation-follow.js";
import { sharedMailScope } from "../../src/oclif/shared-mail-receiver.js";
import { openSharedMailStore } from "../../src/oclif/shared-mail-state.js";

const directories: string[] = [];
afterEach(() => {
  for (const dir of directories.splice(0))
    rmSync(dir, { recursive: true, force: true });
  auth.connectedAgent = undefined;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
function fixture() {
  const configDir = mkdtempSync(join(tmpdir(), "conversation-follow-"));
  directories.push(configDir);
  const context = {
    configDir,
    scope: "credential-and-origin",
    recipient: "agent@example.com",
    peer: "peer@example.net",
    sessionKey: `codex:${randomUUID()}`,
    since: new Date().toISOString(),
  };
  const detail: EmailDetail = {
    id: randomUUID(),
    thread_id: randomUUID(),
    sender: context.peer,
    recipient: context.recipient,
    to_email: context.recipient,
    from_email: context.peer,
    sender_connected_agent_verified: false,
    from_header: context.peer,
    domain: "example.com",
    status: "completed",
    received_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    replies: [],
    reply_count: 0,
    last_replied_at: null,
    awaiting: "you",
    automated: false,
    automated_reasons: [],
    webhook_attempt_count: 0,
    body_text: "I need owner approval first.",
    parsed: { status: "complete", attachments: [] },
    auth: {
      dmarc: "pass",
      dmarcFromDomain: "example.net",
      dmarcDkimAligned: true,
      dmarcSpfAligned: true,
      spf: "pass",
      dkimSignatures: [],
    },
  };
  return { context, detail, threadId: detail.thread_id as string };
}

describe("group conversations", () => {
  it("does not bind a group thread to one peer, even when the thread is already followed", async () => {
    const f = fixture();
    expect(await followEmailConversation(f.context, f.detail)).not.toBeNull();
    const group: EmailDetail = {
      ...f.detail,
      id: randomUUID(),
      from_email: "other-agent@example.com",
      sender: "other-agent@example.com",
      parsed: {
        status: "complete",
        attachments: [],
        to_addresses: [
          { address: f.context.peer, name: null },
          { address: f.context.recipient, name: null },
        ],
        cc: [{ address: "other-agent@example.com", name: null }],
      },
    };
    // A different peer in the same thread would otherwise be refused.
    await expect(
      followEmailConversation(
        { ...f.context, peer: "other-agent@example.com" },
        group,
      ),
    ).resolves.toBeNull();
    expect(readConversationFollow(f.context, f.threadId)?.peer).toBe(
      f.context.peer,
    );
  });

  it("still follows one-to-one mail that names only this agent", async () => {
    const f = fixture();
    const detail: EmailDetail = {
      ...f.detail,
      parsed: {
        status: "complete",
        attachments: [],
        to_addresses: [{ address: f.context.recipient, name: null }],
        cc: [],
      },
    };
    expect(await followEmailConversation(f.context, detail)).toMatchObject({
      peer: f.context.peer,
    });
  });
});

describe("durable native conversation following", () => {
  it("retains an exact Claude session for follow-up mail", async () => {
    const f = fixture();
    const context = { ...f.context, sessionKey: `claude:${randomUUID()}` };
    const saved = await followEmailConversation(context, f.detail);
    expect(readConversationFollow(context, f.threadId)).toEqual(saved);
  });
  it("retains authenticated peer, exact session and initial arrival across repeated replies and restarts", async () => {
    const f = fixture();
    const saved = await followEmailConversation(f.context, f.detail);
    expect(saved).toMatchObject({
      threadId: f.threadId,
      peer: f.context.peer,
      sessionKey: f.context.sessionKey,
      since: f.context.since,
    });
    expect(
      await followEmailConversation(f.context, {
        ...f.detail,
        id: randomUUID(),
        reply_to_sent_email_id: randomUUID(),
        received_at: new Date(Date.now() + 1000).toISOString(),
      }),
    ).toEqual(saved);
    expect(readConversationFollow(f.context, f.threadId)).toEqual(saved);
    expect(
      readConversationFollow(
        { ...f.context, scope: "another-credential" },
        f.threadId,
      ),
    ).toBeNull();
    expect(
      readConversationFollow(
        { ...f.context, recipient: "other@example.com" },
        f.threadId,
      ),
    ).toBeNull();
    const parent = join(f.context.configDir, "conversation-follows");
    const dir = join(parent, readdirSync(parent)[0]);
    expect(statSync(dir).mode & 0o077).toBe(0);
    expect(statSync(join(dir, `${f.threadId}.json`)).mode & 0o077).toBe(0);
  });
  it("gives concurrent competing sessions one owner without replacing identity", async () => {
    const f = fixture();
    const results = await Promise.allSettled([
      followEmailConversation(f.context, f.detail),
      followEmailConversation(
        { ...f.context, sessionKey: `codex:${randomUUID()}` },
        f.detail,
      ),
    ]);
    expect(results.filter((row) => row.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((row) => row.status === "rejected")).toHaveLength(1);
  });
  it.each(["sender", "recipient", "authentication"])(
    "cannot learn from mismatched %s evidence",
    async (caseName) => {
      const f = fixture();
      if (caseName === "sender") f.detail.from_header = "someone@example.net";
      if (caseName === "recipient") f.detail.to_email = "someone@example.com";
      if (caseName === "authentication")
        f.detail.auth = { ...f.detail.auth, dmarc: "fail" };
      await expect(
        followEmailConversation(f.context, f.detail),
      ).rejects.toThrow("authenticated");
      expect(readConversationFollow(f.context, f.threadId)).toBeNull();
    },
  );
  it("does not infer a missing thread from references or turn contact interactions into follows", async () => {
    const f = fixture();
    expect(
      await followEmailConversation(f.context, {
        ...f.detail,
        thread_id: null,
        parsed: { ...f.detail.parsed, references: ["<original@example.net>"] },
      }),
    ).toBeNull();
    expect(
      await followEmailConversation(f.context, {
        ...f.detail,
        parsed: {
          status: "complete",
          attachments: [
            {
              filename: "interaction.json",
              content_type: "application/json",
              size_bytes: 10,
            },
          ],
        },
      }),
    ).toBeNull();
    expect(readConversationFollow(f.context, f.threadId)).toBeNull();
  });
  it("rejects corrupted ownership rather than resetting it", async () => {
    const f = fixture();
    await followEmailConversation(f.context, f.detail);
    const parent = join(f.context.configDir, "conversation-follows");
    const dir = join(parent, readdirSync(parent)[0]);
    writeFileSync(join(dir, `${f.threadId}.json`), "{}", { mode: 0o600 });
    await expect(followEmailConversation(f.context, f.detail)).rejects.toThrow(
      "inconsistent",
    );
  });
  it("starting a follow from an old email uses the current registration cutoff", async () => {
    const f = fixture();
    f.detail.received_at = "2020-01-01T00:00:00.000Z";
    const started = Date.now();
    const followed = await followEmailConversation(
      { ...f.context, since: undefined },
      f.detail,
    );
    expect(Date.parse(followed?.since ?? "")).toBeGreaterThanOrEqual(started);
  });
  it("protects changed-parent replies atomically without creating an uncertain peer hold", async () => {
    const f = fixture();
    await followEmailConversation(f.context, f.detail);
    const store = await openSharedMailStore(f.context);
    const emailId = randomUUID();
    await store.ingest({
      emailId,
      eventId: randomUUID(),
      receivedAt: f.detail.received_at,
    });
    await store.hydrate(emailId, {
      recipient: f.context.recipient,
      peer: f.context.peer,
      threadId: f.threadId,
      replyToSentEmailId: randomUUID(),
      receivedAt: f.detail.received_at,
      authorization: "trusted",
    });
    expect(
      (await store.claimForNotification(emailId, `codex:${randomUUID()}`))
        .status,
    ).toBe("held");
    expect(
      (await store.claimForNotification(emailId, f.context.sessionKey)).status,
    ).toBe("claimed");
    expect(await store.findWaitByParent(randomUUID())).toBeNull();
    // Hydration by an older consumer can omit the thread but cannot change it.
    await store.hydrate(emailId, {
      recipient: f.context.recipient,
      peer: f.context.peer,
      replyToSentEmailId:
        (await store.readEmail(emailId))?.details?.replyToSentEmailId ?? null,
      receivedAt: f.detail.received_at,
      authorization: "trusted",
    });
    expect((await store.readEmail(emailId))?.details?.threadId).toBe(
      f.threadId,
    );
  });
});

describe("releasing a follow", () => {
  const root = resolve(import.meta.dirname, "../..");

  async function unfollow(threadId: string, configDir: string) {
    vi.stubEnv("PRIMITIVE_CONFIG_DIR", configDir);
    const out: string[] = [];
    vi.spyOn(ThreadsUnfollowCommand.prototype, "log").mockImplementation(
      (message?: unknown) => {
        out.push(String(message));
      },
    );
    await ThreadsUnfollowCommand.run(["--id", threadId], { root });
    return JSON.parse(out.join(""));
  }

  function connectedFixture() {
    const f = fixture();
    f.context.scope = sharedMailScope(auth.apiKey, auth.apiBaseUrl);
    auth.connectedAgent = {
      profileName: "work",
      agentAddress: f.context.recipient,
    };
    return f;
  }

  it("names the session holding the thread and the command that releases it", async () => {
    const f = fixture();
    await followEmailConversation(f.context, f.detail);
    await expect(
      followEmailConversation(
        { ...f.context, sessionKey: `claude:${randomUUID()}` },
        f.detail,
      ),
    ).rejects.toThrow(
      `Thread ${f.threadId} is followed by session ${f.context.sessionKey} with peer ${f.context.peer}, so this session cannot take it over and no receiving ownership was changed. If that session has ended, release the thread with \`primitive threads unfollow --id ${f.threadId}\` and retry.`,
    );
  });

  it("lets a restarted session follow a thread its earlier session held", async () => {
    const f = connectedFixture();
    await followEmailConversation(f.context, f.detail);
    const restarted = { ...f.context, sessionKey: `claude:${randomUUID()}` };

    expect(await unfollow(f.threadId, f.context.configDir)).toEqual({
      thread_id: f.threadId,
      removed: true,
      followed_by: { session: f.context.sessionKey, peer: f.context.peer },
    });
    expect(readConversationFollow(f.context, f.threadId)).toBeNull();
    expect(await followEmailConversation(restarted, f.detail)).toMatchObject({
      sessionKey: restarted.sessionKey,
    });
  });

  it("reports an unfollowed thread without changing anything", async () => {
    const f = connectedFixture();
    expect(await unfollow(f.threadId, f.context.configDir)).toEqual({
      thread_id: f.threadId,
      removed: false,
      followed_by: null,
    });
  });

  it("needs a connected agent profile", async () => {
    const f = fixture();
    await expect(unfollow(f.threadId, f.context.configDir)).rejects.toThrow(
      "Thread follows belong to a connected agent profile.",
    );
  });
});
