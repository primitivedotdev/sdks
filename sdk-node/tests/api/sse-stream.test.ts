import { describe, expect, it, vi } from "vitest";
import {
  type ChangeStreamEvent,
  createPrimitiveClient,
  type EmailStreamEvent,
  type EmailStreamReadable,
  GrantForbiddenError,
  PRIMITIVE_REASON_HEADER,
  PRIMITIVE_RUN_ID_HEADER,
  PrimitiveApiError,
  parseSseStream,
  type SseRawEvent,
  type StreamStatus,
} from "../../src/client/index.js";
import { createFakePrimitiveClient } from "../../src/testing/index.js";

const encoder = new TextEncoder();

function streamFromChunks(
  chunks: Array<string | Uint8Array>,
  onCancel?: () => void,
): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      const next = chunks[index];
      index += 1;
      if (next !== undefined) {
        controller.enqueue(
          typeof next === "string" ? encoder.encode(next) : next,
        );
      }
    },
    cancel() {
      onCancel?.();
    },
  });
}

function sseResponse(
  chunks: Array<string | Uint8Array>,
  init?: ResponseInit,
  onCancel?: () => void,
): Response {
  return new Response(streamFromChunks(chunks, onCancel), {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
    ...init,
  });
}

function jsonErrorResponse(
  status: number,
  body: Record<string, unknown>,
  headers?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function sampleEmailPayload(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    message_id: "<msg-1@example.com>",
    domain_id: "22222222-2222-4222-8222-222222222222",
    org_id: "33333333-3333-4333-8333-333333333333",
    status: "completed",
    sender: "alice@example.com",
    recipient: "support@acme.test",
    subject: "Hello stream",
    snippet: "Hello body",
    domain: "acme.test",
    spam_score: 0,
    created_at: "2026-12-08T10:00:00.000Z",
    received_at: "2026-12-08T10:00:00.000Z",
    raw_size_bytes: 256,
    webhook_status: "fired",
    webhook_attempt_count: 1,
    thread_id: "44444444-4444-4444-8444-444444444444",
    reply_count: 0,
    last_replied_at: null,
    awaiting: "you",
    automated: false,
    automated_reasons: [],
    from_verified: true,
    from_header_email: "alice@example.com",
    from_name: "Alice",
    parse_status: "complete",
    imported: null,
    ...overrides,
  };
}

describe("parseSseStream", () => {
  it("handles chunk-split UTF-8 bytes, BOM stripping, and mixed line endings across chunks", async () => {
    const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf]);
    const euroBytes = encoder.encode("€"); // 3-byte UTF-8 sequence
    const chunks: Uint8Array[] = [
      bomBytes.slice(0, 2),
      bomBytes.slice(2),
      encoder.encode("event: custom\r"),
      encoder.encode("\ndata:  leading-space "),
      euroBytes.slice(0, 1),
      euroBytes.slice(1, 2),
      euroBytes.slice(2),
      encoder.encode("\rdata: second-line\n\r"),
      encoder.encode("\n: keepalive comment\n"),
      encoder.encode("data: \uFEFFkept-second-bom\n\n"),
    ];

    const events: SseRawEvent[] = [];
    for await (const frame of parseSseStream(streamFromChunks(chunks))) {
      events.push(frame);
    }

    expect(events).toEqual([
      {
        event: "custom",
        data: " leading-space €\nsecond-line",
      },
      {
        event: "message",
        data: "\uFEFFkept-second-bom",
      },
    ]);
  });

  it("validates id (rejects NUL, persists valid id) and retry (digits only)", async () => {
    const chunks = [
      "id: bad\u0000id\nretry: 500ms\ndata: first\n\n",
      "id: cursor-1\nretry: 1200\ndata: second\n\n",
      "id: also\u0000bad\nretry: -5\ndata: third\n\n",
      "retry: 0\ndata: fourth\n\n",
    ];

    const events: SseRawEvent[] = [];
    for await (const frame of parseSseStream(streamFromChunks(chunks))) {
      events.push(frame);
    }

    expect(events).toEqual([
      { event: "message", data: "first" },
      { event: "message", id: "cursor-1", retry: 1200, data: "second" },
      { event: "message", id: "cursor-1", data: "third" },
      { event: "message", id: "cursor-1", retry: 0, data: "fourth" },
    ]);
  });

  it("cancels the underlying stream cleanly when the consumer breaks early", async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("data: one\n\ndata: two\n\n"));
      },
      cancel() {
        cancelled = true;
      },
    });

    const received: SseRawEvent[] = [];
    for await (const frame of parseSseStream(stream)) {
      received.push(frame);
      break;
    }

    expect(received).toEqual([{ event: "message", data: "one" }]);
    expect(cancelled).toBe(true);
  });
});

describe("client.emails.stream", () => {
  it("streams ready and email.received events for readable, full, and summary modes", async () => {
    const requests: Request[] = [];
    const readablePayload = sampleEmailPayload({
      readable: {
        text: "Clean body text",
        preheader: "Preview",
        body_source: "html",
        body_chars: 15,
        truncated: false,
        quoted_chars_removed: 40,
        link_count: 1,
        image_count: 0,
      },
    });
    const fullPayload = sampleEmailPayload({
      id: "55555555-5555-4555-8555-555555555555",
      body_text: "Plain body",
      body_html: "<p>Plain body</p>",
      body_truncated: false,
    });
    const summaryPayload = sampleEmailPayload({
      id: "66666666-6666-4666-8666-666666666666",
    });

    const responses = [
      sseResponse([
        'event: ready\nid: cur-0\ndata: {"cursor":"cur-0"}\n\n',
        ": keepalive\n\n",
        `event: email.received\nid: cur-1\ndata: ${JSON.stringify(readablePayload)}\n\n`,
      ]),
      sseResponse([
        'event: ready\ndata: {"cursor":"cur-1"}\n\n',
        `event: email.received\nid: cur-2\ndata: ${JSON.stringify(fullPayload)}\n\n`,
      ]),
      sseResponse([
        'event: ready\ndata: {"cursor":"cur-2"}\n\n',
        `event: email.received\nid: cur-3\ndata: ${JSON.stringify(summaryPayload)}\n\n`,
      ]),
    ];

    let callIdx = 0;
    const fetchMock: typeof fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      requests.push(req);
      const next = responses[callIdx];
      callIdx += 1;
      if (!next) throw new Error("unexpected fetch");
      return next;
    };

    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1/",
      apiKey: "prim_test_key",
      fetch: fetchMock,
    });

    const statuses: StreamStatus[] = [];
    const readableEvents: EmailStreamEvent[] = [];
    for await (const ev of client.emails.stream(
      {
        since: "start",
        expand: "readable",
        max_chars: 4000,
        recipient: "support@acme.test",
      },
      { reconnect: false, onStatus: (s) => statuses.push(s) },
    )) {
      readableEvents.push(ev);
    }

    expect(readableEvents).toHaveLength(1);
    expect(readableEvents[0]?.id).toBe("cur-1");
    expect(readableEvents[0]?.cursor).toBe("cur-1");
    expect(readableEvents[0]?.event).toBe("email.received");
    expect(readableEvents[0]?.email.readable?.text).toBe("Clean body text");
    expect(statuses).toEqual([
      { type: "ready", cursor: "cur-0" },
      { type: "closed", cursor: "cur-1" },
    ]);

    const firstUrl = new URL(requests[0]?.url ?? "");
    expect(firstUrl.origin).toBe("https://api.example.test");
    expect(firstUrl.pathname).toBe("/v1/emails/stream");
    expect(firstUrl.searchParams.get("since")).toBe("start");
    expect(firstUrl.searchParams.get("expand")).toBe("readable");
    expect(firstUrl.searchParams.get("max_chars")).toBe("4000");
    expect(firstUrl.searchParams.get("recipient")).toBe("support@acme.test");
    expect(requests[0]?.headers.get("accept")).toBe("text/event-stream");
    expect(requests[0]?.headers.get("authorization")).toBe(
      "Bearer prim_test_key",
    );

    const fullEvents: EmailStreamEvent[] = [];
    for await (const ev of client.emails.stream(
      { expand: "full" },
      { reconnect: false },
    )) {
      fullEvents.push(ev);
    }
    expect(fullEvents[0]?.email.body_text).toBe("Plain body");
    expect(fullEvents[0]?.email.body_html).toBe("<p>Plain body</p>");
    expect(fullEvents[0]?.email.body_truncated).toBe(false);

    const summaryEvents: EmailStreamEvent[] = [];
    for await (const ev of client.emails.stream(
      { expand: "summary" },
      { reconnect: false },
    )) {
      summaryEvents.push(ev);
    }
    expect(summaryEvents[0]?.email.id).toBe(
      "66666666-6666-4666-8666-666666666666",
    );
    expect(summaryEvents[0]?.email.readable).toBeUndefined();
  });

  it("reconnects on server reconnect handoff with Last-Event-ID and server retry delay", async () => {
    const requests: Request[] = [];
    const email1 = sampleEmailPayload({
      id: "11111111-1111-4111-8111-111111111111",
    });
    const email2 = sampleEmailPayload({
      id: "22222222-2222-4222-8222-222222222222",
    });

    let callCount = 0;
    const fetchMock: typeof fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      requests.push(req);
      callCount += 1;
      if (callCount === 1) {
        return sseResponse([
          'event: ready\ndata: {"cursor":"c-0"}\n\n',
          `event: email.received\nid: c-1\ndata: ${JSON.stringify(email1)}\n\n`,
          'event: reconnect\nid: c-1\nretry: 10\ndata: {"reason":"max_duration","cursor":"c-1"}\n\n',
        ]);
      }
      return sseResponse([
        'event: ready\ndata: {"cursor":"c-1"}\n\n',
        `event: email.received\nid: c-2\ndata: ${JSON.stringify(email2)}\n\n`,
      ]);
    };

    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: fetchMock,
    });

    const statuses: StreamStatus[] = [];
    const received: EmailStreamEvent[] = [];
    const ac = new AbortController();

    for await (const ev of client.emails.stream(
      { since: "start" },
      { signal: ac.signal, onStatus: (s) => statuses.push(s) },
    )) {
      received.push(ev);
      if (received.length === 2) {
        ac.abort();
      }
    }

    expect(received.map((e) => e.id)).toEqual(["c-1", "c-2"]);
    expect(requests).toHaveLength(2);
    expect(requests[0]?.headers.get("last-event-id")).toBeNull();
    expect(requests[1]?.headers.get("last-event-id")).toBe("c-1");
    expect(statuses).toEqual([
      { type: "ready", cursor: "c-0" },
      {
        type: "reconnecting",
        cursor: "c-1",
        attempt: 1,
        reason: "max_duration",
      },
      { type: "ready", cursor: "c-1" },
      { type: "closed", cursor: "c-2" },
    ]);
  });

  it("retries transient 503 and 429 honoring Retry-After and stops at maxReconnectAttempts", async () => {
    vi.useFakeTimers();
    try {
      const email1 = sampleEmailPayload();
      let calls = 0;
      const fetchMock: typeof fetch = async () => {
        calls += 1;
        if (calls === 1) {
          return jsonErrorResponse(
            503,
            { error: { code: "stream_capacity", message: "At capacity" } },
            { "Retry-After": "1" },
          );
        }
        if (calls === 2) {
          return jsonErrorResponse(
            429,
            { error: { code: "rate_limited", message: "Slow down" } },
            {
              "Retry-After": "2",
              "ratelimit-limit": "10",
              "ratelimit-remaining": "0",
              "ratelimit-reset": "2",
            },
          );
        }
        return sseResponse([
          'event: ready\ndata: {"cursor":"c-0"}\n\n',
          `event: email.received\nid: c-1\ndata: ${JSON.stringify(email1)}\n\n`,
        ]);
      };

      const client = createPrimitiveClient({
        apiBaseUrl: "https://api.example.test/v1",
        apiKey: "prim_test_key",
        fetch: fetchMock,
      });

      const statuses: StreamStatus[] = [];
      const ac = new AbortController();
      const events: EmailStreamEvent[] = [];

      const run = (async () => {
        for await (const ev of client.emails.stream(undefined, {
          signal: ac.signal,
          onStatus: (s) => statuses.push(s),
        })) {
          events.push(ev);
          ac.abort();
        }
      })();

      await vi.advanceTimersByTimeAsync(1_200);
      expect(calls).toBe(2);
      await vi.advanceTimersByTimeAsync(2_200);
      await run;

      expect(calls).toBe(3);
      expect(events).toHaveLength(1);
      expect(statuses[0]?.type).toBe("reconnecting");
      expect(statuses[1]?.type).toBe("reconnecting");
      if (statuses[1]?.type === "reconnecting") {
        expect(statuses[1].error).toBeInstanceOf(PrimitiveApiError);
        const err = statuses[1].error as PrimitiveApiError;
        expect(err.status).toBe(429);
        expect(err.retryAfter).toBe(2);
        expect(err.rateLimit?.limit).toBe(10);
      }
      expect(statuses[2]).toEqual({ type: "ready", cursor: "c-0" });
      expect(statuses[3]).toEqual({ type: "closed", cursor: "c-1" });

      // Exhausting maxReconnectAttempts throws the last error.
      let failCalls = 0;
      const always503: typeof fetch = async () => {
        failCalls += 1;
        return jsonErrorResponse(503, {
          error: { code: "service_unavailable", message: "Down" },
        });
      };
      const limitedClient = createPrimitiveClient({
        apiBaseUrl: "https://api.example.test/v1",
        apiKey: "prim_test_key",
        fetch: always503,
      });

      const exhaustPromise = (async () => {
        for await (const _ev of limitedClient.emails.stream(undefined, {
          maxReconnectAttempts: 1,
        })) {
          // unreachable
        }
      })();
      const assertion = expect(exhaustPromise).rejects.toMatchObject({
        status: 503,
        code: "service_unavailable",
      });
      await vi.advanceTimersByTimeAsync(1_000);
      await assertion;
      expect(failCalls).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("throws immediately without retrying on terminal 400, 401, 403 (GrantForbiddenError), 404, and 501", async () => {
    const cases = [
      {
        status: 400,
        body: { error: { code: "invalid_cursor", message: "Bad cursor" } },
        expectedCode: "invalid_cursor",
        isGrant: false,
      },
      {
        status: 401,
        body: { error: { code: "unauthorized", message: "Invalid key" } },
        expectedCode: "unauthorized",
        isGrant: false,
      },
      {
        status: 403,
        body: {
          error: {
            code: "grant_forbidden",
            message: "Missing mail:read",
            details: {
              permission: "mail:read",
              credential_kind: "org_key",
              catalog_version: "1",
              reason: "permission_missing",
            },
          },
        },
        expectedCode: "grant_forbidden",
        isGrant: true,
      },
      {
        status: 404,
        body: { error: { code: "not_found", message: "Not found" } },
        expectedCode: "not_found",
        isGrant: false,
      },
      {
        status: 501,
        body: { error: { code: "not_implemented", message: "No stream" } },
        expectedCode: "not_implemented",
        isGrant: false,
      },
    ];

    for (const c of cases) {
      let fetchCalls = 0;
      const client = createPrimitiveClient({
        apiBaseUrl: "https://api.example.test/v1",
        apiKey: "prim_test_key",
        fetch: async () => {
          fetchCalls += 1;
          return jsonErrorResponse(c.status, c.body);
        },
      });

      let caught: unknown;
      try {
        for await (const _ev of client.emails.stream()) {
          // unreachable
        }
      } catch (err) {
        caught = err;
      }

      expect(fetchCalls).toBe(1);
      expect(caught).toBeInstanceOf(PrimitiveApiError);
      const apiErr = caught as PrimitiveApiError;
      expect(apiErr.status).toBe(c.status);
      expect(apiErr.code).toBe(c.expectedCode);
      if (c.isGrant) {
        expect(caught).toBeInstanceOf(GrantForbiddenError);
        expect((caught as GrantForbiddenError).permission).toBe("mail:read");
      }
    }
  });

  it("throws PrimitiveApiError on terminal mid-stream error events and reconnects on retryable ones", async () => {
    const terminalCases = [
      { code: "agent_paused", status: 403 },
      { code: "agent_retired", status: 403 },
      { code: "unauthorized", status: 401 },
      { code: "access_changed", status: 403 },
    ];

    for (const tc of terminalCases) {
      let calls = 0;
      const client = createPrimitiveClient({
        apiBaseUrl: "https://api.example.test/v1",
        apiKey: "prim_test_key",
        fetch: async () => {
          calls += 1;
          return sseResponse([
            'event: ready\ndata: {"cursor":"c-0"}\n\n',
            `event: error\ndata: ${JSON.stringify({ code: tc.code, message: `Terminated: ${tc.code}`, retryable: false })}\n\n`,
          ]);
        },
      });

      let caught: unknown;
      try {
        for await (const _ev of client.emails.stream()) {
          // unreachable
        }
      } catch (err) {
        caught = err;
      }

      expect(calls).toBe(1);
      expect(caught).toBeInstanceOf(PrimitiveApiError);
      expect((caught as PrimitiveApiError).code).toBe(tc.code);
      expect((caught as PrimitiveApiError).status).toBe(tc.status);
    }

    // Retryable mid-stream error reconnects with Last-Event-ID.
    const requests: Request[] = [];
    const email1 = sampleEmailPayload();
    let attemptNum = 0;
    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: async (input) => {
        const req = input instanceof Request ? input : new Request(input);
        requests.push(req);
        attemptNum += 1;
        if (attemptNum === 1) {
          return sseResponse([
            'event: ready\nid: c-5\ndata: {"cursor":"c-5"}\n\n',
            'event: error\nretry: 5\ndata: {"code":"service_unavailable","message":"Restarting","retryable":true}\n\n',
          ]);
        }
        return sseResponse([
          'event: ready\ndata: {"cursor":"c-5"}\n\n',
          `event: email.received\nid: c-6\ndata: ${JSON.stringify(email1)}\n\n`,
        ]);
      },
    });

    const ac = new AbortController();
    const events: EmailStreamEvent[] = [];
    for await (const ev of client.emails.stream(undefined, {
      signal: ac.signal,
    })) {
      events.push(ev);
      ac.abort();
    }

    expect(requests).toHaveLength(2);
    expect(requests[1]?.headers.get("last-event-id")).toBe("c-5");
    expect(events[0]?.id).toBe("c-6");
  });

  it("propagates reason, runId, custom headers, and async auth callbacks, and keeps healthy stream alive past connect timeout", async () => {
    const captured: Request[] = [];
    const email1 = sampleEmailPayload();
    const authCalls: number[] = [];

    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      reason: "default reason",
      runId: "default-run",
      auth: async () => {
        authCalls.push(1);
        return "async_dynamic_token";
      },
      fetch: async (input) => {
        const req = input instanceof Request ? input : new Request(input);
        captured.push(req);
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode('event: ready\ndata: {"cursor":"c-0"}\n\n'),
            );
            // Emit after connect timeout (40ms) to verify timeout applies ONLY to connect.
            setTimeout(() => {
              controller.enqueue(
                encoder.encode(
                  `event: email.received\nid: c-1\ndata: ${JSON.stringify(email1)}\n\n`,
                ),
              );
              controller.close();
            }, 80);
          },
        });
        return new Response(body, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        });
      },
    });

    const received: EmailStreamEvent[] = [];
    for await (const ev of client.emails.stream(undefined, {
      reason: "triage inbox",
      runId: null,
      timeout: 40,
      reconnect: false,
      lastEventId: "initial-cursor",
    })) {
      received.push(ev);
    }

    expect(received).toHaveLength(1);
    expect(authCalls).toHaveLength(1);
    expect(captured[0]?.headers.get("authorization")).toBe(
      "Bearer async_dynamic_token",
    );
    expect(captured[0]?.headers.get(PRIMITIVE_REASON_HEADER)).toBe(
      "triage inbox",
    );
    expect(captured[0]?.headers.get(PRIMITIVE_RUN_ID_HEADER)).toBeNull();
    expect(captured[0]?.headers.get("last-event-id")).toBe("initial-cursor");
  });

  it("exits cleanly on AbortSignal without throwing", async () => {
    const ac = new AbortController();
    const statuses: StreamStatus[] = [];

    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: async () => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode('event: ready\ndata: {"cursor":"c-0"}\n\n'),
            );
            setTimeout(() => ac.abort(), 20);
          },
        });
        return new Response(body, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        });
      },
    });

    const received: EmailStreamEvent[] = [];
    for await (const ev of client.emails.stream(undefined, {
      signal: ac.signal,
      onStatus: (s) => statuses.push(s),
    })) {
      received.push(ev);
    }

    expect(received).toEqual([]);
    expect(statuses).toEqual([
      { type: "ready", cursor: "c-0" },
      { type: "closed", cursor: "c-0" },
    ]);
  });

  it("respects maxReconnectAttempts and escalates backoff when ready is followed by immediate EOF", async () => {
    vi.useFakeTimers();
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      let fetchCalls = 0;
      const client = createPrimitiveClient({
        apiBaseUrl: "https://api.example.test/v1",
        apiKey: "prim_test_key",
        fetch: async () => {
          fetchCalls += 1;
          return sseResponse(['event: ready\ndata: {"cursor":"c-0"}\n\n']);
        },
      });

      const statuses: StreamStatus[] = [];
      const streamPromise = (async () => {
        for await (const _ev of client.emails.stream(undefined, {
          maxReconnectAttempts: 2,
          onStatus: (s) => statuses.push(s),
        })) {
          // unreachable
        }
      })();

      const assertion = expect(streamPromise).rejects.toMatchObject({
        code: "stream_closed",
      });

      // Attempt 1 backoff is 250ms (with jitter = 0).
      await vi.advanceTimersByTimeAsync(249);
      expect(fetchCalls).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchCalls).toBe(2);

      // Attempt 2 backoff escalates to 500ms (with jitter = 0).
      await vi.advanceTimersByTimeAsync(499);
      expect(fetchCalls).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      await assertion;

      expect(fetchCalls).toBe(3);
      expect(statuses).toEqual([
        { type: "ready", cursor: "c-0" },
        { type: "reconnecting", cursor: "c-0", attempt: 1, reason: "eof" },
        { type: "ready", cursor: "c-0" },
        { type: "reconnecting", cursor: "c-0", attempt: 2, reason: "eof" },
        { type: "ready", cursor: "c-0" },
        { type: "closed", cursor: "c-0" },
      ]);
    } finally {
      randomSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("prefers explicit data.cursor over inherited frame.id on reconnect", async () => {
    const requests: Request[] = [];
    const email1 = sampleEmailPayload({
      id: "11111111-1111-4111-8111-111111111111",
    });
    const email2 = sampleEmailPayload({
      id: "22222222-2222-4222-8222-222222222222",
    });

    let calls = 0;
    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: async (input) => {
        const req = input instanceof Request ? input : new Request(input);
        requests.push(req);
        calls += 1;
        if (calls === 1) {
          // reconnect frame omits id: so WHATWG SSE inherits id: c-1, while data.cursor advances to c-2
          return sseResponse([
            'event: ready\ndata: {"cursor":"c-0"}\n\n',
            `event: email.received\nid: c-1\ndata: ${JSON.stringify(email1)}\n\n`,
            'event: reconnect\nretry: 5\ndata: {"reason":"max_duration","cursor":"c-2"}\n\n',
          ]);
        }
        return sseResponse([
          'event: ready\ndata: {"cursor":"c-2"}\n\n',
          `event: email.received\nid: c-3\ndata: ${JSON.stringify(email2)}\n\n`,
        ]);
      },
    });

    const ac = new AbortController();
    const statuses: StreamStatus[] = [];
    const received: EmailStreamEvent[] = [];
    for await (const ev of client.emails.stream(undefined, {
      signal: ac.signal,
      onStatus: (s) => statuses.push(s),
    })) {
      received.push(ev);
      if (received.length === 2) {
        ac.abort();
      }
    }

    expect(requests).toHaveLength(2);
    expect(requests[1]?.headers.get("last-event-id")).toBe("c-2");
    expect(statuses[1]).toEqual({
      type: "reconnecting",
      cursor: "c-2",
      attempt: 1,
      reason: "max_duration",
    });
  });

  it("strips default Content-Type, preserves caller Last-Event-ID header, and forwards config.credentials", async () => {
    const requests: Request[] = [];
    const email1 = sampleEmailPayload();

    let calls = 0;
    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      fetch: async (input) => {
        const req = input instanceof Request ? input : new Request(input);
        requests.push(req);
        calls += 1;
        if (calls === 1) {
          return sseResponse([
            'event: ready\ndata: {"cursor":"hdr-1"}\n\n',
            `event: email.received\nid: hdr-2\ndata: ${JSON.stringify(email1)}\n\n`,
            'event: reconnect\nretry: 5\ndata: {"reason":"handoff","cursor":"hdr-2"}\n\n',
          ]);
        }
        return sseResponse(['event: ready\ndata: {"cursor":"hdr-2"}\n\n']);
      },
    });

    const ac = new AbortController();
    for await (const _ev of client.emails.stream(undefined, {
      headers: { "last-event-id": "hdr-1" },
      signal: ac.signal,
      onStatus: (s) => {
        if (s.type === "ready" && calls === 2) {
          ac.abort();
        }
      },
    })) {
      // consume first event, let reconnect happen
    }

    expect(requests).toHaveLength(2);
    expect(requests[0]?.headers.get("content-type")).toBeNull();
    expect(requests[0]?.headers.get("last-event-id")).toBe("hdr-1");
    expect(requests[0]?.credentials).toBe("include");
    expect(requests[1]?.headers.get("last-event-id")).toBe("hdr-2");
    expect(requests[1]?.credentials).toBe("include");
  });

  it("exits cleanly without throwing or emitting reconnecting when aborted during non-2xx response.text()", async () => {
    const ac = new AbortController();
    const statuses: StreamStatus[] = [];

    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: async () => {
        const res = new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              setTimeout(() => {
                ac.abort();
                controller.enqueue(
                  encoder.encode(
                    JSON.stringify({
                      error: { code: "service_unavailable", message: "Down" },
                    }),
                  ),
                );
                controller.close();
              }, 10);
            },
          }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        );
        return res;
      },
    });

    const events: EmailStreamEvent[] = [];
    for await (const ev of client.emails.stream(undefined, {
      signal: ac.signal,
      onStatus: (s) => statuses.push(s),
    })) {
      events.push(ev);
    }

    expect(events).toEqual([]);
    expect(statuses).toEqual([{ type: "closed", cursor: null }]);
  });

  it("propagates errors thrown by onStatus without triggering reconnect loops", async () => {
    let calls = 0;
    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: async () => {
        calls += 1;
        return sseResponse(['event: ready\ndata: {"cursor":"c-0"}\n\n']);
      },
    });

    await expect(
      (async () => {
        for await (const _ev of client.emails.stream(undefined, {
          onStatus: (s) => {
            if (s.type === "ready") {
              throw new Error("onStatus callback boom");
            }
          },
        })) {
          // unreachable
        }
      })(),
    ).rejects.toThrow("onStatus callback boom");

    expect(calls).toBe(1);
  });

  it.each([
    [
      "200 text/html",
      (onCancel: () => void) =>
        sseResponse(
          ["<html>Bad gateway</html>"],
          { headers: { "Content-Type": "text/html" } },
          onCancel,
        ),
      200,
      true,
    ],
    [
      "200 without a content type",
      (onCancel: () => void) => sseResponse(["hi"], { headers: {} }, onCancel),
      200,
      true,
    ],
    ["204", () => new Response(null, { status: 204 }), 204, false],
    [
      "202 text/event-stream",
      (onCancel: () => void) =>
        sseResponse(
          ["event: ready\ndata: {}\n\n"],
          { status: 202, headers: { "Content-Type": "text/event-stream" } },
          onCancel,
        ),
      202,
      true,
    ],
  ])(
    "rejects a %s response as terminal without reconnecting",
    async (_name, respond, status, hasBody) => {
      const onCancel = vi.fn();
      const statuses: StreamStatus[] = [];
      const fetchMock = vi.fn(async () => respond(onCancel));
      const client = createPrimitiveClient({
        apiBaseUrl: "https://api.example.test/v1",
        apiKey: "prim_test_key",
        fetch: fetchMock,
      });

      const error = await client.emails
        .stream(undefined, { onStatus: (s) => statuses.push(s) })
        .next()
        .catch((err: unknown) => err);

      expect(error).toBeInstanceOf(PrimitiveApiError);
      expect(error).toMatchObject({ code: "invalid_response", status });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(onCancel).toHaveBeenCalledTimes(hasBody ? 1 : 0);
      expect(statuses).toEqual([{ type: "closed", cursor: null }]);
    },
  );

  it("accepts an event stream content type with parameters in any case", async () => {
    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: async () =>
        sseResponse(
          [
            `event: email.received\nid: c-1\ndata: ${JSON.stringify(sampleEmailPayload())}\n\n`,
          ],
          { headers: { "Content-Type": "Text/Event-Stream; charset=utf-8" } },
        ),
    });

    const stream = client.emails.stream();
    expect((await stream.next()).value).toMatchObject({ cursor: "c-1" });
    await stream.return();
  });

  it.each(["{not json", "null"])(
    "throws a terminal invalid_response for event data %s without reconnecting",
    async (data) => {
      const statuses: StreamStatus[] = [];
      const fetchMock = vi.fn(async () =>
        sseResponse([
          'event: ready\ndata: {"cursor":"c-0"}\n\n',
          `event: email.received\nid: c-1\ndata: ${data}\n\n`,
        ]),
      );
      const client = createPrimitiveClient({
        apiBaseUrl: "https://api.example.test/v1",
        apiKey: "prim_test_key",
        fetch: fetchMock,
      });

      const error = await client.emails
        .stream(undefined, { onStatus: (s) => statuses.push(s) })
        .next()
        .catch((err: unknown) => err);

      expect(error).toBeInstanceOf(PrimitiveApiError);
      expect(error).toMatchObject({ code: "invalid_response" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      // The cursor stays before the event that could not be read.
      expect(statuses).toEqual([
        { type: "ready", cursor: "c-0" },
        { type: "closed", cursor: "c-0" },
      ]);
    },
  );

  it("propagates generator.throw() without reconnecting and closes the body", async () => {
    const onCancel = vi.fn();
    const statuses: StreamStatus[] = [];
    const frame = `event: email.received\nid: c-1\ndata: ${JSON.stringify(sampleEmailPayload())}\n\n`;
    const fetchMock = vi.fn(async () =>
      sseResponse([frame, frame, frame], undefined, onCancel),
    );
    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: fetchMock,
    });

    const stream = client.emails.stream(undefined, {
      onStatus: (s) => statuses.push(s),
    });
    await stream.next();
    const boom = new Error("consumer boom");
    await expect(stream.throw(boom)).rejects.toBe(boom);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual([{ type: "closed", cursor: "c-1" }]);
    expect((await stream.next()).done).toBe(true);
  });

  it("still reconnects from the last cursor when reading the body fails", async () => {
    const readError = new Error("socket reset");
    const statuses: StreamStatus[] = [];
    const lastEventIds: Array<string | null> = [];
    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: async (input, init) => {
        const request = new Request(input, init);
        lastEventIds.push(request.headers.get("last-event-id"));
        if (lastEventIds.length > 1)
          return sseResponse([
            `event: email.received\nid: c-1\ndata: ${JSON.stringify(sampleEmailPayload())}\n\n`,
          ]);
        let pulls = 0;
        return new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              pulls += 1;
              if (pulls === 1)
                controller.enqueue(
                  encoder.encode('event: ready\ndata: {"cursor":"c-0"}\n\n'),
                );
              else controller.error(readError);
            },
          }),
          { headers: { "Content-Type": "text/event-stream" } },
        );
      },
    });

    const stream = client.emails.stream(undefined, {
      onStatus: (s) => statuses.push(s),
    });
    expect((await stream.next()).value).toMatchObject({ cursor: "c-1" });
    await stream.return();

    expect(lastEventIds).toEqual([null, "c-0"]);
    expect(statuses[1]).toEqual({
      type: "reconnecting",
      cursor: "c-0",
      attempt: 1,
      reason: "stream_error",
      error: readError,
    });
  });
});

describe("client.changes.stream", () => {
  it("streams ready and change events with expand=message", async () => {
    const requests: Request[] = [];
    const changePayload = {
      kind: "email.visible",
      email_id: "11111111-1111-4111-8111-111111111111",
      sent_email_id: null,
      thread_id: "44444444-4444-4444-8444-444444444444",
      status: null,
      agent_address: null,
      reason: null,
      changed_at: "2026-12-08T10:00:00.000Z",
      message: {
        ...sampleEmailPayload(),
        direction: "inbound",
      },
    };

    const client = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: async (input) => {
        const req = input instanceof Request ? input : new Request(input);
        requests.push(req);
        return sseResponse([
          'event: ready\ndata: {"cursor":"chg-0"}\n\n',
          `event: change\nid: chg-1\ndata: ${JSON.stringify(changePayload)}\n\n`,
        ]);
      },
    });

    const events: ChangeStreamEvent[] = [];
    for await (const ev of client.changes.stream(
      { since: "start", expand: "message", address: "support@acme.test" },
      { reconnect: false },
    )) {
      events.push(ev);
    }

    expect(events).toHaveLength(1);
    expect(events[0]?.event).toBe("change");
    expect(events[0]?.id).toBe("chg-1");
    expect(events[0]?.cursor).toBe("chg-1");
    expect(events[0]?.change.kind).toBe("email.visible");
    expect(events[0]?.change.message?.id).toBe(
      "11111111-1111-4111-8111-111111111111",
    );

    const reqUrl = new URL(requests[0]?.url ?? "");
    expect(reqUrl.pathname).toBe("/v1/changes/stream");
    expect(reqUrl.searchParams.get("expand")).toBe("message");
    expect(reqUrl.searchParams.get("address")).toBe("support@acme.test");
  });

  it("throws PrimitiveApiError(410, cursor_expired) with retention_seconds both pre-stream and mid-stream", async () => {
    // Pre-stream HTTP 410
    let preCalls = 0;
    const preClient = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: async () => {
        preCalls += 1;
        return jsonErrorResponse(410, {
          error: {
            code: "cursor_expired",
            message: "Cursor has expired",
            details: { retention_seconds: 604800 },
          },
        });
      },
    });

    let preErr: unknown;
    try {
      for await (const _ev of preClient.changes.stream({ since: "old-cur" })) {
        // unreachable
      }
    } catch (err) {
      preErr = err;
    }

    expect(preCalls).toBe(1);
    expect(preErr).toBeInstanceOf(PrimitiveApiError);
    expect((preErr as PrimitiveApiError).status).toBe(410);
    expect((preErr as PrimitiveApiError).code).toBe("cursor_expired");
    expect((preErr as PrimitiveApiError).details).toMatchObject({
      retention_seconds: 604800,
    });

    // Mid-stream SSE event: error
    let midCalls = 0;
    const midClient = createPrimitiveClient({
      apiBaseUrl: "https://api.example.test/v1",
      apiKey: "prim_test_key",
      fetch: async () => {
        midCalls += 1;
        return sseResponse([
          'event: ready\ndata: {"cursor":"chg-old"}\n\n',
          'event: error\ndata: {"code":"cursor_expired","message":"Pruned","retryable":false,"retention_seconds":86400}\n\n',
        ]);
      },
    });

    let midErr: unknown;
    try {
      for await (const _ev of midClient.changes.stream({ since: "chg-old" })) {
        // unreachable
      }
    } catch (err) {
      midErr = err;
    }

    expect(midCalls).toBe(1);
    expect(midErr).toBeInstanceOf(PrimitiveApiError);
    expect((midErr as PrimitiveApiError).status).toBe(410);
    expect((midErr as PrimitiveApiError).code).toBe("cursor_expired");
    expect((midErr as PrimitiveApiError).details).toMatchObject({
      retention_seconds: 86400,
    });
  });
});

describe("FakePrimitiveClient streaming parity", () => {
  it("streams seeded and live-arriving emails and honors lastEventId, filters, pause, and retire", async () => {
    const fake = createFakePrimitiveClient();
    const first = fake.seedEmail({
      from: "alice@example.com",
      to: "support@acme.test",
      subject: "First",
      text: "First body",
      html: "<p>First body</p>",
    });

    // Replay seeded with reconnect: false
    const replayed: EmailStreamEvent[] = [];
    for await (const ev of fake.emails.stream(
      { since: "start", expand: "full" },
      { reconnect: false },
    )) {
      replayed.push(ev);
    }
    expect(replayed).toHaveLength(1);
    expect(replayed[0]?.email.id).toBe(first.id);
    expect(replayed[0]?.email.body_text).toBe("First body");
    expect(replayed[0]?.email.body_html).toBe("<p>First body</p>");

    // Live stream resumed from first event id
    const ac = new AbortController();
    const live: EmailStreamEvent[] = [];
    const livePromise = (async () => {
      for await (const ev of fake.emails.stream(
        { recipient: "support@acme.test" },
        { lastEventId: replayed[0]?.id, signal: ac.signal },
      )) {
        live.push(ev);
        ac.abort();
      }
    })();

    // Seed one non-matching and one matching email while stream is open
    fake.seedEmail({
      from: "bob@example.com",
      to: "other@acme.test",
      subject: "Ignored",
      text: "Other",
    });
    const second = fake.seedEmail({
      from: "carol@example.com",
      to: "support@acme.test",
      subject: "Second",
      text: "Second body",
    });

    await livePromise;
    expect(live).toHaveLength(1);
    expect(live[0]?.email.id).toBe(second.id);
    expect(live[0]?.email.readable?.text).toBe("Second body");

    // Pausing mid-stream terminates with 403 agent_paused
    const pausePromise = (async () => {
      for await (const _ev of fake.emails.stream()) {
        // waits until paused
      }
    })();
    fake.pause("maintenance");
    await expect(pausePromise).rejects.toMatchObject({
      status: 403,
      code: "agent_paused",
    });

    // Retiring fails stream open immediately with 403 agent_retired
    fake.retire();
    await expect(
      (async () => {
        for await (const _ev of fake.emails.stream()) {
          // unreachable
        }
      })(),
    ).rejects.toMatchObject({
      status: 403,
      code: "agent_retired",
    });
  });

  it("emits exactly the EmailStreamReadable fields for expand=readable", async () => {
    const fake = createFakePrimitiveClient();
    const text = "x".repeat(600);
    fake.seedEmail({
      from: "alice@example.com",
      to: "support@acme.test",
      subject: "Long",
      text,
    });

    const stream = fake.emails.stream({
      since: "start",
      expand: "readable",
      max_chars: 500,
    });
    const { value } = await stream.next();
    await stream.return();

    // Required<> makes a field added to or removed from the type fail here.
    const expected: Required<EmailStreamReadable> = {
      text: text.slice(0, 500),
      preheader: null,
      body_source: "text",
      body_chars: 600,
      truncated: true,
      quoted_chars_removed: 0,
      link_count: 0,
      image_count: 0,
    };
    expect(value?.email.readable).toStrictEqual(expected);
    expect(value?.email).not.toHaveProperty("body_text");
    expect(value?.email).not.toHaveProperty("body_incomplete");
  });

  it("streams seeded and live-arriving changes with expand=message and honors failNext, baseline since=start, and pause", async () => {
    const fake = createFakePrimitiveClient();
    const initialBaseline = await fake.changes.poll({ since: "start" });

    const seeded = fake.seedEmail({
      from: "alice@example.com",
      to: "support@acme.test",
      subject: "Ticket 1",
      text: "Help",
    });

    // failNext fault injection still emits closed status
    const faultStatuses: StreamStatus[] = [];
    fake.failNext("changes.stream");
    await expect(
      (async () => {
        for await (const _ev of fake.changes.stream(
          { since: "start" },
          { onStatus: (s) => faultStatuses.push(s) },
        )) {
          // unreachable
        }
      })(),
    ).rejects.toMatchObject({
      status: 503,
      code: "service_unavailable",
    });
    expect(faultStatuses).toEqual([{ type: "closed", cursor: null }]);

    // since: "start" establishes a baseline at the current head without replaying prior changes
    const baselineStatuses: StreamStatus[] = [];
    const baselineEvents: ChangeStreamEvent[] = [];
    for await (const ev of fake.changes.stream(
      { since: "start", expand: "message" },
      { reconnect: false, onStatus: (s) => baselineStatuses.push(s) },
    )) {
      baselineEvents.push(ev);
    }
    expect(baselineEvents).toEqual([]);
    expect(baselineStatuses).toEqual([
      { type: "ready", cursor: "fake-chg:1" },
      { type: "closed", cursor: "fake-chg:1" },
    ]);

    // Replay seeded change from prior baseline cursor with expand: "message"
    const replayed: ChangeStreamEvent[] = [];
    for await (const ev of fake.changes.stream(
      { since: initialBaseline.next_cursor, expand: "message" },
      { reconnect: false, lastEventId: "" },
    )) {
      replayed.push(ev);
    }
    expect(replayed).toHaveLength(1);
    expect(replayed[0]?.change.email_id).toBe(seeded.id);
    expect(replayed[0]?.change.message?.id).toBe(seeded.id);

    // Live-arriving change resumed from lastEventId
    const ac = new AbortController();
    const live: ChangeStreamEvent[] = [];
    const livePromise = (async () => {
      for await (const ev of fake.changes.stream(
        { expand: "message" },
        { lastEventId: replayed[0]?.cursor, signal: ac.signal },
      )) {
        live.push(ev);
        ac.abort();
      }
    })();

    const second = fake.seedEmail({
      from: "bob@example.com",
      to: "support@acme.test",
      subject: "Ticket 2",
      text: "Follow up",
    });

    await livePromise;
    expect(live).toHaveLength(1);
    expect(live[0]?.change.email_id).toBe(second.id);
    expect(live[0]?.change.message?.subject).toBe("Ticket 2");

    // Pausing throws 403 agent_paused
    fake.pause("stop");
    await expect(
      (async () => {
        for await (const _ev of fake.changes.stream()) {
          // unreachable
        }
      })(),
    ).rejects.toMatchObject({
      status: 403,
      code: "agent_paused",
    });
  });

  it("handles FakePrimitiveClient exact-timestamp cursor tie-breaking, pre-aborted signals, initial errors, empty lastEventId, and spam filter", async () => {
    const fake = createFakePrimitiveClient();
    const ts = "2026-12-08T10:00:00.000Z";
    const id1 = "00000000-0000-4000-8000-000000000001";
    const id2 = "00000000-0000-4000-8000-000000000003";
    const id3 = "00000000-0000-4000-8000-000000000005";

    fake.seedEmail({
      id: id1,
      from: "a@example.com",
      to: "support@acme.test",
      subject: "Tie 1",
      text: "One",
      receivedAt: ts,
    });
    fake.seedEmail({
      id: id2,
      from: "b@example.com",
      to: "support@acme.test",
      subject: "Tie 2",
      text: "Two",
      receivedAt: ts,
    });
    fake.seedEmail({
      id: id3,
      from: "spam@example.com",
      to: "support@acme.test",
      subject: "Spam",
      text: "Buy now",
      receivedAt: "2026-12-08T10:00:01.000Z",
      spamState: "spam",
      spamScore: 9.5,
    });

    // Tie-break on exact timestamp using a cursor ID between id1 and id2
    const tieBroken: EmailStreamEvent[] = [];
    for await (const ev of fake.emails.stream(
      { since: `${ts}|00000000-0000-4000-8000-000000000002`, spam: "include" },
      { reconnect: false },
    )) {
      tieBroken.push(ev);
    }
    expect(tieBroken.map((e) => e.email.id)).toEqual([id2, id3]);

    // Empty cursor UUID after "|" throws 400 invalid_cursor and still emits closed
    const badCursorStatuses: StreamStatus[] = [];
    await expect(
      (async () => {
        for await (const _ev of fake.emails.stream(
          { since: `${ts}|` },
          { reconnect: false, onStatus: (s) => badCursorStatuses.push(s) },
        )) {
          // unreachable
        }
      })(),
    ).rejects.toMatchObject({ status: 400, code: "invalid_cursor" });
    expect(badCursorStatuses).toEqual([{ type: "closed", cursor: null }]);

    // Empty lastEventId: "" falls back to query.since, and spam filter defaults to exclude
    const cleanOnly: EmailStreamEvent[] = [];
    for await (const ev of fake.emails.stream(
      { since: "start" },
      { lastEventId: "", reconnect: false },
    )) {
      cleanOnly.push(ev);
    }
    expect(cleanOnly.map((e) => e.email.id)).toEqual([id1, id2]);

    const spamOnly: EmailStreamEvent[] = [];
    for await (const ev of fake.emails.stream(
      { since: "start", spam: "only" },
      { reconnect: false },
    )) {
      spamOnly.push(ev);
    }
    expect(spamOnly.map((e) => e.email.id)).toEqual([id3]);

    // Pre-aborted signal skips connecting (no ready, does not consume fault) and emits closed
    fake.failNext("emails.stream");
    const preAbortedEmail = new AbortController();
    preAbortedEmail.abort();
    const abortedEmailStatuses: StreamStatus[] = [];
    for await (const _ev of fake.emails.stream(
      { since: "start" },
      {
        signal: preAbortedEmail.signal,
        onStatus: (s) => abortedEmailStatuses.push(s),
      },
    )) {
      // unreachable
    }
    expect(abortedEmailStatuses).toEqual([{ type: "closed", cursor: null }]);

    // Fault was NOT consumed by the pre-aborted stream, so the next call triggers it and emits closed
    const initialErrStatuses: StreamStatus[] = [];
    await expect(
      (async () => {
        for await (const _ev of fake.emails.stream(
          { since: "start" },
          { onStatus: (s) => initialErrStatuses.push(s) },
        )) {
          // unreachable
        }
      })(),
    ).rejects.toMatchObject({ status: 503, code: "service_unavailable" });
    expect(initialErrStatuses).toEqual([{ type: "closed", cursor: null }]);

    // Same pre-aborted guarantee on changes.stream
    const preAbortedChange = new AbortController();
    preAbortedChange.abort();
    const abortedChangeStatuses: StreamStatus[] = [];
    for await (const _ev of fake.changes.stream(
      { since: "start" },
      {
        signal: preAbortedChange.signal,
        onStatus: (s) => abortedChangeStatuses.push(s),
      },
    )) {
      // unreachable
    }
    expect(abortedChangeStatuses).toEqual([{ type: "closed", cursor: null }]);
  });
});
