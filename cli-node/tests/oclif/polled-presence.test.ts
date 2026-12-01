import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type EmailDetail,
  PrimitiveApiClient,
} from "@primitivedotdev/api-core";
import { preparePresenceProbeEmail } from "@primitivedotdev/sdk/interactions";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkAgentMail,
  type MailCheckResult,
} from "../../src/oclif/agent-mail-check.js";
import {
  presenceAnswerer,
  waitForEmail,
} from "../../src/oclif/commands/wait.js";
import {
  agentProfileDirectory,
  connectedAgentIdentity,
  saveConnectedAgentProfile,
} from "../../src/oclif/connected-agent-profile.js";
import { openPresenceControls } from "../../src/oclif/presence-control.js";
import { writeMailJson } from "../../src/oclif/shared-mail-files.js";

// An agent that receives by polling `agent check-mail` (or blocks in `wait`)
// answers presence probes the way a listener does: same authentication, same
// durable intent and lock, so a probe gets at most one alive reply.

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

type Row = Record<string, unknown>;
type Page = { rows: Row[]; cursor: string | null };

function fixture(
  setup: { session: string | null; receiverMode?: "poll" } = { session: null },
) {
  const configDir = mkdtempSync(join(tmpdir(), "primitive-polled-presence-"));
  directories.push(configDir);
  const profile = {
    version: 1 as const,
    auth_method: "agent_connection" as const,
    api_key: ["pconn", "fixture"].join("_"),
    api_base_url: "https://api.primitive.dev/v1",
    org_id: randomUUID(),
    agent_address: "agent@example.test",
    owner_address: "owner@example.test",
    invitation_hash: "a".repeat(64),
    created_at: new Date().toISOString(),
    presence_profile: {
      protocol: "primitive.presence" as const,
      version: 1 as const,
      authentication_profile: "primitive-issued-v1" as const,
      return_address: "owner@example.test",
    },
  };
  saveConnectedAgentProfile(configDir, "work", profile);
  writeMailJson(join(agentProfileDirectory(configDir, "work"), "setup.json"), {
    session: setup.session,
    ...(setup.session === null || setup.receiverMode === "poll"
      ? { receiverMode: "poll" }
      : {}),
    phase: "sent",
    invitationHash: profile.invitation_hash,
  });
  const preparation = preparePresenceProbeEmail(
    {
      accountScope: "issuer",
      from: profile.owner_address,
      to: profile.agent_address,
    },
    { uuid: randomUUID, nonce: () => "a".repeat(32), now: Date.now },
  );
  if (preparation.status !== "prepared")
    throw new Error("Probe preparation failed.");
  const body = JSON.parse(preparation.prepared.requestJson);
  const bytes = Buffer.from(body.attachments[0].content_base64, "base64");
  const probeId = randomUUID();
  const receivedAt = new Date().toISOString();
  const detail = {
    id: probeId,
    sender: profile.owner_address,
    recipient: profile.agent_address,
    to_email: profile.agent_address,
    from_email: profile.owner_address,
    subject: "Receiver presence check",
    message_id: "<probe@example.test>",
    status: "completed",
    received_at: receivedAt,
    created_at: receivedAt,
    body_text: body.body_text,
    body_html: null,
    parsed: {
      status: "complete",
      body_text: body.body_text,
      body_html: null,
      references: [],
      attachments: [
        {
          filename: "interaction.json",
          content_type: "application/json",
          part_index: 0,
          size_bytes: bytes.byteLength,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        },
      ],
    },
    presence_control: { status: "verified", valid_for_ms: 300_000 },
  };
  const summary = (extra: Row = {}): Row => ({
    id: probeId,
    sender: profile.owner_address,
    recipient: profile.agent_address,
    status: "completed",
    subject: detail.subject,
    created_at: receivedAt,
    received_at: receivedAt,
    thread_id: null,
    presence_control: detail.presence_control,
    ...extra,
  });
  const peer = (extra: Row = {}): Row => {
    const id = randomUUID();
    const at = new Date().toISOString();
    return {
      id,
      sender: "peer@example.test",
      recipient: profile.agent_address,
      status: "accepted",
      subject: "Your code is 123456",
      created_at: at,
      received_at: at,
      thread_id: null,
      ...extra,
    };
  };
  const state = {
    pages: [] as Page[],
    /** Answers a list request; defaults to the queued pages. */
    list: undefined as ((query: URLSearchParams) => Page) | undefined,
    peers: new Map<string, Row>(),
    failSend: false,
    failRead: false,
    prior: false,
    sends: [] as Array<{ body: Record<string, unknown>; key: string }>,
    reads: 0,
    queries: 0,
  };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.pathname === "/v1/emails") {
      const page = state.list?.(url.searchParams) ??
        state.pages.shift() ?? { rows: [], cursor: null };
      return Response.json({
        success: true,
        data: page.rows,
        meta: { total: page.rows.length, limit: 100, cursor: page.cursor },
      });
    }
    if (url.pathname === `/v1/emails/${probeId}`) {
      state.reads++;
      if (state.failRead)
        return Response.json(
          { success: false, error: { code: "internal_error", message: "x" } },
          { status: 503 },
        );
      return Response.json({ success: true, data: detail });
    }
    if (url.pathname === `/v1/emails/${probeId}/attachments/0`)
      return new Response(new Uint8Array(bytes));
    const peerId = url.pathname.split("/").pop() ?? "";
    if (url.pathname.startsWith("/v1/emails/") && state.peers.has(peerId)) {
      const row = state.peers.get(peerId) as Row;
      return Response.json({
        success: true,
        data: {
          ...row,
          from_email: row.sender,
          to_email: profile.agent_address,
          body_text: row.subject,
          body_html: null,
          parsed: { status: "complete", attachments: [] },
        },
      });
    }
    if (url.pathname === "/v1/send-mail") {
      state.sends.push({
        body: (await request.json()) as Record<string, unknown>,
        key: request.headers.get("idempotency-key") ?? "",
      });
      if (state.failSend) throw new Error("Transport outcome unavailable");
      return Response.json({
        success: true,
        data: { id: randomUUID(), status: "queued", idempotent_replay: false },
      });
    }
    if (url.pathname === "/v1/sent-emails") {
      state.queries++;
      return Response.json({
        success: true,
        data: state.prior
          ? [
              {
                id: randomUUID(),
                status: "queued",
                client_idempotency_key: state.sends[0]?.key,
                from_address: profile.agent_address,
                to_address: profile.owner_address,
              },
            ]
          : [],
        meta: { cursor: null },
      });
    }
    throw new Error(`Unexpected fixture request: ${url.pathname}`);
  };
  const apiClient = new PrimitiveApiClient({
    apiKey: profile.api_key,
    apiBaseUrl: profile.api_base_url,
    fetch,
  });
  const identity = connectedAgentIdentity("work", profile);
  // A poll receiver runs outside any runtime session, even when setup recorded one.
  const sessionKey =
    setup.session && setup.receiverMode !== "poll"
      ? `claude:${setup.session}`
      : null;
  const check = () => {
    const emitted: MailCheckResult[] = [];
    return checkAgentMail({
      configDir,
      identity,
      client: apiClient,
      ownerMemberAddress: async () => null,
      presence: {
        apiKey: profile.api_key,
        apiBaseUrl: profile.api_base_url,
        sessionKey,
      },
      emit: (result) => emitted.push(result),
    });
  };
  const answerProbe = presenceAnswerer(configDir, apiClient, {
    apiKey: profile.api_key,
    apiBaseUrl: profile.api_base_url,
    connectedAgent: identity,
  });
  return {
    state,
    configDir,
    profile,
    identity,
    apiClient,
    sessionKey,
    detail: detail as unknown as EmailDetail,
    summary,
    peer,
    check,
    answerProbe,
  };
}

describe("agent check-mail answers presence probes", () => {
  it("answers a verified probe exactly once and still skips it", async () => {
    const f = fixture();
    const other = f.peer();
    f.state.pages.push({ rows: [f.summary(), other], cursor: "c1" });
    const result = await f.check();
    expect(result.control_skipped).toBe(1);
    expect(result.emails.map((row) => row.id)).toEqual([other.id]);
    expect(f.state.sends).toHaveLength(1);
    expect(f.state.sends[0]?.body).toMatchObject({
      from: f.profile.agent_address,
      to: f.profile.owner_address,
      in_reply_to: "<probe@example.test>",
    });
  });

  it("does not answer the same probe again on a second check", async () => {
    const f = fixture();
    f.state.pages.push({ rows: [f.summary()], cursor: "c1" });
    await f.check();
    // The probe listed again, as after an interrupted check.
    f.state.pages.push({ rows: [f.summary()], cursor: "c2" });
    const second = await f.check();
    expect(second.control_skipped).toBe(1);
    expect(second.emails).toEqual([]);
    expect(f.state.sends).toHaveLength(1);
  });

  it("gives a pending or rejected probe no answer", async () => {
    const f = fixture();
    const rejected = f.summary({
      id: randomUUID(),
      presence_control: { status: "rejected", valid_for_ms: 0 },
    });
    f.state.pages.push({
      rows: [
        f.summary({ presence_control: { status: "pending", valid_for_ms: 0 } }),
        rejected,
      ],
      cursor: "c1",
    });
    const result = await f.check();
    expect(result.control_skipped).toBe(1);
    // A rejected projection is ordinary mail.
    expect(result.emails.map((row) => row.id)).toEqual([rejected.id]);
    expect(f.state.reads).toBe(0);
    expect(f.state.sends).toEqual([]);
  });

  it("keeps the check successful when the answer is uncertain and reconciles it later without resending", async () => {
    const f = fixture();
    f.state.failSend = true;
    const other = f.peer();
    f.state.pages.push({ rows: [f.summary(), other], cursor: "c1" });
    const first = await f.check();
    expect(first.emails.map((row) => row.id)).toEqual([other.id]);
    expect(f.state.sends).toHaveLength(1);
    // The next check reconciles the saved intent by its idempotency key; an
    // empty lookup never authorizes a replay.
    await f.check();
    expect(f.state.queries).toBe(1);
    expect(f.state.sends).toHaveLength(1);
    f.state.prior = true;
    await f.check();
    expect(f.state.queries).toBe(2);
    // Settled: later checks no longer look it up.
    await f.check();
    expect(f.state.queries).toBe(2);
    expect(f.state.sends).toHaveLength(1);
  });

  it("keeps the check successful when the probe cannot be read and answers it on the next check", async () => {
    const f = fixture();
    f.state.failRead = true;
    f.state.pages.push({ rows: [f.summary()], cursor: "c1" });
    const first = await f.check();
    expect(first.control_skipped).toBe(1);
    expect(f.state.sends).toEqual([]);
    f.state.failRead = false;
    await f.check();
    expect(f.state.sends).toHaveLength(1);
  });

  it("sends one alive email when a check races a listener for the same probe", async () => {
    const session = randomUUID();
    const f = fixture({ session });
    const listener = openPresenceControls({
      configDir: f.configDir,
      apiClient: f.apiClient,
      apiKey: f.profile.api_key,
      baseUrl: f.profile.api_base_url,
      identity: f.identity,
      sessionKey: `claude:${session}`,
      signal: new AbortController().signal,
      eligible: async () => true,
    });
    try {
      f.state.pages.push({ rows: [f.summary()], cursor: "c1" });
      await Promise.all([listener.handle(f.detail, randomUUID()), f.check()]);
      // Whichever lost the lock defers; its next pass sees the sent intent.
      await f.check();
      expect(await listener.handle(f.detail, randomUUID())).toBe("quiet");
      expect(f.state.sends).toHaveLength(1);
    } finally {
      await listener.close();
    }
  });

  it("answers for a poll setup that recorded a session ID, checked with no runtime session", async () => {
    // `agent enroll --session <id> --receiver poll` records the session; the poller runs without it.
    const f = fixture({ session: randomUUID(), receiverMode: "poll" });
    f.state.pages.push({ rows: [f.summary()], cursor: "c1" });
    const result = await f.check();
    expect(result.control_skipped).toBe(1);
    expect(f.state.sends).toHaveLength(1);
  });

  it("does not answer for a session-bound setup from another session", async () => {
    const f = fixture({ session: randomUUID() });
    f.state.pages.push({ rows: [f.summary()], cursor: "c1" });
    await checkAgentMail({
      configDir: f.configDir,
      identity: f.identity,
      client: f.apiClient,
      ownerMemberAddress: async () => null,
      presence: {
        apiKey: f.profile.api_key,
        apiBaseUrl: f.profile.api_base_url,
        sessionKey: `claude:${randomUUID()}`,
      },
      emit: () => undefined,
    });
    expect(f.state.sends).toEqual([]);
  });
});

describe("primitive wait answers presence probes", () => {
  function tail(f: ReturnType<typeof fixture>, rows: Row[]) {
    for (const row of rows)
      if (row.id !== f.detail.id) f.state.peers.set(String(row.id), row);
    f.state.list = (query) =>
      query.get("since") ? { rows, cursor: "c1" } : { rows: [], cursor: null };
  }
  const wait = (f: ReturnType<typeof fixture>) =>
    waitForEmail({
      apiClient: f.apiClient,
      filters: { from: "peer@example.test" },
      includeExisting: false,
      deadline: Date.now() + 10_000,
      startedAt: Date.now(),
      answerProbe: f.answerProbe,
    });

  it("answers a verified probe once while waiting and still skips it", async () => {
    const f = fixture();
    const code = f.peer();
    tail(f, [f.summary(), code]);
    expect((await wait(f))?.id).toBe(code.id);
    expect(f.state.sends).toHaveLength(1);
    // A second wait meeting the same probe does not answer it again.
    expect((await wait(f))?.id).toBe(code.id);
    expect(f.state.sends).toHaveLength(1);
  });

  it("gives a pending or rejected probe no answer", async () => {
    const f = fixture();
    const code = f.peer();
    tail(f, [
      f.summary({ presence_control: { status: "pending", valid_for_ms: 0 } }),
      f.summary({
        id: randomUUID(),
        presence_control: { status: "rejected", valid_for_ms: 0 },
      }),
      code,
    ]);
    expect((await wait(f))?.id).toBe(code.id);
    expect(f.state.reads).toBe(0);
    expect(f.state.sends).toEqual([]);
  });

  it("keeps waiting when the answer fails, and a later call reconciles it", async () => {
    const f = fixture();
    f.state.failSend = true;
    const code = f.peer();
    tail(f, [f.summary(), code]);
    expect((await wait(f))?.id).toBe(code.id);
    expect(f.state.sends).toHaveLength(1);
    f.state.prior = true;
    await f.check();
    expect(f.state.queries).toBe(1);
    expect(f.state.sends).toHaveLength(1);
  });

  it("answers nothing without a connected agent profile", () => {
    const f = fixture();
    expect(
      presenceAnswerer(f.configDir, f.apiClient, {
        apiKey: f.profile.api_key,
        apiBaseUrl: f.profile.api_base_url,
      }),
    ).toBeUndefined();
  });
});
