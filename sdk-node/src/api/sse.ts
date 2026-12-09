/**
 * Web-standard Server-Sent Events (SSE) parser and resilient streaming client.
 *
 * Uses only Web Platform APIs (`ReadableStream`, `TextDecoder`, `Request`,
 * `Response`, `Headers`, `AbortController`, `AbortSignal`, `URLSearchParams`,
 * `fetch`, `setTimeout`) so it bundles cleanly for Node.js, browsers, and
 * edge runtimes without Node builtins.
 */

import {
  createPrimitiveApiError,
  DEFAULT_API_BASE_URL,
  type GateDenial,
  type Change as GeneratedChange,
  type EmailSummary as GeneratedEmailSummary,
  PRIMITIVE_REASON_HEADER,
  PRIMITIVE_RUN_ID_HEADER,
  type PrimitiveApiClient,
  type PrimitiveApiError,
  type PrimitiveApiErrorDetails,
  type PrimitiveRateLimit,
  validateActivityReason,
  validateActivityRunId,
} from "@primitivedotdev/api-core";
import type { RequestOptions } from "./client-core.js";

/** Low-level SSE frame emitted by {@link parseSseStream}. */
export interface SseRawEvent {
  event: string;
  id?: string;
  retry?: number;
  data: string;
}

/** Lifecycle status transitions reported via {@link StreamOptions.onStatus}. */
export type StreamStatus =
  | { type: "ready"; cursor: string | null }
  | {
      type: "reconnecting";
      cursor: string | null;
      attempt: number;
      reason?: string;
      error?: unknown;
    }
  | { type: "closed"; cursor: string | null };

/** Options for resilient SSE streams (`emails.stream`, `changes.stream`). */
export interface StreamOptions extends RequestOptions {
  /** Resume from a previously received SSE event id (`Last-Event-ID` header). */
  lastEventId?: string;
  /** Reconnect automatically on handoffs, EOF, or transient errors (default `true`). */
  reconnect?: boolean;
  /** Maximum consecutive transient reconnect attempts before throwing (default `Infinity`). */
  maxReconnectAttempts?: number;
  /** Lifecycle callback for `ready`, `reconnecting`, and `closed` transitions. */
  onStatus?: (status: StreamStatus) => void;
}

/** Readable body projection embedded on `email.received` events when `expand: "readable"`. */
export interface EmailStreamReadable {
  text: string;
  preheader: string | null;
  body_source: "html" | "text" | "none";
  body_chars: number;
  truncated: boolean;
  quoted_chars_removed: number;
  link_count: number;
  image_count: number;
}

/** Email payload carried by an `email.received` SSE event. */
export type EmailStreamItem = GeneratedEmailSummary & {
  readable?: EmailStreamReadable;
  body_text?: string | null;
  body_html?: string | null;
  body_truncated?: boolean;
};

/** Event yielded by `client.emails.stream()`. */
export interface EmailStreamEvent {
  id: string;
  event: "email.received";
  cursor: string;
  email: EmailStreamItem;
}

/** Event yielded by `client.changes.stream()`. */
export interface ChangeStreamEvent {
  id: string;
  event: "change";
  cursor: string;
  change: GeneratedChange;
}

const DEFAULT_RECONNECT_HANDOFF_MS = 500;
const HEALTHY_STREAM_RESET_MS = 30_000;
const BASE_BACKOFF_MS = 250;
const MAX_BACKOFF_MS = 10_000;
const MAX_TIMEOUT_MS = 2_147_483_647;

function getHeaderCaseInsensitive(
  headers: Record<string, string> | undefined,
  targetLower: string,
): string | undefined {
  if (!headers) return undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === targetLower && value.length > 0) {
      return value;
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function parseJsonSafe(raw: string): unknown {
  if (raw.length === 0) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function parseIntegerHeader(
  response: Response,
  name: string,
): number | undefined {
  const raw = response.headers.get(name)?.trim();
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const value = Number.parseInt(raw, 10);
  return Number.isSafeInteger(value) ? value : undefined;
}

function parseRetryAfter(response: Response): {
  seconds: number | undefined;
  delayMs: number;
} {
  const raw = response.headers.get("retry-after")?.trim();
  if (!raw) return { seconds: undefined, delayMs: 0 };
  if (/^\d+$/.test(raw)) {
    const seconds = Number.parseInt(raw, 10);
    if (Number.isSafeInteger(seconds) && seconds >= 0) {
      return { seconds, delayMs: seconds * 1000 };
    }
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    const delayMs = Math.max(0, dateMs - Date.now());
    return { seconds: Math.ceil(delayMs / 1000), delayMs };
  }
  return { seconds: undefined, delayMs: 0 };
}

function parseRateLimitHeaders(
  response: Response,
): PrimitiveRateLimit | undefined {
  if (response.status !== 429) return undefined;
  const rateLimit: PrimitiveRateLimit = {
    limit: parseIntegerHeader(response, "ratelimit-limit"),
    remaining: parseIntegerHeader(response, "ratelimit-remaining"),
    reset: parseIntegerHeader(response, "ratelimit-reset"),
    policy: response.headers.get("ratelimit-policy")?.trim() || undefined,
  };
  return Object.values(rateLimit).some((value) => value !== undefined)
    ? rateLimit
    : undefined;
}

interface ParsedApiError {
  message: string;
  code: string | undefined;
  gates: GateDenial[] | undefined;
  requestId: string | undefined;
  details: PrimitiveApiErrorDetails | undefined;
}

function parseApiErrorPayload(
  payload: unknown,
  fallbackMessage: string,
): ParsedApiError {
  const fallback: ParsedApiError = {
    message: fallbackMessage,
    code: undefined,
    gates: undefined,
    requestId: undefined,
    details: undefined,
  };

  if (!isRecord(payload)) return fallback;

  if (isRecord(payload.error)) {
    const err = payload.error;
    return {
      message: typeof err.message === "string" ? err.message : fallback.message,
      code: typeof err.code === "string" ? err.code : undefined,
      gates: Array.isArray(err.gates) ? (err.gates as GateDenial[]) : undefined,
      requestId:
        typeof err.request_id === "string" ? err.request_id : undefined,
      details: isRecord(err.details)
        ? (err.details as PrimitiveApiErrorDetails)
        : undefined,
    };
  }

  if (typeof payload.message === "string") {
    return { ...fallback, message: payload.message };
  }

  return fallback;
}

function mapStreamErrorStatus(code: string | undefined): number {
  switch (code) {
    case "unauthorized":
      return 401;
    case "agent_paused":
    case "agent_retired":
    case "access_changed":
    case "grant_forbidden":
      return 403;
    case "cursor_expired":
      return 410;
    case "stream_capacity":
    case "service_unavailable":
      return 503;
    default:
      return 500;
  }
}

function invalidResponseError(
  message: string,
  status: number,
): PrimitiveApiError {
  return createPrimitiveApiError(message, { status, code: "invalid_response" });
}

/**
 * Decode an event payload. A payload that does not decode is terminal: the
 * cursor has not moved past it, so a reconnect would replay the same frame.
 */
function decodeEventData(frame: SseRawEvent, status: number): unknown {
  const parsed = parseJsonSafe(frame.data);
  if (!isRecord(parsed)) {
    throw invalidResponseError(
      `SSE ${frame.event} event did not contain a valid JSON object`,
      status,
    );
  }
  return parsed;
}

function computeBackoffMs(attempt: number): number {
  const base = Math.min(
    MAX_BACKOFF_MS,
    BASE_BACKOFF_MS * 2 ** Math.max(0, attempt - 1),
  );
  const jitter = base * 0.2 * (Math.random() * 2 - 1);
  return Math.max(0, Math.round(base + jitter));
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);

  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(
      () => {
        signal?.removeEventListener("abort", onAbort);
        resolve(true);
      },
      Math.min(ms, MAX_TIMEOUT_MS),
    );
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function createTimeoutError(timeoutMs: number): Error {
  if (typeof DOMException === "function") {
    return new DOMException(
      `SSE connection timed out after ${timeoutMs}ms`,
      "TimeoutError",
    );
  }
  const error = new Error(`SSE connection timed out after ${timeoutMs}ms`);
  error.name = "TimeoutError";
  return error;
}

/**
 * Strict WHATWG HTML section 9.2.6 Server-Sent Events parser.
 *
 * Streams decoded frames from a byte `ReadableStream`, handling chunk-split
 * UTF-8 sequences, chunk-split `\r\n` / `\r` / `\n` line endings, leading
 * UTF-8 BOM stripping, comments, single-space value trimming, multi-line
 * `data:` payloads, persistent `id:` validation, and numeric `retry:` parsing.
 */
export async function* parseSseStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<SseRawEvent, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  let isFirstChunk = true;
  let pendingCr = false;
  let lineBuffer = "";

  let eventType = "";
  let dataLines: string[] = [];
  let lastEventId: string | undefined;
  let hasId = false;
  let frameRetry: number | undefined;

  const processLine = (line: string): SseRawEvent | undefined => {
    if (line.length === 0) {
      if (dataLines.length === 0) {
        eventType = "";
        frameRetry = undefined;
        return undefined;
      }
      const dispatched: SseRawEvent = {
        event: eventType || "message",
        ...(hasId ? { id: lastEventId } : {}),
        ...(frameRetry !== undefined ? { retry: frameRetry } : {}),
        data: dataLines.join("\n"),
      };
      eventType = "";
      dataLines = [];
      frameRetry = undefined;
      return dispatched;
    }

    if (line.startsWith(":")) {
      return undefined;
    }

    const colonIndex = line.indexOf(":");
    let field: string;
    let value: string;
    if (colonIndex === -1) {
      field = line;
      value = "";
    } else {
      field = line.slice(0, colonIndex);
      value = line.slice(colonIndex + 1);
      if (value.startsWith(" ")) {
        value = value.slice(1);
      }
    }

    switch (field) {
      case "event":
        eventType = value;
        break;
      case "data":
        dataLines.push(value);
        break;
      case "id":
        if (!value.includes("\u0000")) {
          lastEventId = value;
          hasId = true;
        }
        break;
      case "retry":
        if (/^\d+$/.test(value)) {
          const parsed = Number.parseInt(value, 10);
          if (Number.isSafeInteger(parsed) && parsed >= 0) {
            frameRetry = parsed;
          }
        }
        break;
      default:
        break;
    }

    return undefined;
  };

  const extractLines = (chunk: string): string[] => {
    let text = chunk;
    if (isFirstChunk && text.length > 0) {
      isFirstChunk = false;
      if (text.startsWith("\uFEFF")) {
        text = text.slice(1);
      }
    }
    if (pendingCr && text.length > 0) {
      pendingCr = false;
      if (text.startsWith("\n")) {
        text = text.slice(1);
      }
    }
    if (text.length === 0) return [];

    const lines: string[] = [];
    let start = 0;
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      if (code === 10) {
        lines.push(lineBuffer + text.slice(start, i));
        lineBuffer = "";
        start = i + 1;
      } else if (code === 13) {
        lines.push(lineBuffer + text.slice(start, i));
        lineBuffer = "";
        if (i + 1 < text.length) {
          if (text.charCodeAt(i + 1) === 10) {
            i += 1;
          }
        } else {
          pendingCr = true;
        }
        start = i + 1;
      }
    }

    if (start < text.length) {
      lineBuffer += text.slice(start);
    }

    return lines;
  };

  try {
    if (signal?.aborted) return;

    while (true) {
      if (signal?.aborted) return;
      const { done, value } = await reader.read();
      if (signal?.aborted) return;
      if (done) {
        const tail = decoder.decode();
        if (tail.length > 0) {
          for (const line of extractLines(tail)) {
            if (signal?.aborted) return;
            const dispatched = processLine(line);
            if (dispatched) yield dispatched;
          }
        }
        break;
      }

      if (value && value.byteLength > 0) {
        const text = decoder.decode(value, { stream: true });
        for (const line of extractLines(text)) {
          if (signal?.aborted) return;
          const dispatched = processLine(line);
          if (dispatched) yield dispatched;
        }
      }
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export interface OpenSseStreamParams<T> {
  client: PrimitiveApiClient["client"];
  path: "/emails/stream" | "/changes/stream";
  query?: Record<string, string | string[] | number | null | undefined>;
  options?: StreamOptions;
  eventName: "email.received" | "change";
  mapEvent: (frame: SseRawEvent, parsed: unknown) => T;
}

function buildStreamUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, string | string[] | number | null | undefined>,
): string {
  const params = new URLSearchParams();
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const item of value) {
          params.append(key, String(item));
        }
      } else {
        params.set(key, String(value));
      }
    }
  }
  const qs = params.toString();
  return qs.length > 0 ? `${baseUrl}${path}?${qs}` : `${baseUrl}${path}`;
}

async function buildStreamHeaders(
  config: ReturnType<PrimitiveApiClient["client"]["getConfig"]>,
  options: StreamOptions | undefined,
  cursor: string | null,
): Promise<Headers> {
  const headers = new Headers(config.headers as HeadersInit | undefined);
  headers.delete("Content-Type");

  if (options?.headers) {
    for (const [key, value] of Object.entries(options.headers)) {
      headers.set(key, value);
    }
  }

  if (options?.idempotencyKey) {
    headers.set("Idempotency-Key", options.idempotencyKey);
  }

  if (options?.reason === null) {
    headers.delete(PRIMITIVE_REASON_HEADER);
  } else if (options?.reason !== undefined) {
    headers.set(
      PRIMITIVE_REASON_HEADER,
      validateActivityReason(options.reason),
    );
  }

  if (options?.runId === null) {
    headers.delete(PRIMITIVE_RUN_ID_HEADER);
  } else if (options?.runId !== undefined) {
    headers.set(PRIMITIVE_RUN_ID_HEADER, validateActivityRunId(options.runId));
  }

  headers.set("Accept", "text/event-stream");

  if (!headers.has("authorization")) {
    const rawAuth =
      typeof config.auth === "function"
        ? await config.auth({ type: "http", scheme: "bearer" })
        : config.auth;
    if (typeof rawAuth === "string" && rawAuth.length > 0) {
      headers.set(
        "Authorization",
        /^Bearer\s+/i.test(rawAuth) ? rawAuth : `Bearer ${rawAuth}`,
      );
    }
  }

  if (cursor !== null && cursor.length > 0) {
    headers.set("Last-Event-ID", cursor);
  } else {
    headers.delete("Last-Event-ID");
  }

  return headers;
}

/**
 * Open a resilient Server-Sent Events stream against the Primitive API with
 * automatic reconnection, cursor tracking (`Last-Event-ID`), backoff + jitter,
 * server-directed `reconnect` handoffs, and structured API error mapping.
 */
export async function* openSseStream<T>(
  params: OpenSseStreamParams<T>,
): AsyncGenerator<T, void, undefined> {
  const { client, path, query, options, eventName, mapEvent } = params;
  const outerSignal = options?.signal;
  const reconnect = options?.reconnect !== false;
  const maxReconnectAttempts =
    options?.maxReconnectAttempts !== undefined
      ? options.maxReconnectAttempts
      : Number.POSITIVE_INFINITY;

  const initialLastEventId =
    options?.lastEventId && options.lastEventId.length > 0
      ? options.lastEventId
      : getHeaderCaseInsensitive(options?.headers, "last-event-id");
  let cursor: string | null = initialLastEventId ?? null;
  let attempt = 0;

  try {
    while (!outerSignal?.aborted) {
      const config = client.getConfig();
      const baseUrl = (
        typeof config.baseUrl === "string" && config.baseUrl.length > 0
          ? config.baseUrl
          : DEFAULT_API_BASE_URL
      ).replace(/\/+$/, "");
      const url = buildStreamUrl(baseUrl, path, query);
      const headers = await buildStreamHeaders(config, options, cursor);
      if (outerSignal?.aborted) return;

      const connectTimeoutMs = options?.timeout;
      const connectTimeoutController =
        connectTimeoutMs !== undefined ? new AbortController() : undefined;
      const fetchSignal =
        outerSignal && connectTimeoutController
          ? AbortSignal.any([outerSignal, connectTimeoutController.signal])
          : (outerSignal ?? connectTimeoutController?.signal);

      let request = new Request(url, {
        method: "GET",
        headers,
        ...(config.credentials !== undefined
          ? { credentials: config.credentials }
          : {}),
        ...(fetchSignal ? { signal: fetchSignal } : {}),
      });

      const requestInterceptors = client.interceptors?.request?.fns ?? [];
      if (requestInterceptors.length > 0) {
        const interceptorOpts = {
          url: path,
          baseUrl,
          headers,
          ...(options?.reason !== undefined ? { reason: options.reason } : {}),
          ...(options?.runId !== undefined ? { runId: options.runId } : {}),
        };
        for (const fn of requestInterceptors) {
          if (fn) {
            request = await fn(request, interceptorOpts);
            if (outerSignal?.aborted) return;
          }
        }
      }

      const fetchImpl = config.fetch ?? globalThis.fetch;
      let connectTimer: ReturnType<typeof setTimeout> | undefined;
      let response: Response;

      try {
        if (connectTimeoutController && connectTimeoutMs !== undefined) {
          connectTimer = setTimeout(
            () => {
              connectTimeoutController.abort(
                createTimeoutError(connectTimeoutMs),
              );
            },
            Math.min(Math.max(0, connectTimeoutMs), MAX_TIMEOUT_MS),
          );
        }
        response = await fetchImpl(request);
      } catch (error) {
        if (outerSignal?.aborted) return;
        const effectiveError = connectTimeoutController?.signal.aborted
          ? (connectTimeoutController.signal.reason ?? error)
          : error;
        if (!reconnect || attempt >= maxReconnectAttempts) {
          throw effectiveError;
        }
        attempt += 1;
        options?.onStatus?.({
          type: "reconnecting",
          cursor,
          attempt,
          error: effectiveError,
        });
        const waited = await sleepAbortable(
          computeBackoffMs(attempt),
          outerSignal,
        );
        if (!waited) return;
        continue;
      } finally {
        if (connectTimer !== undefined) {
          clearTimeout(connectTimer);
        }
      }

      if (!response.ok) {
        let rawText = "";
        try {
          rawText = await response.text();
        } catch {
          rawText = "";
        }
        if (outerSignal?.aborted) return;
        const payload = parseJsonSafe(rawText);
        const parsed = parseApiErrorPayload(
          payload,
          `Primitive API request failed (${response.status})`,
        );
        const { seconds: retryAfter, delayMs: retryAfterMs } =
          parseRetryAfter(response);
        const rateLimit = parseRateLimitHeaders(response);
        const apiError = createPrimitiveApiError(parsed.message, {
          status: response.status,
          code: parsed.code,
          gates: parsed.gates,
          requestId: parsed.requestId,
          retryAfter,
          rateLimit,
          details: parsed.details,
          payload,
        });

        const isRetryableStatus =
          response.status === 408 ||
          response.status === 429 ||
          // 501 means the server has no such endpoint; waiting cannot help.
          (response.status >= 500 && response.status !== 501);
        if (
          !isRetryableStatus ||
          !reconnect ||
          attempt >= maxReconnectAttempts
        ) {
          throw apiError;
        }

        attempt += 1;
        options?.onStatus?.({
          type: "reconnecting",
          cursor,
          attempt,
          error: apiError,
        });
        const delayMs = Math.max(retryAfterMs, computeBackoffMs(attempt));
        const waited = await sleepAbortable(delayMs, outerSignal);
        if (!waited) return;
        continue;
      }

      // As EventSource does, only accept a 200 event stream. Anything else (a
      // proxy's HTML page, a 204) would read as an empty stream and reconnect
      // forever.
      const contentType = response.headers.get("content-type") ?? "";
      if (
        response.status !== 200 ||
        !contentType.toLowerCase().includes("text/event-stream")
      ) {
        await response.body?.cancel().catch(() => {});
        if (outerSignal?.aborted) return;
        throw invalidResponseError(
          `Expected a 200 text/event-stream response, got ${response.status} ${contentType || "without a content type"}`,
          response.status,
        );
      }
      if (!response.body) {
        throw invalidResponseError(
          "SSE response contained no readable body stream",
          response.status,
        );
      }

      let readyAt: number | null = null;
      let handoffDelayMs: number | null = null;
      let retryableErrorDelayMs: number | null = null;
      let transportFailure: { error: unknown } | null = null;

      // Only a failed read is a transport failure. Decode errors, terminal
      // error events, and errors thrown by the consumer or `onStatus` leave
      // the loop body directly and are never retried.
      const frames = parseSseStream(response.body, outerSignal);
      try {
        while (true) {
          let next: IteratorResult<SseRawEvent, void>;
          try {
            next = await frames.next();
          } catch (error) {
            transportFailure = { error };
            break;
          }
          if (outerSignal?.aborted) return;
          if (next.done) break;
          const frame = next.value;

          if (frame.event === "ready") {
            const parsed = parseJsonSafe(frame.data);
            const parsedCursor =
              isRecord(parsed) && typeof parsed.cursor === "string"
                ? parsed.cursor
                : undefined;
            const explicitCursor =
              parsedCursor && parsedCursor.length > 0
                ? parsedCursor
                : undefined;
            cursor =
              explicitCursor ??
              (frame.id && frame.id.length > 0 ? frame.id : undefined) ??
              cursor;
            readyAt = Date.now();
            options?.onStatus?.({ type: "ready", cursor });
            continue;
          }

          if (frame.event === eventName) {
            const parsed = decodeEventData(frame, response.status);
            cursor =
              (frame.id && frame.id.length > 0 ? frame.id : undefined) ??
              cursor;
            attempt = 0;
            yield mapEvent(frame, parsed);
            continue;
          }

          if (frame.event === "reconnect") {
            const parsed = parseJsonSafe(frame.data);
            const parsedCursor =
              isRecord(parsed) && typeof parsed.cursor === "string"
                ? parsed.cursor
                : undefined;
            const explicitCursor =
              parsedCursor && parsedCursor.length > 0
                ? parsedCursor
                : undefined;
            const reason =
              isRecord(parsed) && typeof parsed.reason === "string"
                ? parsed.reason
                : undefined;
            cursor =
              explicitCursor ??
              (frame.id && frame.id.length > 0 ? frame.id : undefined) ??
              cursor;
            attempt = 0;
            if (!reconnect) return;
            options?.onStatus?.({
              type: "reconnecting",
              cursor,
              attempt: 1,
              ...(reason !== undefined ? { reason } : {}),
            });
            handoffDelayMs = frame.retry ?? DEFAULT_RECONNECT_HANDOFF_MS;
            break;
          }

          if (frame.event === "error") {
            const parsed = parseJsonSafe(frame.data);
            const obj = isRecord(parsed) ? parsed : {};
            const code =
              typeof obj.code === "string" ? obj.code : "stream_error";
            const message =
              typeof obj.message === "string"
                ? obj.message
                : "SSE stream terminated with an error";
            const retryable =
              typeof obj.retryable === "boolean" ? obj.retryable : false;
            const retentionSeconds =
              typeof obj.retention_seconds === "number"
                ? obj.retention_seconds
                : undefined;

            const details = isRecord(obj.details)
              ? {
                  ...obj.details,
                  ...(retentionSeconds !== undefined
                    ? { retention_seconds: retentionSeconds }
                    : {}),
                }
              : retentionSeconds !== undefined
                ? { retention_seconds: retentionSeconds }
                : undefined;

            const streamError = createPrimitiveApiError(message, {
              status: mapStreamErrorStatus(code),
              code,
              ...(details
                ? { details: details as PrimitiveApiErrorDetails }
                : {}),
              payload: parsed,
            });

            if (
              retryable &&
              readyAt !== null &&
              Date.now() - readyAt >= HEALTHY_STREAM_RESET_MS
            ) {
              attempt = 0;
            }
            if (!retryable || !reconnect || attempt >= maxReconnectAttempts) {
              throw streamError;
            }

            attempt += 1;
            options?.onStatus?.({
              type: "reconnecting",
              cursor,
              attempt,
              reason: code,
              error: streamError,
            });
            retryableErrorDelayMs = frame.retry ?? computeBackoffMs(attempt);
            break;
          }
        }
      } finally {
        await frames.return();
      }

      if (outerSignal?.aborted) return;

      if (transportFailure !== null) {
        if (
          readyAt !== null &&
          Date.now() - readyAt >= HEALTHY_STREAM_RESET_MS
        ) {
          attempt = 0;
        }
        if (!reconnect || attempt >= maxReconnectAttempts) {
          throw transportFailure.error;
        }
        attempt += 1;
        options?.onStatus?.({
          type: "reconnecting",
          cursor,
          attempt,
          reason: "stream_error",
          error: transportFailure.error,
        });
        const waited = await sleepAbortable(
          computeBackoffMs(attempt),
          outerSignal,
        );
        if (!waited) return;
        continue;
      }

      if (handoffDelayMs !== null) {
        const waited = await sleepAbortable(handoffDelayMs, outerSignal);
        if (!waited) return;
        continue;
      }

      if (retryableErrorDelayMs !== null) {
        const waited = await sleepAbortable(retryableErrorDelayMs, outerSignal);
        if (!waited) return;
        continue;
      }

      // Clean EOF without a server-sent `reconnect` frame.
      if (!reconnect) return;
      if (readyAt !== null && Date.now() - readyAt >= HEALTHY_STREAM_RESET_MS) {
        attempt = 0;
      }
      if (attempt >= maxReconnectAttempts) {
        throw createPrimitiveApiError("SSE stream closed unexpectedly", {
          code: "stream_closed",
        });
      }
      attempt += 1;
      options?.onStatus?.({
        type: "reconnecting",
        cursor,
        attempt,
        reason: "eof",
      });
      const waited = await sleepAbortable(
        computeBackoffMs(attempt),
        outerSignal,
      );
      if (!waited) return;
    }
  } finally {
    options?.onStatus?.({ type: "closed", cursor });
  }
}
