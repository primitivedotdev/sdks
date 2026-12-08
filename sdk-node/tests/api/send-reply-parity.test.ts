import type {
  ReplyInput as GeneratedReplyInput,
  SendMailInput as GeneratedSendMailInput,
} from "@primitivedotdev/api-core";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  PrimitiveClient,
  type ReplyInput,
  type SendInput,
  toEmailRowSummary,
} from "../../src/api/client-core.js";

type SendInputCoveredWireKeys =
  | "from"
  | "to"
  | "cc"
  | "bcc"
  | "reply_to"
  | "subject"
  | "body_text"
  | "body_html"
  | "in_reply_to"
  | "references"
  | "attachments"
  | "payload_attachments"
  | "wait"
  | "wait_timeout_ms"
  | "scheduled_at"
  | "headers"
  | "tags"
  | "unsubscribe"
  | "fyi"
  | "if_latest_message_id"
  | "repeat"
  | "complete_claim";

type ReplyInputObject = Exclude<ReplyInput, string>;

type ReplyInputCoveredWireKeys =
  | "body_text"
  | "body_html"
  | "from"
  | "attachments"
  | "wait"
  | "reply_all"
  | "fyi"
  | "if_latest_message_id"
  | "unsubscribe"
  | "headers"
  | "repeat"
  | "complete_claim";

describe("SendInput and ReplyInput OpenAPI key parity", () => {
  it("covers every wire key of GeneratedSendMailInput and GeneratedReplyInput", () => {
    expectTypeOf<
      Exclude<keyof GeneratedSendMailInput, SendInputCoveredWireKeys>
    >().toEqualTypeOf<never>();
    expectTypeOf<
      Exclude<keyof GeneratedReplyInput, ReplyInputCoveredWireKeys>
    >().toEqualTypeOf<never>();

    // Ensure SendInput and ReplyInput actually expose the corresponding fields.
    expectTypeOf<SendInput["to"]>().toEqualTypeOf<string | string[]>();
    expectTypeOf<SendInput["replyTo"]>().toEqualTypeOf<
      string | string[] | undefined
    >();
    expectTypeOf<SendInput["fyi"]>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<SendInput["ifLatestMessageId"]>().toEqualTypeOf<
      string | undefined
    >();
    expectTypeOf<ReplyInputObject["replyAll"]>().toEqualTypeOf<
      boolean | undefined
    >();
    expectTypeOf<ReplyInputObject["fyi"]>().toEqualTypeOf<
      boolean | undefined
    >();
  });

  it("serializes multi-recipient to and new SendInput fields on client.send()", async () => {
    let capturedBody: Record<string, unknown> | undefined;
    const mockFetch = vi.fn(async (input: unknown, init?: RequestInit) => {
      capturedBody =
        input instanceof Request
          ? ((await input.clone().json()) as Record<string, unknown>)
          : (JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            id: "sent_1",
            status: "queued",
            message_id: "<m1@example.com>",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const client = new PrimitiveClient({
      apiKey: "pm_test_123",
      fetch: mockFetch as unknown as typeof fetch,
    });

    await client.send({
      from: "sender@example.com",
      to: ["alice@example.com", "bob@example.com"],
      replyTo: ["replies@example.com"],
      subject: "Heads up",
      fyi: true,
      ifLatestMessageId: "<prev@example.com>",
      tags: [{ name: "team", value: "ops" }],
      unsubscribe: {
        url: "https://example.com/unsub",
        mailto: "unsub@example.com",
      },
    });

    expect(capturedBody).toMatchObject({
      from: "sender@example.com",
      to: ["alice@example.com", "bob@example.com"],
      reply_to: ["replies@example.com"],
      subject: "Heads up",
      fyi: true,
      if_latest_message_id: "<prev@example.com>",
      tags: [{ name: "team", value: "ops" }],
      unsubscribe: {
        url: "https://example.com/unsub",
        mailto: "unsub@example.com",
      },
    });
  });

  it("allows scheduled sends with a single interaction.json attachment <= 8192 bytes", async () => {
    const mockFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: { id: "sent_2", status: "scheduled" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    const client = new PrimitiveClient({
      apiKey: "pm_test_123",
      fetch: mockFetch as unknown as typeof fetch,
    });

    await expect(
      client.send({
        from: "sender@example.com",
        to: "alice@example.com",
        subject: "Scheduled check-in",
        bodyText: "hello",
        scheduledAt: "2030-01-01T00:00:00.000Z",
        attachments: [
          {
            filename: "interaction.json",
            content_base64: Buffer.from(JSON.stringify({ ok: true })).toString(
              "base64",
            ),
            content_type: "application/json",
          },
        ],
      }),
    ).resolves.toMatchObject({ id: "sent_2", status: "scheduled" });

    await expect(
      client.send({
        from: "sender@example.com",
        to: "alice@example.com",
        subject: "Scheduled bad attachment",
        bodyText: "hello",
        scheduledAt: "2030-01-01T00:00:00.000Z",
        attachments: [
          {
            filename: "report.pdf",
            content_base64: Buffer.from("pdf").toString("base64"),
          },
        ],
      }),
    ).rejects.toThrow(/attachments are not supported on scheduled sends/);
  });

  it("prefers to_addresses in toEmailRowSummary for outbound rows", () => {
    const summary = toEmailRowSummary({
      id: "sent_1",
      direction: "outbound",
      from_address: "sender@example.com",
      to_address: "alice@example.com",
      to_addresses: ["alice@example.com", "bob@example.com"],
      subject: "Multi-to",
      status: "delivered",
      created_at: "2026-12-08T00:00:00.000Z",
      thread_id: "t1",
      message_id: "<m1@example.com>",
    } as never);
    expect(summary.to).toEqual(["alice@example.com", "bob@example.com"]);
  });
});
