import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { SendMailResult } from "@primitivedotdev/api-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createAuthenticatedCliApiClient: vi.fn(),
  forwardEmail: vi.fn(),
  forwardSentEmail: vi.fn(),
  resolveLatestInboundInThread: vi.fn(),
}));

vi.mock("@primitivedotdev/api-core", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@primitivedotdev/api-core")>();
  return {
    ...actual,
    forwardEmail: mocks.forwardEmail,
    forwardSentEmail: mocks.forwardSentEmail,
  };
});

vi.mock("../../src/oclif/api-client.js", () => ({
  createAuthenticatedCliApiClient: mocks.createAuthenticatedCliApiClient,
}));

vi.mock("../../src/oclif/thread-latest-inbound.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../src/oclif/thread-latest-inbound.js")
    >();
  return {
    ...actual,
    resolveLatestInboundInThread: mocks.resolveLatestInboundInThread,
  };
});

import type ForwardCommandClass from "../../src/oclif/commands/forward.js";
import { COMMANDS } from "../../src/oclif/index.js";
import { ThreadResolutionError } from "../../src/oclif/thread-latest-inbound.js";

const ForwardCommand = COMMANDS.forward as typeof ForwardCommandClass;

const CLI_ROOT = resolve(import.meta.dirname, "../..");
let tempDir: string;

function sendResult(overrides: Partial<SendMailResult> = {}): SendMailResult {
  return {
    accepted: ["ops@example.com"],
    client_idempotency_key: "forward-test",
    content_hash: "sha256:test",
    delivery_status: "delivered",
    from: "support@example.com",
    id: "sent-forward-1",
    idempotent_replay: false,
    queue_id: "queue-1",
    rejected: [],
    request_id: "req-1",
    status: "delivered",
    ...overrides,
  };
}

async function runForwardCommand(argv: string[]): Promise<{
  error?: unknown;
  exitCode: NodeJS.Process["exitCode"];
  stderr: string;
  stdout: string;
}> {
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  const previousExitCode = process.exitCode;
  process.exitCode = undefined;
  const logSpy = vi.spyOn(console, "log").mockImplementation((message = "") => {
    stdoutChunks.push(`${String(message)}\n`);
  });
  const stderrSpy = vi
    .spyOn(process.stderr, "write")
    .mockImplementation((chunk) => {
      stderrChunks.push(String(chunk));
      return true;
    });

  try {
    await ForwardCommand.run(argv, { root: CLI_ROOT });
    return {
      exitCode: process.exitCode,
      stderr: stderrChunks.join(""),
      stdout: stdoutChunks.join(""),
    };
  } catch (error) {
    return {
      error,
      exitCode: process.exitCode,
      stderr: stderrChunks.join(""),
      stdout: stdoutChunks.join(""),
    };
  } finally {
    logSpy.mockRestore();
    stderrSpy.mockRestore();
    process.exitCode = previousExitCode;
  }
}

describe("forward command", () => {
  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "primitive-forward-"));
    vi.clearAllMocks();
    mocks.createAuthenticatedCliApiClient.mockResolvedValue({
      apiClient: { client: { host: "api" } },
      auth: { kind: "api-key" },
      baseUrlOverridden: false,
    });
    mocks.forwardEmail.mockResolvedValue({
      data: { data: sendResult() },
      response: new Response(null, { status: 200 }),
    });
    mocks.forwardSentEmail.mockResolvedValue({
      data: { data: sendResult({ id: "sent-forward-2" }) },
      response: new Response(null, { status: 200 }),
    });
  });

  afterEach(() => {
    process.exitCode = undefined;
    rmSync(tempDir, { force: true, recursive: true });
  });

  it("forwards an inbound email with no introductory note (default carries attachments)", async () => {
    const result = await runForwardCommand([
      "--id",
      "email-1",
      "--to",
      "ops@example.com",
    ]);

    expect(result.error).toBeUndefined();
    expect(result.exitCode).toBeUndefined();
    expect(mocks.forwardEmail).toHaveBeenCalledTimes(1);
    expect(mocks.forwardSentEmail).not.toHaveBeenCalled();
    expect(mocks.forwardEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          to: "ops@example.com",
        },
        client: { host: "api" },
        headers: expect.objectContaining({
          "Idempotency-Key": expect.stringMatching(/^primitive-forward-/),
        }),
        path: { id: "email-1" },
        responseStyle: "fields",
      }),
    );
    expect(result.stdout).toContain('"id": "sent-forward-1"');
    expect(result.stderr).toContain("Forward sent");
  });

  it("forwards an inbound email with multiple recipients, note, extra attachments, headers, and --no-include-attachments", async () => {
    const extraFile = join(tempDir, "notes.txt");
    writeFileSync(extraFile, "extra");

    const result = await runForwardCommand([
      "--id",
      "email-2",
      "--to",
      "ops@example.com",
      "--to",
      "oncall@example.com",
      "--cc",
      "lead@example.com",
      "--bcc",
      "audit@example.com",
      "--reply-to",
      "support@example.com",
      "--from",
      "triage@example.com",
      "--subject",
      "Fwd: Escalation",
      "--body",
      "Please take a look.",
      "--html",
      "<p>Please take a look.</p>",
      "--no-include-attachments",
      "--attachment",
      extraFile,
      "--header",
      "X-Ticket: T-42",
      "--wait",
      "--wait-timeout-ms",
      "12000",
      "--idempotency-key",
      "fwd-explicit-1",
    ]);

    expect(result.error).toBeUndefined();
    expect(result.exitCode).toBeUndefined();
    expect(mocks.forwardEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          attachments: [
            {
              content_base64: "ZXh0cmE=",
              filename: "notes.txt",
            },
          ],
          bcc: "audit@example.com",
          body_html: "<p>Please take a look.</p>",
          body_text: "Please take a look.",
          cc: "lead@example.com",
          from: "triage@example.com",
          headers: { "X-Ticket": "T-42" },
          include_attachments: false,
          reply_to: "support@example.com",
          subject: "Fwd: Escalation",
          to: ["ops@example.com", "oncall@example.com"],
          wait: true,
          wait_timeout_ms: 12000,
        },
        headers: { "Idempotency-Key": "fwd-explicit-1" },
        path: { id: "email-2" },
      }),
    );
  });

  it("forwards a sent email via --sent-id", async () => {
    const result = await runForwardCommand([
      "--sent-id",
      "sent-99",
      "--to",
      "legal@example.com",
      "--body",
      "Looping legal in.",
      "--json",
    ]);

    expect(result.error).toBeUndefined();
    expect(result.exitCode).toBeUndefined();
    expect(mocks.forwardSentEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          body_text: "Looping legal in.",
          to: "legal@example.com",
        },
        path: { id: "sent-99" },
      }),
    );
    expect(mocks.forwardEmail).not.toHaveBeenCalled();
    expect(result.stderr).toBe("");
    const envelope = JSON.parse(result.stdout);
    expect(envelope.outcome).toBe("sent");
    expect(envelope.forwarded_sent_email_id).toBe("sent-99");
    expect(envelope.sent_email_id).toBe("sent-forward-2");
  });

  it("resolves --thread to the newest inbound email and forwards it", async () => {
    mocks.resolveLatestInboundInThread.mockResolvedValue({
      emailId: "email-latest-7",
      receivedAt: "2026-01-01T00:00:00.000Z",
    });

    const result = await runForwardCommand([
      "--thread",
      "thread-5",
      "--to",
      "ops@example.com",
      "--json",
    ]);

    expect(result.error).toBeUndefined();
    expect(mocks.resolveLatestInboundInThread).toHaveBeenCalledWith({
      client: { host: "api" },
      threadId: "thread-5",
    });
    expect(mocks.forwardEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        path: { id: "email-latest-7" },
      }),
    );
    const envelope = JSON.parse(result.stdout);
    expect(envelope.forwarded_email_id).toBe("email-latest-7");
    expect(envelope.thread_id).toBe("thread-5");
  });

  it("surfaces a clean CLIError when --thread has no inbound message", async () => {
    mocks.resolveLatestInboundInThread.mockRejectedValue(
      new ThreadResolutionError("No inbound emails in thread thread-empty."),
    );

    const result = await runForwardCommand([
      "--thread",
      "thread-empty",
      "--to",
      "ops@example.com",
    ]);

    expect(result.error).toBeDefined();
    expect(String(result.error)).toContain("No inbound emails in thread");
    expect(mocks.forwardEmail).not.toHaveBeenCalled();
  });

  it("reports API denial (e.g. 403 send restriction) with non-zero exit code and JSON envelope", async () => {
    mocks.forwardEmail.mockResolvedValue({
      error: {
        error: {
          code: "forbidden",
          message: "API key does not have mail:send permission",
        },
        success: false,
      },
      response: new Response(null, { status: 403 }),
    });

    const result = await runForwardCommand([
      "--id",
      "email-1",
      "--to",
      "outside@example.com",
      "--json",
    ]);

    expect(result.error).toBeUndefined();
    expect(result.exitCode).toBeGreaterThan(0);
    expect(result.stderr).toBe("");
    const envelope = JSON.parse(result.stdout);
    expect(envelope.outcome).toBe("not_sent");
    expect(envelope.forwarded_email_id).toBe("email-1");
    expect(envelope.http_status).toBe(403);
  });

  it("rejects explicit --include-attachments with --scheduled-at and accepts --no-include-attachments", async () => {
    const scheduledAt = "2100-01-02T03:04:05.000Z";
    const rejected = await runForwardCommand([
      "--id",
      "email-1",
      "--to",
      "ops@example.com",
      "--include-attachments",
      "--scheduled-at",
      scheduledAt,
    ]);
    expect(rejected.error).toBeDefined();
    expect(String(rejected.error)).toContain("--include-attachments");
    expect(mocks.forwardEmail).not.toHaveBeenCalled();

    mocks.forwardEmail.mockResolvedValue({
      data: {
        data: sendResult({
          delivery_status: undefined,
          queue_id: null,
          scheduled_at: scheduledAt,
          status: "scheduled",
        }),
      },
      response: new Response(null, { status: 200 }),
    });

    const result = await runForwardCommand([
      "--id",
      "email-1",
      "--to",
      "ops@example.com",
      "--no-include-attachments",
      "--scheduled-at",
      scheduledAt,
    ]);

    expect(result.error).toBeUndefined();
    expect(result.exitCode).toBeUndefined();
    expect(mocks.forwardEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          include_attachments: false,
          scheduled_at: scheduledAt,
          to: "ops@example.com",
        },
      }),
    );
  });

  it("accepts --text as an alias for --body", async () => {
    const result = await runForwardCommand([
      "--id",
      "email-1",
      "--to",
      "ops@example.com",
      "--text",
      "Alias note",
    ]);
    expect(result.error).toBeUndefined();
    expect(result.exitCode).toBeUndefined();
    expect(mocks.forwardEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          body_text: "Alias note",
          to: "ops@example.com",
        },
      }),
    );
  });

  it("accepts empty --body string as an optional note without failing", async () => {
    const result = await runForwardCommand([
      "--id",
      "email-1",
      "--to",
      "ops@example.com",
      "--body",
      "",
    ]);
    expect(result.error).toBeUndefined();
    expect(result.exitCode).toBeUndefined();
    expect(mocks.forwardEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { to: "ops@example.com" },
      }),
    );
  });

  it("classifies pre-send 503 email_not_ready and 409 attachment_changed as not_sent (exit 1)", async () => {
    mocks.forwardEmail.mockResolvedValueOnce({
      error: {
        error: {
          code: "email_not_ready",
          message: "Email content is still being processed.",
        },
        success: false,
      },
      response: new Response(null, { status: 503 }),
    });
    const r503 = await runForwardCommand([
      "--id",
      "email-1",
      "--to",
      "ops@example.com",
      "--json",
    ]);
    expect(r503.exitCode).toBe(1);
    expect(r503.stderr).toBe("");
    expect(JSON.parse(r503.stdout).outcome).toBe("not_sent");

    mocks.forwardEmail.mockResolvedValueOnce({
      error: {
        error: {
          code: "attachment_changed",
          message: "Attachment metadata changed.",
        },
        success: false,
      },
      response: new Response(null, { status: 409 }),
    });
    const r409 = await runForwardCommand([
      "--id",
      "email-1",
      "--to",
      "ops@example.com",
      "--json",
    ]);
    expect(r409.exitCode).toBe(1);
    expect(r409.stderr).toBe("");
    expect(JSON.parse(r409.stdout).outcome).toBe("not_sent");
  });

  it("rejects invoking without one of --id, --sent-id, or --thread", async () => {
    const result = await runForwardCommand(["--to", "ops@example.com"]);
    expect(result.error).toBeDefined();
    expect(mocks.forwardEmail).not.toHaveBeenCalled();
  });

  it("derives distinct idempotency keys for inbound vs sent forwards with the same target id", async () => {
    await runForwardCommand(["--id", "same-id", "--to", "ops@example.com"]);
    await runForwardCommand([
      "--sent-id",
      "same-id",
      "--to",
      "ops@example.com",
    ]);

    const inboundKey =
      mocks.forwardEmail.mock.calls[0]?.[0]?.headers?.["Idempotency-Key"];
    const sentKey =
      mocks.forwardSentEmail.mock.calls[0]?.[0]?.headers?.["Idempotency-Key"];
    expect(inboundKey).toMatch(/^primitive-forward-/);
    expect(sentKey).toMatch(/^primitive-forward-/);
    expect(inboundKey).not.toBe(sentKey);
  });

  it("sends --tag and --unsubscribe-* values and hashes them into the idempotency key", async () => {
    const base = ["--id", "email-1", "--to", "ops@example.com"];
    const url = "https://example.com/unsubscribe";
    const mailto = "unsubscribe@example.com";
    const withUrl = ["--unsubscribe-url", url];
    const variants = [
      { argv: [], expected: {} },
      {
        argv: ["--tag", "campaign=q4", "--tag", "note=a=b"],
        expected: {
          tags: [
            { name: "campaign", value: "q4" },
            { name: "note", value: "a=b" },
          ],
        },
      },
      { argv: withUrl, expected: { unsubscribe: { url } } },
      {
        argv: [...withUrl, "--unsubscribe-mailto", mailto],
        expected: { unsubscribe: { url, mailto } },
      },
      {
        argv: [...withUrl, "--unsubscribe-one-click"],
        expected: { unsubscribe: { url, one_click: true } },
      },
      {
        argv: [...withUrl, "--no-unsubscribe-one-click"],
        expected: { unsubscribe: { url, one_click: false } },
      },
    ];

    // The derived key includes a time window, so hold the clock still.
    const now = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    try {
      for (const { argv, expected } of variants) {
        const result = await runForwardCommand([...base, ...argv]);
        expect(result.error).toBeUndefined();
        expect(mocks.forwardEmail.mock.lastCall?.[0].body).toEqual({
          to: "ops@example.com",
          ...expected,
        });
      }
    } finally {
      now.mockRestore();
    }
    const keys = mocks.forwardEmail.mock.calls.map(
      ([request]) => request.headers["Idempotency-Key"],
    );
    expect(new Set(keys).size).toBe(variants.length);
  });

  it.each([
    {
      argv: ["--tag", "campaign"],
      message: 'Invalid --tag "campaign". Expected key=value.',
    },
    {
      argv: ["--tag", "=q4"],
      message: 'Invalid --tag "=q4". Expected key=value.',
    },
    {
      argv: ["--unsubscribe-mailto", "unsubscribe@example.com"],
      message: "--unsubscribe-mailto requires --unsubscribe-url.",
    },
    {
      argv: ["--unsubscribe-one-click"],
      message: "--unsubscribe-one-click requires --unsubscribe-url.",
    },
    {
      argv: ["--no-unsubscribe-one-click"],
      message: "--unsubscribe-one-click requires --unsubscribe-url.",
    },
  ])("rejects invalid flags $argv", async ({ argv, message }) => {
    const result = await runForwardCommand([
      "--id",
      "email-1",
      "--to",
      "ops@example.com",
      ...argv,
    ]);
    expect(String(result.error)).toContain(message);
    expect(mocks.forwardEmail).not.toHaveBeenCalled();
  });

  it("derives the same idempotency key whether --include-attachments is omitted or explicit", async () => {
    const base = ["--id", "email-1", "--to", "ops@example.com"];
    const now = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    try {
      await runForwardCommand(base);
      await runForwardCommand([...base, "--include-attachments"]);
      await runForwardCommand([...base, "--no-include-attachments"]);
    } finally {
      now.mockRestore();
    }

    const [omitted, included, excluded] = mocks.forwardEmail.mock.calls.map(
      ([request]) => request.headers["Idempotency-Key"],
    );
    expect(omitted).toMatch(/^primitive-forward-/);
    expect(included).toBe(omitted);
    expect(excluded).not.toBe(omitted);
  });
});
