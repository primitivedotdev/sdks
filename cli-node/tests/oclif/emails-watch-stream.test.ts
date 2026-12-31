import { resolve } from "node:path";
import { Errors } from "@oclif/core";
import { PrimitiveApiClient } from "@primitivedotdev/api-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createAuthenticatedCliApiClient: vi.fn(),
  resolveFocus: vi.fn(),
  searchEmails: vi.fn(),
  sleep: vi.fn(),
}));

vi.mock("@primitivedotdev/api-core", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@primitivedotdev/api-core")>();
  return {
    ...actual,
    searchEmails: mocks.searchEmails,
    operations: { ...actual.operations, searchEmails: mocks.searchEmails },
  };
});

vi.mock("../../src/oclif/api-client.js", () => ({
  createAuthenticatedCliApiClient: mocks.createAuthenticatedCliApiClient,
}));

vi.mock("../../src/oclif/focus.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../src/oclif/focus.js")>();
  return {
    ...actual,
    resolveFocus: mocks.resolveFocus,
  };
});

vi.mock("../../src/oclif/commands/emails-poll.js", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../src/oclif/commands/emails-poll.js")
  >()),
  sleep: mocks.sleep,
}));

import { NO_FOCUS } from "../../src/oclif/focus.js";
import { COMMANDS } from "../../src/oclif/index.js";
import { reexchangingFetch } from "../../src/oclif/user-grant.js";

const CLI_ROOT = resolve(import.meta.dirname, "../..");
const BASE_URL = "https://api.example.test/v1";

type Runnable = {
  run(argv: string[], options: { root: string }): Promise<unknown>;
};

const encoder = new TextEncoder();

function sseStreamResponse(
  chunks: string[],
  options: { keepOpen?: boolean } = {},
): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      if (!options.keepOpen) {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "text/event-stream; charset=utf-8" },
  });
}

function makeEmail(
  id: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    sender: "alice@example.com",
    recipient: "agent@example.com",
    subject: `hello ${id}`,
    received_at: "2026-11-11T12:00:05.000Z",
    created_at: "2026-11-11T12:00:05.000Z",
    status: "completed",
    domain: "example.com",
    webhook_attempt_count: 0,
    thread_id: "11111111-1111-4111-8111-111111111111",
    ...overrides,
  };
}

function setMockClient(
  fetchImpl: typeof fetch,
  options: { headers?: Record<string, string> } = {},
) {
  const apiClient = new PrimitiveApiClient({
    apiBaseUrl: BASE_URL,
    apiKey: "pk_test_123",
    headers: options.headers,
  });
  mocks.createAuthenticatedCliApiClient.mockResolvedValue({
    apiClient,
    auth: {
      apiBaseUrl: BASE_URL,
      apiKey: "pk_test_123",
      credentials: null,
      source: "flag-or-env",
    },
    baseUrlOverridden: false,
    fetch: fetchImpl,
  });
}

async function runWatch(argv: string[]) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const spies = [
    vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      stdout.push(String(chunk));
      return true;
    }),
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderr.push(String(chunk));
      return true;
    }),
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      stdout.push(`${args.map(String).join(" ")}\n`);
    }),
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      stderr.push(`${args.map(String).join(" ")}\n`);
    }),
  ];
  const previousExitCode = process.exitCode;
  process.exitCode = undefined;
  let thrown: unknown;
  try {
    await (COMMANDS["emails:watch"] as unknown as Runnable).run(argv, {
      root: CLI_ROOT,
    });
  } catch (error) {
    thrown = error;
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  const exitCode = process.exitCode;
  process.exitCode = previousExitCode;
  return {
    exitCode,
    stderr: stderr.join(""),
    stdout: stdout
      .join("")
      .split("\n")
      .filter((line) => line.trim() !== ""),
    thrown,
  };
}

function jsonError(status: number, code: string, message: string): Response {
  return Response.json(
    { success: false, error: { code, message } },
    { status },
  );
}

const UNAUTHORIZED_FRAME = `event: error\ndata: ${JSON.stringify({
  code: "unauthorized",
  message: "Credential is no longer valid",
  retryable: false,
})}\n\n`;

/**
 * A saved user login whose token is exchanged again on a 401. `respond`
 * answers each request the server sees.
 */
function setUserLoginClient(respond: (request: Request) => Response) {
  const requests: Request[] = [];
  const token = { current: "token-1" };
  const reexchange = vi.fn(async () => ({
    ok: true as const,
    token: "token-2",
  }));
  const fetchImpl = reexchangingFetch({
    base: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      requests.push(request);
      return respond(request);
    }) as typeof fetch,
    reexchange,
    token,
  });
  mocks.createAuthenticatedCliApiClient.mockResolvedValue({
    apiClient: new PrimitiveApiClient({
      apiBaseUrl: BASE_URL,
      auth: () => token.current,
      fetch: fetchImpl,
    }),
    auth: {
      apiBaseUrl: BASE_URL,
      apiKey: token.current,
      credentials: { auth_method: "user_grant" },
      source: "stored",
    },
    baseUrlOverridden: false,
    fetch: fetchImpl,
  });
  return { reexchange, requests };
}

const FOCUSED = {
  focused: [
    { id: "11111111-1111-4111-8111-111111111111", name: "a.example.com" },
  ],
  line: null,
  meta: null,
  params: { domain_ids: "11111111-1111-4111-8111-111111111111" },
  readable: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveFocus.mockResolvedValue(NO_FOCUS);
  mocks.sleep.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("emails watch SSE streaming", () => {
  it("streams ready and email.received events under --jsonl, dedupes ids, and stops at --number", async () => {
    const email1 = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", {
      readable: {
        text: "First body",
        preheader: null,
        body_source: "text",
        body_chars: 10,
        truncated: false,
        quoted_chars_removed: 0,
        link_count: 0,
        image_count: 0,
      },
    });
    const email2 = makeEmail("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    const email3 = makeEmail("cccccccc-cccc-4ccc-8ccc-cccccccccccc");

    const requests: Request[] = [];
    setMockClient(
      (async (input: RequestInfo | URL) => {
        const req = input instanceof Request ? input : new Request(input);
        requests.push(req);
        return sseStreamResponse(
          [
            `event: ready\ndata: ${JSON.stringify({ cursor: "2026-11-11T12:00:00.000Z|00000000-0000-0000-0000-000000000000" })}\n\n`,
            `event: email.received\nid: 2026-11-11T12:00:05.000Z|aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\ndata: ${JSON.stringify(email1)}\n\n`,
            // Duplicate of email1 should be skipped and not count toward --number
            `event: email.received\nid: 2026-11-11T12:00:05.000Z|aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\ndata: ${JSON.stringify(email1)}\n\n`,
            `event: email.received\nid: 2026-11-11T12:00:06.000Z|bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb\ndata: ${JSON.stringify(email2)}\n\n`,
            `event: email.received\nid: 2026-11-11T12:00:07.000Z|cccccccc-cccc-4ccc-8ccc-cccccccccccc\ndata: ${JSON.stringify(email3)}\n\n`,
          ],
          { keepOpen: true },
        );
      }) as typeof fetch,
      { headers: { "X-Primitive-Reason": "watch inbox" } },
    );

    const result = await runWatch(["--jsonl", "--number", "2"]);

    expect(result.thrown).toBeUndefined();
    expect(result.exitCode).toBeUndefined();
    expect(result.stdout).toHaveLength(2);
    expect(JSON.parse(result.stdout[0] ?? "")).toMatchObject({
      id: email1.id,
      readable: { text: "First body" },
    });
    expect(JSON.parse(result.stdout[1] ?? "")).toMatchObject({
      id: email2.id,
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.headers.get("accept")).toBe("text/event-stream");
    expect(requests[0]?.headers.get("authorization")).toBe(
      "Bearer pk_test_123",
    );
    expect(requests[0]?.headers.get("x-primitive-reason")).toBe("watch inbox");
    const url = new URL(requests[0]?.url ?? "");
    expect(url.pathname).toBe("/v1/emails/stream");
    expect(url.searchParams.get("since")).toBe("now");
    expect(mocks.searchEmails).not.toHaveBeenCalled();
  });

  it("prints a table header to stderr and formatted rows to stdout without --jsonl", async () => {
    const email1 = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", {
      subject: "Welcome aboard",
    });

    setMockClient((async () =>
      sseStreamResponse(
        [
          `event: ready\ndata: ${JSON.stringify({ cursor: null })}\n\n`,
          `event: email.received\nid: 2026-11-11T12:00:05.000Z|aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\ndata: ${JSON.stringify(email1)}\n\n`,
        ],
        { keepOpen: true },
      )) as typeof fetch);

    const result = await runWatch(["--number", "1"]);

    expect(result.thrown).toBeUndefined();
    expect(result.exitCode).toBeUndefined();
    expect(result.stderr).toContain("RECEIVED (UTC)");
    expect(result.stderr).toContain("SUBJECT");
    expect(result.stdout).toHaveLength(1);
    expect(result.stdout[0]).toContain("alice@example.com");
    expect(result.stdout[0]).toContain("Welcome aboard");
  });

  it("exits cleanly with code 0 when --seconds elapses on an open stream", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    let aborted = false;
    let notifyOpened: (() => void) | undefined;
    const streamOpened = new Promise<void>((resolve) => {
      notifyOpened = resolve;
    });

    setMockClient((async (input: RequestInfo | URL) => {
      const req = input instanceof Request ? input : new Request(input);
      req.signal.addEventListener("abort", () => {
        aborted = true;
      });
      notifyOpened?.();
      return sseStreamResponse(
        [`event: ready\ndata: ${JSON.stringify({ cursor: null })}\n\n`],
        { keepOpen: true },
      );
    }) as typeof fetch);

    const pending = runWatch(["--seconds", "1", "--jsonl"]);
    await streamOpened;
    await vi.advanceTimersByTimeAsync(1_000);
    const result = await pending;

    expect(aborted).toBe(true);
    expect(result.thrown).toBeUndefined();
    expect(result.exitCode).toBeUndefined();
    expect(result.stdout).toEqual([]);
  });

  it("builds SSE query parameters for recipient, domain-id, thread-id, expand, max-chars, spam, include-existing, and relative since", async () => {
    const email1 = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const capturedUrls: URL[] = [];

    setMockClient((async (input: RequestInfo | URL) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedUrls.push(new URL(req.url));
      return sseStreamResponse(
        [
          `event: email.received\nid: 2026-11-11T12:00:05.000Z|aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\ndata: ${JSON.stringify(email1)}\n\n`,
        ],
        { keepOpen: true },
      );
    }) as typeof fetch);

    const domainId = "22222222-2222-4222-8222-222222222222";
    const threadId = "33333333-3333-4333-8333-333333333333";

    const first = await runWatch([
      "--to",
      "exact@example.com",
      "--domain-id",
      domainId,
      "--thread-id",
      threadId,
      "--expand",
      "readable",
      "--max-chars",
      "4000",
      "--spam",
      "include",
      "--include-existing",
      "--number",
      "1",
      "--jsonl",
    ]);
    expect(first.thrown).toBeUndefined();
    expect(first.exitCode).toBeUndefined();
    expect(mocks.resolveFocus).toHaveBeenCalledWith(
      expect.objectContaining({
        explicitScope: true,
        conflictingFlag: "--domain-id",
      }),
    );

    const url1 = capturedUrls[0];
    expect(url1?.pathname).toBe("/v1/emails/stream");
    expect(url1?.searchParams.get("recipient")).toBe("exact@example.com");
    expect(url1?.searchParams.get("domain_ids")).toBe(domainId);
    expect(url1?.searchParams.get("thread_id")).toBe(threadId);
    expect(url1?.searchParams.get("expand")).toBe("readable");
    expect(url1?.searchParams.get("max_chars")).toBe("4000");
    expect(url1?.searchParams.get("spam")).toBe("include");
    expect(url1?.searchParams.get("since")).toBe("start");

    // Relative duration --since 30m converts to <iso>|00000000-0000-0000-0000-000000000000
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-11-11T12:00:00.000Z"));

    const second = await runWatch([
      "--since",
      "30m",
      "--number",
      "1",
      "--jsonl",
    ]);
    expect(second.thrown).toBeUndefined();
    expect(capturedUrls[1]?.searchParams.get("since")).toBe(
      "2026-11-11T11:30:00.000Z|00000000-0000-0000-0000-000000000000",
    );

    // Arrival cursor passes verbatim
    const cursor =
      "2026-11-11T11:45:00.000Z|44444444-4444-4444-8444-444444444444";
    const third = await runWatch([
      "--since",
      cursor,
      "--number",
      "1",
      "--jsonl",
    ]);
    expect(third.thrown).toBeUndefined();
    expect(capturedUrls[2]?.searchParams.get("since")).toBe(cursor);

    // --thread-id alone counts as explicitScope for resolveFocus
    mocks.resolveFocus.mockClear();
    const fourth = await runWatch([
      "--thread-id",
      threadId,
      "--number",
      "1",
      "--jsonl",
    ]);
    expect(fourth.thrown).toBeUndefined();
    expect(mocks.resolveFocus).toHaveBeenCalledWith(
      expect.objectContaining({
        explicitScope: true,
        conflictingFlag: undefined,
      }),
    );
  });

  it("maps focused domains into domain_ids on the SSE stream", async () => {
    const email1 = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const capturedUrls: URL[] = [];
    mocks.resolveFocus.mockResolvedValue({
      focused: [
        { id: "11111111-1111-4111-8111-111111111111", name: "a.example.com" },
        { id: "22222222-2222-4222-8222-222222222222", name: "b.example.com" },
      ],
      line: null,
      meta: null,
      params: {
        domain_ids:
          "11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222",
      },
      readable: null,
    });

    setMockClient((async (input: RequestInfo | URL) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedUrls.push(new URL(req.url));
      return sseStreamResponse(
        [
          `event: email.received\nid: 2026-11-11T12:00:05.000Z|aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\ndata: ${JSON.stringify(email1)}\n\n`,
        ],
        { keepOpen: true },
      );
    }) as typeof fetch);

    const result = await runWatch(["--number", "1", "--jsonl"]);
    expect(result.thrown).toBeUndefined();
    expect(capturedUrls[0]?.searchParams.get("domain_ids")).toBe(
      "11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222",
    );
  });

  it("falls back seamlessly to search polling when /v1/emails/stream returns 404", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: "not_found", message: "Route not found" },
          }),
          { status: 404, headers: { "content-type": "application/json" } },
        ),
    );
    setMockClient(fetchMock as unknown as typeof fetch);

    const email1 = makeEmail("dddddddd-dddd-4ddd-8ddd-dddddddddddd");
    mocks.searchEmails.mockResolvedValue({
      data: { success: true, data: [email1], meta: { cursor: null } },
    });

    const result = await runWatch([
      "--include-existing",
      "--number",
      "1",
      "--jsonl",
    ]);

    expect(result.thrown).toBeUndefined();
    expect(result.exitCode).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mocks.searchEmails).toHaveBeenCalledTimes(1);
    expect(result.stdout).toHaveLength(1);
    expect(JSON.parse(result.stdout[0] ?? "")).toMatchObject({
      id: email1.id,
    });
  });

  it("does not fall back to polling on 404 when stream-only flags were requested", async () => {
    setMockClient(
      (async () =>
        new Response(
          JSON.stringify({
            error: { code: "not_found", message: "Route not found" },
          }),
          { status: 404, headers: { "content-type": "application/json" } },
        )) as typeof fetch,
    );

    const result = await runWatch(["--expand", "readable", "--jsonl"]);

    expect(result.thrown).toBeUndefined();
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("not_found");
    expect(mocks.searchEmails).not.toHaveBeenCalled();
  });

  it("uses search polling directly for --poll and search-only flags without calling /v1/emails/stream", async () => {
    const fetchMock = vi.fn();
    setMockClient(fetchMock as unknown as typeof fetch);

    const email1 = makeEmail("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee");
    mocks.searchEmails.mockResolvedValue({
      data: { success: true, data: [email1], meta: { cursor: null } },
    });

    const cases = [
      ["--poll", "--number", "1", "--jsonl"],
      ["--q", "invoice", "--number", "1", "--jsonl"],
      ["--subject", "verify", "--number", "1", "--jsonl"],
      ["--to", "example.com", "--number", "1", "--jsonl"],
    ];

    for (const argv of cases) {
      mocks.searchEmails.mockClear();
      const result = await runWatch(argv);
      expect(result.thrown).toBeUndefined();
      expect(result.exitCode).toBeUndefined();
      expect(result.stdout).toHaveLength(1);
      expect(mocks.searchEmails).toHaveBeenCalledTimes(1);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects stream-only flags combined with --poll or search-only flags", async () => {
    const fetchMock = vi.fn();
    setMockClient(fetchMock as unknown as typeof fetch);

    const cases: Array<{ argv: string[]; expected: RegExp }> = [
      {
        argv: ["--expand", "readable", "--poll"],
        expected: /--expand.*--poll/i,
      },
      {
        argv: ["--expand", "full", "--subject", "verify"],
        expected: /--expand.*--subject/i,
      },
      {
        argv: [
          "--thread-id",
          "11111111-1111-4111-8111-111111111111",
          "--to",
          "example.com",
        ],
        expected: /--thread-id.*--to/i,
      },
      {
        argv: ["--max-chars", "2000", "--interval", "5"],
        expected: /--max-chars.*--interval/i,
      },
      {
        argv: ["--spam", "include", "--q", "invoice"],
        expected: /--spam.*--q/i,
      },
    ];

    for (const { argv, expected } of cases) {
      const result = await runWatch(argv);
      expect(result.thrown).toBeInstanceOf(Error);
      expect(String(result.thrown)).toMatch(expected);
    }

    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.searchEmails).not.toHaveBeenCalled();
  });

  it("sets exitCode 1 and surfaces hints on terminal in-stream agent_paused error", async () => {
    setMockClient((async () =>
      sseStreamResponse([
        `event: error\ndata: ${JSON.stringify({
          code: "agent_paused",
          message: "Agent identity is paused",
          retryable: false,
        })}\n\n`,
      ])) as typeof fetch);

    const result = await runWatch(["--jsonl"]);

    expect(result.thrown).toBeUndefined();
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("agent_paused");
    expect(result.stderr).toContain("Agent identity is paused");
    expect(result.stderr).toContain("Hint:");
  });

  it("sets exitCode 1 and surfaces hints on HTTP 401 unauthorized response", async () => {
    setMockClient(
      (async () =>
        new Response(
          JSON.stringify({
            error: {
              code: "unauthorized",
              message: "Invalid API key",
            },
          }),
          { status: 401, headers: { "content-type": "application/json" } },
        )) as typeof fetch,
    );

    const result = await runWatch(["--jsonl"]);

    expect(result.thrown).toBeUndefined();
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("unauthorized");
    expect(result.stderr).toContain("Invalid API key");
    expect(result.stderr).toContain("primitive signin");
  });

  it("rejects non-ISO --since arrival cursors cleanly with CLIError", async () => {
    const fetchMock = vi.fn();
    setMockClient(fetchMock as unknown as typeof fetch);

    const invalidValues = [
      "5|11111111-1111-4111-8111-111111111111",
      "Jan 1 2026|11111111-1111-4111-8111-111111111111",
    ];

    for (const value of invalidValues) {
      const result = await runWatch(["--since", value, "--jsonl"]);
      expect(result.thrown).toBeInstanceOf(Errors.CLIError);
      expect(String(result.thrown)).toContain("--since");
    }

    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.searchEmails).not.toHaveBeenCalled();
  });

  it("falls back to search polling for non-exact --to filters like @example.com and trims exact --to for SSE", async () => {
    const fetchMock = vi.fn();
    setMockClient(fetchMock as unknown as typeof fetch);

    const email1 = makeEmail("ffffffff-ffff-4fff-8fff-ffffffffffff");
    mocks.searchEmails.mockResolvedValue({
      data: { success: true, data: [email1], meta: { cursor: null } },
    });

    for (const toValue of [
      "@example.com",
      "alice@",
      "a@example.com,b@example.com",
    ]) {
      mocks.searchEmails.mockClear();
      const result = await runWatch([
        "--to",
        toValue,
        "--number",
        "1",
        "--jsonl",
      ]);
      expect(result.thrown).toBeUndefined();
      expect(result.exitCode).toBeUndefined();
      expect(mocks.searchEmails).toHaveBeenCalledTimes(1);
    }
    expect(fetchMock).not.toHaveBeenCalled();

    // Padded exact recipient is trimmed before sending to SSE
    const capturedUrls: URL[] = [];
    setMockClient((async (input: RequestInfo | URL) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedUrls.push(new URL(req.url));
      return sseStreamResponse(
        [
          `event: email.received\nid: 2026-11-11T12:00:05.000Z|ffffffff-ffff-4fff-8fff-ffffffffffff\ndata: ${JSON.stringify(email1)}\n\n`,
        ],
        { keepOpen: true },
      );
    }) as typeof fetch);

    const exactResult = await runWatch([
      "--to",
      "  exact@example.com  ",
      "--number",
      "1",
      "--jsonl",
    ]);
    expect(exactResult.thrown).toBeUndefined();
    expect(capturedUrls[0]?.searchParams.get("recipient")).toBe(
      "exact@example.com",
    );
  });

  it("rejects empty or non-UUID --thread-id with CLIError before any network call", async () => {
    const fetchMock = vi.fn();
    setMockClient(fetchMock as unknown as typeof fetch);

    for (const badThreadId of ["", "not-a-uuid"]) {
      const result = await runWatch(["--thread-id", badThreadId, "--jsonl"]);
      expect(result.thrown).toBeInstanceOf(Errors.CLIError);
      expect(String(result.thrown)).toContain("--thread-id must be a UUID");
    }

    expect(mocks.createAuthenticatedCliApiClient).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.searchEmails).not.toHaveBeenCalled();
  });

  it("writes a stderr reconnect notice on transient 503 and stays quiet on clean event: reconnect handoff", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const email1 = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");

    let transientCalls = 0;
    let notify503Done: (() => void) | undefined;
    const first503Done = new Promise<void>((resolve) => {
      notify503Done = resolve;
    });
    setMockClient((async () => {
      transientCalls += 1;
      if (transientCalls === 1) {
        queueMicrotask(() => notify503Done?.());
        return new Response(
          JSON.stringify({
            error: { code: "service_unavailable", message: "Try again" },
          }),
          { status: 503, headers: { "content-type": "application/json" } },
        );
      }
      return sseStreamResponse(
        [
          `event: email.received\nid: 2026-11-11T12:00:05.000Z|aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\ndata: ${JSON.stringify(email1)}\n\n`,
        ],
        { keepOpen: true },
      );
    }) as typeof fetch);

    const transientPending = runWatch(["--number", "1", "--jsonl"]);
    await first503Done;
    await vi.advanceTimersByTimeAsync(1_000);
    const transientResult = await transientPending;

    expect(transientResult.thrown).toBeUndefined();
    expect(transientResult.exitCode).toBeUndefined();
    expect(transientCalls).toBe(2);
    expect(transientResult.stderr).toContain(
      "Reconnecting stream (attempt 1)...",
    );
    expect(transientResult.stdout).toHaveLength(1);

    let handoffCalls = 0;
    setMockClient((async () => {
      handoffCalls += 1;
      if (handoffCalls === 1) {
        return sseStreamResponse([
          `event: reconnect\nretry: 0\ndata: ${JSON.stringify({ reason: "rollover" })}\n\n`,
        ]);
      }
      return sseStreamResponse(
        [
          `event: email.received\nid: 2026-11-11T12:00:05.000Z|aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\ndata: ${JSON.stringify(email1)}\n\n`,
        ],
        { keepOpen: true },
      );
    }) as typeof fetch);

    const handoffResult = await runWatch(["--number", "1", "--jsonl"]);

    expect(handoffResult.thrown).toBeUndefined();
    expect(handoffResult.exitCode).toBeUndefined();
    expect(handoffCalls).toBe(2);
    expect(handoffResult.stderr).not.toContain("Reconnecting stream");
    expect(handoffResult.stdout).toHaveLength(1);
  });

  it("defaults expand=summary in table mode when neither --jsonl nor --expand is set", async () => {
    const email1 = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const capturedUrls: URL[] = [];

    setMockClient((async (input: RequestInfo | URL) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedUrls.push(new URL(req.url));
      return sseStreamResponse(
        [
          `event: email.received\nid: 2026-11-11T12:00:05.000Z|aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\ndata: ${JSON.stringify(email1)}\n\n`,
        ],
        { keepOpen: true },
      );
    }) as typeof fetch);

    const tableResult = await runWatch(["--number", "1"]);
    expect(tableResult.thrown).toBeUndefined();
    expect(capturedUrls[0]?.searchParams.get("expand")).toBe("summary");

    const jsonlResult = await runWatch(["--number", "1", "--jsonl"]);
    expect(jsonlResult.thrown).toBeUndefined();
    expect(capturedUrls[1]?.searchParams.get("expand")).toBeNull();
  });

  it("removes SIGINT and SIGTERM listeners when watch exits", async () => {
    const email1 = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const beforeSigint = process.listenerCount("SIGINT");
    const beforeSigterm = process.listenerCount("SIGTERM");
    let sigintDuringStream = 0;
    let sigtermDuringStream = 0;

    setMockClient((async () => {
      sigintDuringStream = process.listenerCount("SIGINT");
      sigtermDuringStream = process.listenerCount("SIGTERM");
      return sseStreamResponse(
        [
          `event: email.received\nid: 2026-11-11T12:00:05.000Z|aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\ndata: ${JSON.stringify(email1)}\n\n`,
        ],
        { keepOpen: true },
      );
    }) as typeof fetch);

    const result = await runWatch(["--number", "1", "--jsonl"]);

    expect(result.thrown).toBeUndefined();
    expect(sigintDuringStream).toBe(beforeSigint + 1);
    expect(sigtermDuringStream).toBe(beforeSigterm + 1);
    expect(process.listenerCount("SIGINT")).toBe(beforeSigint);
    expect(process.listenerCount("SIGTERM")).toBe(beforeSigterm);
  });

  it("maps repeatable --domain-id flags into comma-joined domain_ids on SSE mode", async () => {
    const email1 = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const capturedUrls: URL[] = [];
    const domain1 = "11111111-1111-4111-8111-111111111111";
    const domain2 = "22222222-2222-4222-8222-222222222222";

    setMockClient((async (input: RequestInfo | URL) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedUrls.push(new URL(req.url));
      return sseStreamResponse(
        [
          `event: email.received\nid: 2026-11-11T12:00:05.000Z|aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\ndata: ${JSON.stringify(email1)}\n\n`,
        ],
        { keepOpen: true },
      );
    }) as typeof fetch);

    const result = await runWatch([
      "--domain-id",
      domain1,
      "--domain-id",
      domain2,
      "--number",
      "1",
      "--jsonl",
    ]);

    expect(result.thrown).toBeUndefined();
    expect(capturedUrls[0]?.searchParams.get("domain_ids")).toBe(
      `${domain1},${domain2}`,
    );
  });

  it("routes classifier and scope search-only flags to search polling and rejects SSE-only combinations", async () => {
    const fetchMock = vi.fn();
    setMockClient(fetchMock as unknown as typeof fetch);

    const email1 = makeEmail("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    mocks.searchEmails.mockResolvedValue({
      data: { success: true, data: [email1], meta: { cursor: null } },
    });

    const flagPairs: Array<[string, string]> = [
      ["--attachment", "invoice.pdf"],
      ["--doc-type", "invoice"],
      ["--intent", "payment"],
      ["--is-cold-outreach", "false"],
      ["--needs-reply", "true"],
      ["--scope", "mine"],
      ["--sender-relationship", "vendor"],
    ];

    for (const [flag, value] of flagPairs) {
      mocks.searchEmails.mockClear();
      const pollResult = await runWatch([
        flag,
        value,
        "--number",
        "1",
        "--jsonl",
      ]);
      expect(pollResult.thrown).toBeUndefined();
      expect(mocks.searchEmails).toHaveBeenCalledTimes(1);

      const conflictResult = await runWatch([
        flag,
        value,
        "--expand",
        "readable",
      ]);
      expect(conflictResult.thrown).toBeInstanceOf(Errors.CLIError);
      expect(String(conflictResult.thrown)).toContain(flag);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [400, "validation_error"],
    [405, "method_not_allowed"],
    [501, "not_implemented"],
  ])(
    "falls back to search polling when the stream request is refused with %i %s",
    async (status, code) => {
      const fetchMock = vi.fn(async () => jsonError(status, code, "refused"));
      setMockClient(fetchMock as unknown as typeof fetch);
      const email = makeEmail("dddddddd-dddd-4ddd-8ddd-dddddddddddd");
      mocks.searchEmails.mockResolvedValue({
        data: { success: true, data: [email], meta: { cursor: null } },
      });

      const result = await runWatch(["--number", "1", "--jsonl"]);

      expect(result.thrown).toBeUndefined();
      expect(result.exitCode).toBeUndefined();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(mocks.searchEmails).toHaveBeenCalledTimes(1);
      expect(JSON.parse(result.stdout[0] ?? "")).toMatchObject({
        id: email.id,
      });
    },
  );

  it.each(["invalid_cursor", "bad_request"])(
    "fails without polling on HTTP 400 %s",
    async (code) => {
      const fetchMock = vi.fn(async () => jsonError(400, code, "refused"));
      setMockClient(fetchMock as unknown as typeof fetch);

      const result = await runWatch(["--jsonl"]);

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(code);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(mocks.searchEmails).not.toHaveBeenCalled();
    },
  );

  it("does not fall back to polling once the stream has been ready", async () => {
    let calls = 0;
    setMockClient((async () => {
      calls += 1;
      return calls === 1
        ? sseStreamResponse([
            'event: ready\ndata: {"cursor":"c-0"}\n\n',
            "event: reconnect\nretry: 0\ndata: {}\n\n",
          ])
        : jsonError(400, "validation_error", "refused");
    }) as typeof fetch);

    const result = await runWatch(["--jsonl"]);

    expect(calls).toBe(2);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("validation_error");
    expect(mocks.searchEmails).not.toHaveBeenCalled();
  });

  it("renews an expired user login token by reopening from the last cursor", async () => {
    const email1 = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const email2 = makeEmail("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    const cursor1 = `2026-11-11T12:00:05.000Z|${email1.id}`;
    let served = 0;
    const { reexchange, requests } = setUserLoginClient((request) => {
      served += 1;
      if (served === 1)
        return sseStreamResponse([
          'event: ready\ndata: {"cursor":"c-0"}\n\n',
          `event: email.received\nid: ${cursor1}\ndata: ${JSON.stringify(email1)}\n\n`,
          UNAUTHORIZED_FRAME,
        ]);
      if (request.headers.get("authorization") !== "Bearer token-2")
        return jsonError(401, "unauthorized", "Token expired");
      return sseStreamResponse(
        [
          `event: ready\ndata: ${JSON.stringify({ cursor: cursor1 })}\n\n`,
          `event: email.received\nid: 2026-11-11T12:00:06.000Z|${email2.id}\ndata: ${JSON.stringify(email2)}\n\n`,
        ],
        { keepOpen: true },
      );
    });

    const result = await runWatch(["--number", "2", "--jsonl"]);

    expect(result.thrown).toBeUndefined();
    expect(result.exitCode).toBeUndefined();
    expect(result.stdout.map((line) => JSON.parse(line).id)).toEqual([
      email1.id,
      email2.id,
    ]);
    expect(result.stderr).not.toContain("unauthorized");
    expect(reexchange).toHaveBeenCalledTimes(1);
    expect(requests.map((r) => r.headers.get("authorization"))).toEqual([
      "Bearer token-1",
      "Bearer token-1",
      "Bearer token-2",
    ]);
    expect(requests.map((r) => r.headers.get("last-event-id"))).toEqual([
      null,
      cursor1,
      cursor1,
    ]);
  });

  it("allows another reopen once the reopened stream has been ready", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const email = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const { requests } = setUserLoginClient(() => {
      // Each token lasts an hour.
      vi.setSystemTime(Date.now() + 3_600_000);
      return sseStreamResponse(
        requests.length < 3
          ? ['event: ready\ndata: {"cursor":"c-0"}\n\n', UNAUTHORIZED_FRAME]
          : [
              `event: email.received\nid: c-1\ndata: ${JSON.stringify(email)}\n\n`,
            ],
        { keepOpen: true },
      );
    });

    const result = await runWatch(["--number", "1", "--jsonl"]);

    expect(result.exitCode).toBeUndefined();
    expect(requests).toHaveLength(3);
    expect(result.stdout).toHaveLength(1);
  });

  it.each([
    [
      "an in-stream error",
      () => sseStreamResponse([UNAUTHORIZED_FRAME]),
      // The reopened request itself was accepted.
      2,
    ],
    [
      "HTTP 401",
      () => jsonError(401, "unauthorized", "Credential is no longer valid"),
      // The reopened request, and its one retry with the exchanged token.
      3,
    ],
  ])(
    "exits 1 when the reopened stream is refused with %s before ready",
    async (_name, refuse, expectedRequests) => {
      let served = 0;
      const { requests } = setUserLoginClient(() => {
        served += 1;
        return served === 1
          ? sseStreamResponse([
              'event: ready\ndata: {"cursor":"c-0"}\n\n',
              UNAUTHORIZED_FRAME,
            ])
          : refuse();
      });

      const result = await runWatch(["--jsonl"]);

      expect(result.thrown).toBeUndefined();
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("unauthorized");
      expect(requests).toHaveLength(expectedRequests);
    },
  );

  it("does not reopen on an in-stream unauthorized error with an API key", async () => {
    const fetchMock = vi.fn(async () =>
      sseStreamResponse([
        'event: ready\ndata: {"cursor":"c-0"}\n\n',
        UNAUTHORIZED_FRAME,
      ]),
    );
    setMockClient(fetchMock as unknown as typeof fetch);

    const result = await runWatch(["--jsonl"]);

    expect(result.exitCode).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("notes a reconnect on stderr when the stream ends without a handoff", async () => {
    const email = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    let calls = 0;
    setMockClient((async () => {
      calls += 1;
      return calls === 1
        ? sseStreamResponse(['event: ready\ndata: {"cursor":"c-0"}\n\n'])
        : sseStreamResponse(
            [
              `event: email.received\nid: c-1\ndata: ${JSON.stringify(email)}\n\n`,
            ],
            { keepOpen: true },
          );
    }) as typeof fetch);

    const result = await runWatch(["--number", "1", "--jsonl"]);

    expect(calls).toBe(2);
    expect(result.stderr).toContain("Reconnecting stream (attempt 1)...");
    expect(result.stdout).toHaveLength(1);
    expect(JSON.parse(result.stdout[0] ?? "")).toMatchObject({ id: email.id });
  });

  it("includes spam by default, as search polling does, and honors --spam", async () => {
    const email = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const spam: Array<string | null> = [];
    setMockClient((async (input: RequestInfo | URL) => {
      spam.push(new URL(new Request(input).url).searchParams.get("spam"));
      return sseStreamResponse(
        [`event: email.received\nid: c-1\ndata: ${JSON.stringify(email)}\n\n`],
        { keepOpen: true },
      );
    }) as typeof fetch);
    mocks.searchEmails.mockResolvedValue({
      data: { success: true, data: [email], meta: { cursor: null } },
    });

    await runWatch(["--number", "1", "--jsonl"]);
    await runWatch(["--spam", "exclude", "--number", "1", "--jsonl"]);
    await runWatch(["--spam", "only", "--number", "1", "--jsonl"]);
    expect(spam).toEqual(["include", "exclude", "only"]);

    // Polling sends no spam filter, and search returns spam without one.
    await runWatch(["--poll", "--number", "1", "--jsonl"]);
    const query = mocks.searchEmails.mock.calls[0]?.[0].query;
    expect(Object.keys(query).filter((key) => key.includes("spam"))).toEqual(
      [],
    );
  });

  describe("with a domain focus", () => {
    beforeEach(() => {
      vi.useFakeTimers({
        toFake: [
          "setTimeout",
          "clearTimeout",
          "setInterval",
          "clearInterval",
          "Date",
        ],
      });
      mocks.resolveFocus.mockResolvedValue(FOCUSED);
      mocks.searchEmails.mockResolvedValue({
        data: { success: true, data: [], meta: { cursor: null, total: 3 } },
      });
    });

    /** An open stream, and the means to send on it once it is connected. */
    function openStream() {
      let send: (chunk: string) => void = () => {};
      let notifyOpened: () => void = () => {};
      const opened = new Promise<void>((resolve) => {
        notifyOpened = resolve;
      });
      setMockClient((async () => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            send = (chunk) => controller.enqueue(encoder.encode(chunk));
            send('event: ready\ndata: {"cursor":"c-0"}\n\n');
          },
        });
        notifyOpened();
        return new Response(body, {
          headers: { "content-type": "text/event-stream" },
        });
      }) as typeof fetch);
      return { opened, send: (chunk: string) => send(chunk) };
    }

    it("notes matching mail on other domains once while nothing has arrived", async () => {
      const { opened } = openStream();
      const pending = runWatch(["--seconds", "200", "--jsonl"]);
      await opened;
      await vi.advanceTimersByTimeAsync(59_000);
      expect(mocks.searchEmails).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(141_000);
      const result = await pending;

      expect(result.thrown).toBeUndefined();
      expect(result.exitCode).toBeUndefined();
      expect(
        result.stderr.match(/3 matching emails on other domains/g),
      ).toHaveLength(1);
      expect(result.stdout).toEqual([]);
      expect(mocks.searchEmails).toHaveBeenCalledTimes(1);
      expect(mocks.searchEmails.mock.calls[0]?.[0].query).not.toHaveProperty(
        "domain_ids",
      );
      expect(vi.getTimerCount()).toBe(0);
    });

    it("stops checking other domains once an email is printed", async () => {
      const email = makeEmail("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
      const { opened, send } = openStream();
      const pending = runWatch(["--seconds", "200", "--jsonl"]);
      await opened;
      send(
        `event: email.received\nid: c-1\ndata: ${JSON.stringify(email)}\n\n`,
      );
      await vi.advanceTimersByTimeAsync(200_000);
      const result = await pending;

      expect(result.stdout).toHaveLength(1);
      expect(result.stderr).not.toContain("other domains");
      expect(mocks.searchEmails).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("skips other-domain checks when watching a specific thread", async () => {
      const { opened } = openStream();
      const pending = runWatch([
        "--thread-id",
        "11111111-1111-4111-8111-111111111111",
        "--seconds",
        "200",
        "--jsonl",
      ]);
      await opened;
      await vi.advanceTimersByTimeAsync(200_000);
      const result = await pending;

      expect(result.thrown).toBeUndefined();
      expect(result.stderr).not.toContain("other domains");
      expect(mocks.searchEmails).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
