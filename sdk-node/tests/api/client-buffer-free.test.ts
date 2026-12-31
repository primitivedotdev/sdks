import { describe, expect, it, vi } from "vitest";
import {
  isTrustedSender,
  normalizeReceivedEmail,
} from "../../src/api/index.js";
import { PrimitiveClient } from "../../src/client/index.js";
import {
  parseFromHeader,
  parseFromHeaderLoose,
} from "../../src/parser/address-parser.js";

// Edge runtimes (Cloudflare Workers, Deno, browsers) have no `Buffer` global.
// These tests remove it for the duration of each call so any lingering
// `Buffer.from(...)` in the /client send paths surfaces as a ReferenceError.

const SEND_RESULT = {
  id: "sent-123",
  status: "submitted_to_agent",
  from: "agent@example.com",
  queue_id: "qid-123",
  accepted: ["alice@example.com"],
  rejected: [],
  client_idempotency_key: "idem-123",
  request_id: "req-123",
  content_hash: "hash-123",
  idempotent_replay: false,
} as const;

function jsonOk(data: unknown): Response {
  return new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

const REAL_BUFFER = globalThis.Buffer;

async function withRealBuffer<T>(fn: () => Promise<T>): Promise<T> {
  const previous = globalThis.Buffer;
  globalThis.Buffer = REAL_BUFFER;
  try {
    return await fn();
  } finally {
    globalThis.Buffer = previous;
  }
}

// Node's bundled undici implements Request/Response on top of the `Buffer`
// global (body extraction and body reads), whereas the native Workers
// implementations do not. These stand-ins hand the real Buffer to the
// platform internals only, so SDK code keeps running without it.
function edgeBodyClass<C extends typeof Request | typeof Response>(Base: C): C {
  const Native = Base as unknown as new (a?: unknown, b?: unknown) => Body;
  class EdgeBody extends Native {
    constructor(a?: unknown, b?: unknown) {
      const previous = globalThis.Buffer;
      globalThis.Buffer = REAL_BUFFER;
      try {
        super(a, b);
      } finally {
        globalThis.Buffer = previous;
      }
    }
    override json(): Promise<unknown> {
      return withRealBuffer(() => super.json());
    }
    override text(): Promise<string> {
      return withRealBuffer(() => super.text());
    }
    override arrayBuffer(): Promise<ArrayBuffer> {
      return withRealBuffer(() => super.arrayBuffer());
    }
  }
  return EdgeBody as unknown as C;
}

async function withoutBuffer<T>(fn: () => Promise<T>): Promise<T> {
  const originalRequest = globalThis.Request;
  const originalResponse = globalThis.Response;
  globalThis.Request = edgeBodyClass(originalRequest);
  globalThis.Response = edgeBodyClass(originalResponse);
  // Assigning undefined (rather than deleting) mirrors a runtime where the
  // global is simply absent from the environment.
  (globalThis as { Buffer?: unknown }).Buffer = undefined;
  try {
    return await fn();
  } finally {
    globalThis.Buffer = REAL_BUFFER;
    globalThis.Request = originalRequest;
    globalThis.Response = originalResponse;
  }
}

function captureClient(): {
  client: PrimitiveClient;
  bodies: Record<string, unknown>[];
} {
  const bodies: Record<string, unknown>[] = [];
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    bodies.push((await (input as Request).json()) as Record<string, unknown>);
    return jsonOk(SEND_RESULT);
  }) as typeof fetch;
  const client = new PrimitiveClient({
    apiKey: "prim_test",
    apiBaseUrl: "https://api.example.test/v1",
    fetch: fetchMock,
  });
  return { client, bodies };
}

const BASE = {
  from: "a@example.com",
  to: "b@example.com",
  subject: "Hi",
  bodyText: "x",
} as const;

describe("@primitivedotdev/sdk/client without a Buffer global", () => {
  it("send({ payloadAttachments }) encodes the hex CEK as base64url", async () => {
    const { client, bodies } = captureClient();
    await withoutBuffer(() =>
      client.send({
        ...BASE,
        payloadAttachments: [
          {
            root: "a".repeat(64),
            filename: "big.bin",
            // 0xfb 0xff 0xbf exercises the '-' and '_' base64url alphabet.
            cek: "fbffbfdeadbeef",
          },
        ],
      }),
    );
    expect(globalThis.Buffer).toBeDefined();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.payload_attachments).toEqual([
      { root: "a".repeat(64), filename: "big.bin", cek: "-_-_3q2-7w" },
    ]);
  });

  it("sendAttachment({ attachment: { content } }) encodes bytes as base64", async () => {
    const { client, bodies } = captureClient();
    await withoutBuffer(() =>
      client.sendAttachment({
        ...BASE,
        attachment: {
          filename: "note.bin",
          content: new Uint8Array([0xfb, 0xff, 0xbf, 0x68, 0x69]),
        },
      }),
    );
    expect(bodies[0]?.attachments).toEqual([
      { filename: "note.bin", content_base64: "+/+/aGk=" },
    ]);
  });

  it("sendAttachment encodes content larger than one encoding window", async () => {
    // Several 32 KiB windows plus a remainder, so chunk boundaries and the
    // final padding are both covered. Expected value is computed while
    // Buffer is still present, then the send runs without it.
    const content = new Uint8Array(3 * 0x8000 + 7);
    for (let i = 0; i < content.length; i++) content[i] = (i * 31 + 7) & 0xff;
    const expected = Buffer.from(content).toString("base64");

    const { client, bodies } = captureClient();
    await withoutBuffer(() =>
      client.sendAttachment({
        ...BASE,
        attachment: { filename: "large.bin", content },
      }),
    );
    expect(bodies[0]?.attachments).toEqual([
      { filename: "large.bin", content_base64: expected },
    ]);
  });

  it("rejects a malformed hex CEK with a TypeError instead of a ReferenceError", async () => {
    const { client } = captureClient();
    await expect(
      withoutBuffer(() =>
        client.send({
          ...BASE,
          payloadAttachments: [
            { root: "a".repeat(64), filename: "big.bin", cek: "xyz" },
          ],
        }),
      ),
    ).rejects.toThrow(TypeError);
  });
});

describe("@primitivedotdev/sdk/api address and trust helpers without a Buffer global", () => {
  it("parses From headers and enforces the 998-byte UTF-8 limit without Buffer", async () => {
    // 250 * 4-byte emoji = 1000 UTF-8 bytes, but only 500 UTF-16 code units.
    const overByteLimit = `${"😀".repeat(250)} <alice@example.com>`;
    const underByteLimit = `"Café" <Alice@Example.com>`;

    await withoutBuffer(async () => {
      expect(parseFromHeader(underByteLimit)).toEqual({
        ok: true,
        value: { address: "alice@example.com" },
      });
      expect(parseFromHeader(overByteLimit)).toEqual({
        ok: false,
        reason: "too_long",
      });
      expect(parseFromHeaderLoose(underByteLimit)).toEqual({
        address: "alice@example.com",
        name: "Café",
      });
      expect(parseFromHeaderLoose(overByteLimit)).toBeNull();

      const event = {
        event: "email.received",
        event_id: "evt-1",
        timestamp: "2026-10-01T00:00:00Z",
        email: {
          id: "11111111-1111-4111-8111-111111111111",
          received_at: "2026-10-01T00:00:00Z",
          smtp: {
            mail_from: "alice@example.com",
            rcpt_to: ["agent@example.com"],
          },
          headers: { from: underByteLimit, subject: "Hi" },
          parsed: {
            text: "Hello",
            reply_to: [],
            references: [],
          },
          attachments: [],
          auth: {
            spf: "pass",
            dkim: "pass",
            dmarc: "pass",
            dmarcPolicy: "reject",
            dmarcFromDomain: "example.com",
            dmarcSpfAligned: true,
            dmarcDkimAligned: true,
            dkimSignatures: [
              {
                domain: "example.com",
                selector: "default",
                result: "pass",
                aligned: true,
                algo: "ed25519-sha256",
              },
            ],
          },
          analysis: {},
        },
      } as unknown as Parameters<typeof isTrustedSender>[0];

      const trust = isTrustedSender(event, {
        domain: "example.com",
        sender: "alice@example.com",
      });
      expect(trust.trusted).toBe(true);

      const normalized = normalizeReceivedEmail(event);
      expect(normalized.sender).toEqual({
        address: "alice@example.com",
        name: "Café",
      });
    });
  });
});
