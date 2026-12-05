/**
 * Host-aware Primitive API client and shared error type.
 *
 * Lives in api-core (instead of sdk-node) so the CLI can build a
 * configured request client without taking a dependency on sdk-node.
 * The higher-level `PrimitiveClient` (with `.send`, `.reply`,
 * `.forward`) still lives in sdk-node because it needs the
 * `ReceivedEmail` type from the webhook parsing surface.
 */

import {
  type Client as GeneratedClient,
  type Config as GeneratedConfig,
  createClient,
  createConfig,
} from "./api/client/index.js";
import type {
  GateDenial,
  ErrorResponse as GeneratedErrorResponse,
} from "./api/index.js";

// Default production host. Override is for internal staging/local testing;
// it is not part of the publicly-supported surface.
export const DEFAULT_API_BASE_URL = "https://api.primitive.dev/v1";

export const PRIMITIVE_REASON_HEADER = "X-Primitive-Reason";
export const PRIMITIVE_RUN_ID_HEADER = "X-Primitive-Run-Id";

const MAX_ACTIVITY_REASON_LENGTH = 500;
const ACTIVITY_RUN_ID_REGEX = /^[A-Za-z0-9._:/-]{1,128}$/;

function trimAsciiSpaceTab(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && (value[start] === " " || value[start] === "\t")) {
    start += 1;
  }
  while (end > start && (value[end - 1] === " " || value[end - 1] === "\t")) {
    end -= 1;
  }
  return value.slice(start, end);
}

/** Validate and normalize an X-Primitive-Reason header value. */
export function validateActivityReason(raw: string): string {
  if (/[\r\n\0]/.test(raw)) {
    throw new TypeError(
      "reason must not contain newline or null control characters",
    );
  }
  const normalized = trimAsciiSpaceTab(raw.replace(/[ \t]+/g, " "));
  if (!normalized) {
    throw new TypeError("reason must not be empty");
  }
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) {
      throw new TypeError("reason must contain only printable ASCII characters");
    }
  }
  if (normalized.length > MAX_ACTIVITY_REASON_LENGTH) {
    throw new TypeError(
      `reason must be at most ${MAX_ACTIVITY_REASON_LENGTH} characters`,
    );
  }
  return normalized;
}

/** Validate and normalize an X-Primitive-Run-Id header value. */
export function validateActivityRunId(raw: string): string {
  const trimmed = trimAsciiSpaceTab(raw);
  if (!trimmed || !ACTIVITY_RUN_ID_REGEX.test(trimmed)) {
    throw new TypeError(
      "runId must be 1 to 128 characters matching [A-Za-z0-9._:/-]",
    );
  }
  return trimmed;
}

function mergeDefaultActivityHeaders(
  existing: GeneratedConfig["headers"],
  reason?: string,
  runId?: string,
): GeneratedConfig["headers"] {
  if (reason === undefined && runId === undefined) return existing;
  const headers = new Headers();
  if (existing instanceof Headers) {
    existing.forEach((value, key) => {
      headers.set(key, value);
    });
  } else if (Array.isArray(existing)) {
    for (const [key, value] of existing) {
      if (value !== undefined && value !== null) {
        headers.set(key, String(value));
      }
    }
  } else if (existing && typeof existing === "object") {
    for (const [key, value] of Object.entries(existing)) {
      if (value !== undefined && value !== null) {
        headers.set(key, String(value));
      }
    }
  }
  if (reason !== undefined) {
    headers.set(PRIMITIVE_REASON_HEADER, validateActivityReason(reason));
  }
  if (runId !== undefined) {
    headers.set(PRIMITIVE_RUN_ID_HEADER, validateActivityRunId(runId));
  }
  return Object.fromEntries(headers.entries());
}

export interface PrimitiveApiClientOptions
  extends Omit<GeneratedConfig, "auth" | "baseUrl"> {
  apiKey?: string;
  auth?: GeneratedConfig["auth"];
  /** @internal Override for the API host. Production default is correct; this exists for staging/local testing only. */
  apiBaseUrl?: string;
  /** Default X-Primitive-Reason header sent on every request from this client. */
  reason?: string;
  /** Default X-Primitive-Run-Id header sent on every request from this client. */
  runId?: string;
}

function createDefaultAuth(apiKey?: string): GeneratedConfig["auth"] {
  return (security) => {
    if (security.type === "http" && security.scheme === "bearer") {
      return apiKey;
    }

    return undefined;
  };
}

export interface RequestOptions {
  /** Cancel the in-flight request when this signal fires. Surfaces as AbortError. */
  signal?: AbortSignal;
  /** Per-call timeout in milliseconds. Composed with `signal` via AbortSignal.any so either fires AbortError. */
  timeout?: number;
  /** Per-call headers merged on top of client-level headers. Last write wins. */
  headers?: Record<string, string>;
  /** Idempotency key for safe retries. Sent as the Idempotency-Key request header. */
  idempotencyKey?: string;
  /** Per-call X-Primitive-Reason header explaining why this action is being performed. */
  reason?: string;
  /** Per-call X-Primitive-Run-Id header correlating requests across one agent run. */
  runId?: string;
}

export type PrimitiveApiErrorDetails = NonNullable<
  GeneratedErrorResponse["error"]["details"]
>;

/**
 * The `ratelimit-*` headers on a 429. They describe the limiter that rejected
 * the request (the API limit, a send cap, or a per-resource limit), with that
 * limiter's own window, so `limit` and `policy` can differ from the API budget
 * that successful responses report. Each field is undefined when its header is
 * absent: some limiters report only a wait, in `Retry-After`.
 */
export interface PrimitiveRateLimit {
  /** `ratelimit-limit`: the rejecting limiter's limit. */
  readonly limit: number | undefined;
  /** `ratelimit-remaining`: requests left in that limiter. */
  readonly remaining: number | undefined;
  /** `ratelimit-reset`: Unix time in seconds when that limiter resets. */
  readonly reset: number | undefined;
  /** `ratelimit-policy`: that limiter as `limit;w=seconds`, e.g. `1000;w=3600`. */
  readonly policy: string | undefined;
}

export class PrimitiveApiError extends Error {
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly gates: GateDenial[] | undefined;
  readonly requestId: string | undefined;
  readonly retryAfter: number | undefined;
  /**
   * The rejecting limiter's `ratelimit-*` headers on a 429. Undefined on
   * other statuses, and on a 429 that carried none of those headers.
   */
  readonly rateLimit: PrimitiveRateLimit | undefined;
  readonly details: PrimitiveApiErrorDetails | undefined;
  readonly payload: unknown;

  constructor(
    message: string,
    options: {
      payload: unknown;
      status?: number;
      code?: string;
      gates?: GateDenial[];
      requestId?: string;
      retryAfter?: number;
      rateLimit?: PrimitiveRateLimit;
      details?: PrimitiveApiErrorDetails;
      /**
       * The underlying error this wraps, when there is one (e.g. a
       * transport-level `fetch` rejection). Chained onto the standard
       * `Error.cause` so callers logging `err.cause` see the original
       * failure — including a network error's `code`/`errno`/`syscall`,
       * which a bare "fetch failed" message hides.
       */
      cause?: unknown;
    },
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "PrimitiveApiError";
    this.payload = options.payload;
    this.status = options.status;
    this.code = options.code;
    this.gates = options.gates;
    this.requestId = options.requestId;
    this.retryAfter = options.retryAfter;
    this.rateLimit = options.rateLimit;
    this.details = options.details;
  }
}

export class PrimitiveApiClient {
  readonly client: GeneratedClient;

  constructor(options: PrimitiveApiClientOptions = {}) {
    const {
      apiKey,
      auth,
      apiBaseUrl = DEFAULT_API_BASE_URL,
      reason,
      runId,
      headers,
      ...config
    } = options;

    const resolvedAuth = auth ?? createDefaultAuth(apiKey);
    const resolvedHeaders = mergeDefaultActivityHeaders(headers, reason, runId);

    this.client = createClient(
      createConfig({
        ...config,
        ...(resolvedHeaders !== undefined ? { headers: resolvedHeaders } : {}),
        auth: resolvedAuth,
        baseUrl: apiBaseUrl,
      }),
    );
  }

  getConfig() {
    return this.client.getConfig();
  }

  setConfig(config: GeneratedConfig) {
    return this.client.setConfig(config);
  }
}

export function createPrimitiveApiClient(
  options: PrimitiveApiClientOptions = {},
) {
  return new PrimitiveApiClient(options);
}
