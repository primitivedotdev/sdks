/**
 * Official in-memory fake Primitive client for deterministic agent unit and
 * integration tests (`@primitivedotdev/sdk/testing`).
 *
 * Implements the server state machine and wire schemas with zero lossy casts:
 * - durable agent identity (`agents.me()`, pause/resume/retire blocking EVERY
 *   read and write call just like API auth middleware, unbound 403),
 * - claimed agent address From enforcement (`display_name_mismatch` and
 *   bare-address auto-stamping),
 * - cross-thread agent claims (`agents.claims.*`: `if_absent` with a default
 *   300 second lease, protected no-lease claims via `claim_ttl_seconds: null`,
 *   expired lease takeover, `reclaim_statuses`, `if_revision`,
 *   `retain_seconds` clock rules, expired reuse, cursor pagination),
 * - thread activities (`activity.*`: atomic claims, `if_revision`,
 *   `ref_system`/`ref_id` filtering, cursor pagination),
 * - atomic fenced `send()` / `reply()` with `completeClaim` and
 *   `Idempotency-Key` replay winning over the revision fence,
 * - inbound emails (`emails.list/get/readable/conversation`) returning exact
 *   wire fields (`body_text`, `from_verified`, `from_header_email`, `sender`),
 * - incremental feed (`changes.poll`) returning `baseline: true` when `since`
 *   is omitted or `"start"`, `kind: "email.visible"` entries, and `expand: "message"`,
 * - strict API-parity input validation (`idempotency_key` rejects spaces, etc.),
 * - injectable clock (`now`, `advanceTime`, `setTime`), pre-execution faults
 *   (`failNext`), and post-accept faults (`failNext(..., { afterCommit: true })`
 *   / `failNextAfterCommit`).
 */

import { randomUUID } from "node:crypto";
import type {
  AgentClaim,
  AgentClaimWriteResult,
  AgentSelfAddress,
  AgentSelfSummary,
  AgentWorklogItem,
  AgentWorklogResult,
  Change,
  ChangeMessage,
  ChangePage,
  Conversation,
  ConversationMessage,
  CreateAgentClaimInput,
  CreateEmailActivityInput,
  CreateThreadActivityInput,
  CreateThreadActivityResult,
  EmailDetail,
  EmailReadable,
  EmailSpamState,
  EmailSummary,
  ListAgentClaimsResult,
  MailActivityEvent,
  OrgMailActivityResult,
  ThreadActivity,
  ThreadActivityStatus,
  ThreadActivitySummary,
  ThreadTimelineItem,
  ThreadTimelineResult,
  UpdateAgentClaimInput,
  UpdateThreadActivityInput,
  UpdateThreadActivityResult,
} from "@primitivedotdev/api-core";
import {
  type AgentClaimsListQuery,
  type AgentWorklogQuery,
  type ChangeStreamEvent,
  type ChangesPollQuery,
  type ChangesStreamQuery,
  createPrimitiveApiError,
  type EmailConversationQuery,
  type EmailReadableQuery,
  type EmailStreamEvent,
  type EmailStreamItem,
  type EmailsListQuery,
  type EmailsListResult,
  type EmailsStreamQuery,
  type ForwardInput,
  type OrgMailActivityQuery,
  type PrimitiveApiError,
  type ReplyInput,
  type RequestOptions,
  type SendCompleteClaim,
  type SendInput,
  type SendResult,
  type StreamOptions,
  type ThreadTimelineQuery,
} from "../api/client-core.js";
import type { ReceivedEmail } from "../webhook/received-email.js";

const DEFAULT_RETAIN_SECONDS = 30 * 24 * 60 * 60;
const MIN_RETAIN_SECONDS = 60;
const MAX_RETAIN_SECONDS = 365 * 24 * 60 * 60;
const MAX_CLAIM_TTL_SECONDS = 86_400;
/**
 * Lease applied to an `if_absent: true` started agent claim that omits
 * `claim_ttl_seconds`, so a crashed worker cannot hold the key forever.
 */
export const DEFAULT_AGENT_CLAIM_IF_ABSENT_TTL_SECONDS = 300;
const IDEMPOTENCY_KEY_RE = /^[\x21-\x7e]{1,255}$/;
const ACTION_SLUG_RE = /^[a-z0-9][a-z0-9._:-]{0,127}$/;
const RUN_ID_RE = /^[A-Za-z0-9._:/-]{1,128}$/;
const CHANGE_CURSOR_PREFIX = "fake-chg:";
const PAGE_CURSOR_PREFIX = "fake-page:";

const TERMINAL_STATUSES = new Set<ThreadActivityStatus>([
  "succeeded",
  "failed",
  "skipped",
]);
const DEFAULT_ORG_ID = "11111111-1111-4111-8111-111111111111";
const DEFAULT_OWNER_USER_ID = "22222222-2222-4222-8222-222222222222";
const DEFAULT_KEY_ID = "33333333-3333-4333-8333-333333333333";
const DEFAULT_AGENT_ID = "44444444-4444-4444-8444-444444444444";

export type FakeOperationName =
  | "send"
  | "reply"
  | "forward"
  | "forwardSent"
  | "agents.me"
  | "agents.worklog"
  | "agents.claims.claim"
  | "agents.claims.list"
  | "agents.claims.get"
  | "agents.claims.update"
  | "activity.logThread"
  | "activity.logEmail"
  | "activity.update"
  | "activity.list"
  | "activity.timeline"
  | "changes.poll"
  | "changes.stream"
  | "emails.list"
  | "emails.stream"
  | "emails.get"
  | "emails.readable"
  | "emails.conversation";

export type FakeFault = Error | ((args: unknown) => Error);

export interface FakeFaultOptions {
  /**
   * When true on `"send"` or `"reply"`, the server accepts the send, commits
   * the `sent_emails` record, completes `completeClaim`, and records the
   * `Idempotency-Key` replay entry BEFORE throwing the injected error. Models
   * a dropped network response after server commit so retry logic can be
   * tested deterministically.
   */
  afterCommit?: boolean;
}

export interface FakeAgentConfig {
  id?: string;
  slug?: string;
  name?: string;
  description?: string | null;
  status?: "active" | "paused" | "retired";
  pausedAt?: string | null;
  pausedReason?: string | null;
  addresses?: Array<{ address: string; displayName: string }>;
}

export interface FakePrimitiveClientOptions {
  /** Custom clock function. Defaults to system time with `advanceTime()` offset. */
  now?: () => number | Date;
  /** Organization UUID stamped on records. */
  orgId?: string;
  /** Initial bound agent config. Pass `null` to start unbound (triggers `403 agent_binding_required`). */
  agent?: FakeAgentConfig | null;
}

export interface FakeSentEmailRecord {
  id: string;
  threadId: string;
  messageId: string;
  from: string;
  rawFrom: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  bodyText: string | null;
  bodyHtml: string | null;
  headers: Record<string, string>;
  idempotencyKey: string | null;
  completeClaim: SendCompleteClaim | null;
  inReplyToEmailId: string | null;
  createdAt: string;
}

export interface SeedEmailInput {
  id?: string;
  threadId?: string;
  messageId?: string;
  /** SMTP envelope sender (return-path). Also defaults `fromHeaderEmail` when omitted. */
  from: string;
  /** Optional explicit envelope sender override (when testing From != envelope sender). */
  sender?: string;
  /** Optional parsed From-header address (defaults to `from.toLowerCase()`). */
  fromHeaderEmail?: string | null;
  /** Optional From-header display name. */
  fromName?: string | null;
  /** DMARC-aligned From verification verdict (defaults to `true`). */
  fromVerified?: boolean | null;
  to: string;
  subject?: string | null;
  /** Plain-text body (alias: `bodyText`). */
  text?: string;
  /** Plain-text body (alias for `text`). */
  bodyText?: string;
  /** Optional HTML body (alias: `bodyHtml`). */
  html?: string | null;
  /** Optional HTML body (alias for `html`). */
  bodyHtml?: string | null;
  receivedAt?: string;
  automated?: boolean;
  spamScore?: number | null;
  spamState?: EmailSpamState | null;
  /** Append an `email.visible` entry to `changes.poll()` (default true). */
  emitChange?: boolean;
}

export interface SeedEmailResult {
  id: string;
  threadId: string;
  email: EmailSummary;
  change: Change | null;
}

function parseFromDisplayAndAddress(raw: string): {
  address: string;
  displayName: string | null;
} {
  const trimmed = raw.trim();
  const angle = /^(.*)<([^<>]+)>$/.exec(trimmed);
  if (angle) {
    const rawName = angle[1]?.trim() ?? "";
    const unquoted =
      rawName.startsWith('"') && rawName.endsWith('"') && rawName.length >= 2
        ? rawName.slice(1, -1).replace(/\\(["\\])/g, "$1")
        : rawName;
    return {
      address: (angle[2] ?? "").trim().toLowerCase(),
      displayName: unquoted.trim() || null,
    };
  }
  return {
    address: trimmed.toLowerCase(),
    displayName: null,
  };
}

function formatClaimedFrom(displayName: string, address: string): string {
  const safe = displayName.replace(/["\\]/g, "\\$&");
  return `"${safe}" <${address}>`;
}

function apiError(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): PrimitiveApiError {
  return createPrimitiveApiError(message, {
    status,
    code,
    ...(details ? { details } : {}),
  });
}

function assertValidIdempotencyKey(
  value: string,
  label = "idempotency_key",
): void {
  if (!IDEMPOTENCY_KEY_RE.test(value)) {
    throw apiError(
      400,
      "validation_error",
      `${label} must be 1 to 255 printable ASCII characters without spaces.`,
    );
  }
}

function assertValidActionSlug(value: string): void {
  if (!ACTION_SLUG_RE.test(value)) {
    throw apiError(
      400,
      "validation_error",
      "action must be a lowercase slug (letters, digits, and . _ : -).",
    );
  }
}

function assertValidRunId(value: string): void {
  if (!RUN_ID_RE.test(value)) {
    throw apiError(
      400,
      "validation_error",
      "run_id may contain only letters, digits, and . _ : / - characters.",
    );
  }
}

function assertValidSummary(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 1000) {
    throw apiError(
      400,
      "validation_error",
      "summary must be between 1 and 1000 non-whitespace characters.",
    );
  }
  return trimmed;
}

function assertValidClaimTtl(value: number): void {
  if (!Number.isInteger(value) || value < 1 || value > MAX_CLAIM_TTL_SECONDS) {
    throw apiError(
      400,
      "validation_error",
      `claim_ttl_seconds must be an integer between 1 and ${MAX_CLAIM_TTL_SECONDS}.`,
    );
  }
}

function assertValidRetainSeconds(value: number): void {
  if (
    !Number.isInteger(value) ||
    value < MIN_RETAIN_SECONDS ||
    value > MAX_RETAIN_SECONDS
  ) {
    throw apiError(
      400,
      "validation_error",
      `retain_seconds must be an integer between ${MIN_RETAIN_SECONDS} and ${MAX_RETAIN_SECONDS}.`,
    );
  }
}

function assertValidIfRevision(value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw apiError(
      400,
      "validation_error",
      "if_revision must be a positive integer.",
    );
  }
}

function encodeChangeCursor(offset: number): string {
  return `${CHANGE_CURSOR_PREFIX}${offset}`;
}

function decodeChangeCursor(raw: string): number | null {
  if (!raw.startsWith(CHANGE_CURSOR_PREFIX)) return null;
  const tail = raw.slice(CHANGE_CURSOR_PREFIX.length);
  if (!/^\d+$/.test(tail)) return null;
  const n = Number.parseInt(tail, 10);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function encodePageCursor(offset: number): string {
  return `${PAGE_CURSOR_PREFIX}${offset}`;
}

function decodePageCursor(raw: string): number | null {
  if (!raw.startsWith(PAGE_CURSOR_PREFIX)) return null;
  const tail = raw.slice(PAGE_CURSOR_PREFIX.length);
  if (!/^\d+$/.test(tail)) return null;
  const n = Number.parseInt(tail, 10);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function paginateSlice<T>(
  items: readonly T[],
  limit: number,
  cursor?: string,
): { page: T[]; nextCursor: string | null; hasMore: boolean } {
  let offset = 0;
  if (cursor !== undefined) {
    const parsed = decodePageCursor(cursor);
    if (parsed === null) {
      throw apiError(
        400,
        "validation_error",
        "Invalid cursor. Pass next_cursor from the previous page unchanged.",
      );
    }
    offset = parsed;
  }
  const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
  const page = items.slice(offset, offset + safeLimit);
  const nextOffset = offset + page.length;
  const hasMore = nextOffset < items.length;
  return {
    page,
    nextCursor: hasMore ? encodePageCursor(nextOffset) : null,
    hasMore,
  };
}

function computeNextRetainUntil(
  existingRetainUntil: string | null,
  nextStatus: ThreadActivityStatus,
  retainSeconds: number | undefined,
  nowMs: number,
): string | null {
  if (typeof retainSeconds === "number") {
    return new Date(nowMs + retainSeconds * 1000).toISOString();
  }
  if (TERMINAL_STATUSES.has(nextStatus)) {
    if (existingRetainUntil && Date.parse(existingRetainUntil) > nowMs) {
      return existingRetainUntil;
    }
    return new Date(nowMs + DEFAULT_RETAIN_SECONDS * 1000).toISOString();
  }
  if (existingRetainUntil && Date.parse(existingRetainUntil) > nowMs) {
    return existingRetainUntil;
  }
  return null;
}

function isExpiredStarted(
  row: {
    status: ThreadActivityStatus;
    claim_expires_at?: string | null;
    updated_at: string;
  },
  callerTtlSeconds: number | undefined,
  nowMs: number,
): boolean {
  if (row.status !== "started") return false;
  if (row.claim_expires_at) {
    const exp = Date.parse(row.claim_expires_at);
    return Number.isFinite(exp) && exp <= nowMs;
  }
  if (typeof callerTtlSeconds === "number") {
    const updated = Date.parse(row.updated_at);
    return (
      Number.isFinite(updated) && nowMs - updated >= callerTtlSeconds * 1000
    );
  }
  return false;
}

/**
 * Whether an `if_absent` caller may take over an existing agent claim's lease.
 * Only a started claim whose `claim_expires_at` has passed qualifies; a
 * no-lease claim (`claim_expires_at: null`) is never taken over, whatever
 * `claim_ttl_seconds` the caller passes.
 */
function isExpiredAgentClaimLease(claim: AgentClaim, nowMs: number): boolean {
  if (claim.status !== "started" || !claim.claim_expires_at) return false;
  const exp = Date.parse(claim.claim_expires_at);
  return Number.isFinite(exp) && exp <= nowMs;
}

/**
 * The `claim_ttl_seconds` an agent claim create applies: the caller's value
 * when given (a number, or `null` for no lease), else the default lease on an
 * `if_absent` started claim, else none.
 */
function effectiveAgentClaimTtl(
  input: CreateAgentClaimInput,
  status: ThreadActivityStatus,
): number | null | undefined {
  if (input.claim_ttl_seconds !== undefined) return input.claim_ttl_seconds;
  if (input.if_absent === true && status === "started") {
    return DEFAULT_AGENT_CLAIM_IF_ABSENT_TTL_SECONDS;
  }
  return undefined;
}

/**
 * The coarse `actor_type` split the activity feeds filter on: `human` is a
 * person acting as themselves (human ownership and no agent identity), and
 * `agent` is every other actor.
 */
function activityActorType(actor: {
  ownership: string;
  agent_id?: string | null;
}): "agent" | "human" {
  return actor.ownership === "human" && !actor.agent_id ? "human" : "agent";
}

function isExpiredRetainedClaim(claim: AgentClaim, nowMs: number): boolean {
  if (claim.status === "started") return false;
  if (!claim.retain_until) return false;
  const retainMs = Date.parse(claim.retain_until);
  return Number.isFinite(retainMs) && retainMs <= nowMs;
}

function toStringArray(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? [...value] : [value];
}

function textToHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r\n|\r|\n/g, "<br>\n");
}

/**
 * Compose the text and HTML bodies of a forwarded message. The HTML body is
 * null only when neither the note nor the source email has HTML.
 */
function composeForwardBodies(
  input: ForwardInput,
  source: {
    from: string;
    to: string;
    subject: string;
    text: string | null;
    html: string | null;
  },
): { bodyText: string; bodyHtml: string | null } {
  const noteText = input.text ?? input.bodyText;
  const noteHtml = input.html ?? input.bodyHtml;
  const forwardedHeader = [
    "---------- Forwarded message ---------",
    `From: ${source.from}`,
    `Subject: ${source.subject}`,
    `To: ${source.to}`,
  ].join("\n");
  const bodyText = [
    ...(noteText ? [noteText, ""] : []),
    forwardedHeader,
    ...(source.text ? ["", source.text] : []),
  ].join("\n");
  if (!noteHtml && !source.html) return { bodyText, bodyHtml: null };

  const noteBlock =
    noteHtml || (noteText ? `<div>${textToHtml(noteText)}</div>` : "");
  const sourceBlock =
    source.html || (source.text ? `<div>${textToHtml(source.text)}</div>` : "");
  const bodyHtml = [
    noteBlock,
    `<div>${textToHtml(forwardedHeader)}</div>`,
    sourceBlock,
  ]
    .filter(Boolean)
    .join("\n<br>\n");
  return { bodyText, bodyHtml };
}

export interface FakePrimitiveClient {
  readonly agents: {
    me(options?: RequestOptions): Promise<AgentSelfSummary>;
    worklog(
      query?: AgentWorklogQuery,
      options?: RequestOptions,
    ): Promise<AgentWorklogResult>;
    worklogForAgent(
      agentId: string,
      query?: AgentWorklogQuery,
      options?: RequestOptions,
    ): Promise<AgentWorklogResult>;
    readonly claims: {
      claim(
        input: CreateAgentClaimInput,
        options?: RequestOptions,
      ): Promise<AgentClaimWriteResult>;
      list(
        query?: AgentClaimsListQuery,
        options?: RequestOptions,
      ): Promise<ListAgentClaimsResult>;
      get(claimId: string, options?: RequestOptions): Promise<AgentClaim>;
      update(
        claimId: string,
        input: UpdateAgentClaimInput,
        options?: RequestOptions,
      ): Promise<AgentClaim>;
      listForAgent(
        agentId: string,
        query?: AgentClaimsListQuery,
        options?: RequestOptions,
      ): Promise<ListAgentClaimsResult>;
      getForAgent(
        agentId: string,
        claimId: string,
        options?: RequestOptions,
      ): Promise<AgentClaim>;
    };
  };
  readonly activity: {
    logThread(
      threadId: string,
      input: CreateThreadActivityInput,
      options?: RequestOptions,
    ): Promise<CreateThreadActivityResult>;
    logEmail(
      emailId: string,
      input: CreateEmailActivityInput,
      options?: RequestOptions,
    ): Promise<CreateThreadActivityResult>;
    update(
      threadId: string,
      activityId: string,
      input: UpdateThreadActivityInput,
      options?: RequestOptions,
    ): Promise<UpdateThreadActivityResult>;
    timeline(
      threadId: string,
      query: ThreadTimelineQuery & { source: "agent" },
      options?: RequestOptions,
    ): Promise<{
      thread_id: string;
      items: ThreadActivity[];
      next_cursor: string | null;
    }>;
    timeline(
      threadId: string,
      query: ThreadTimelineQuery & { source: "primitive" },
      options?: RequestOptions,
    ): Promise<{
      thread_id: string;
      items: MailActivityEvent[];
      next_cursor: string | null;
    }>;
    timeline(
      threadId: string,
      query?: ThreadTimelineQuery,
      options?: RequestOptions,
    ): Promise<ThreadTimelineResult>;
    list(
      query: OrgMailActivityQuery & { source: "agent" },
      options?: RequestOptions,
    ): Promise<{ items: ThreadActivity[]; next_cursor: string | null }>;
    list(
      query: OrgMailActivityQuery & { source: "primitive" },
      options?: RequestOptions,
    ): Promise<{ items: MailActivityEvent[]; next_cursor: string | null }>;
    list(
      query?: OrgMailActivityQuery,
      options?: RequestOptions,
    ): Promise<OrgMailActivityResult>;
  };
  readonly changes: {
    poll(
      query?: ChangesPollQuery,
      options?: RequestOptions,
    ): Promise<ChangePage>;
    stream(
      query?: ChangesStreamQuery,
      options?: StreamOptions,
    ): AsyncGenerator<ChangeStreamEvent, void, undefined>;
  };
  readonly emails: {
    list(
      query?: EmailsListQuery,
      options?: RequestOptions,
    ): Promise<EmailsListResult>;
    stream(
      query?: EmailsStreamQuery,
      options?: StreamOptions,
    ): AsyncGenerator<EmailStreamEvent, void, undefined>;
    get(emailId: string, options?: RequestOptions): Promise<EmailDetail>;
    readable(
      emailId: string,
      query?: EmailReadableQuery,
      options?: RequestOptions,
    ): Promise<EmailReadable>;
    conversation(
      emailId: string,
      query?: EmailConversationQuery,
      options?: RequestOptions,
    ): Promise<Conversation>;
  };
  send(input: SendInput, options?: RequestOptions): Promise<SendResult>;
  reply(
    email: Pick<ReceivedEmail, "id"> | string,
    input: ReplyInput,
    options?: RequestOptions,
  ): Promise<SendResult>;
  forward(
    email: Pick<ReceivedEmail, "id"> | string,
    input: ForwardInput,
    options?: RequestOptions,
  ): Promise<SendResult>;
  forwardSent(
    sentEmailId: string,
    input: ForwardInput,
    options?: RequestOptions,
  ): Promise<SendResult>;

  // Clock controls
  now(): Date;
  advanceTime(ms: number): void;
  setTime(dateOrMs: number | Date): void;

  // Agent lifecycle & claimed-address controls
  bindAgent(config?: FakeAgentConfig): AgentSelfSummary;
  unbindAgent(): void;
  pause(reason?: string): void;
  resume(): void;
  retire(): void;
  claimAddress(address: string, displayName: string): AgentSelfAddress;
  releaseAddress(address: string): void;

  // Fault injection
  failNext(
    operation: FakeOperationName,
    errorOrFn?: FakeFault,
    options?: FakeFaultOptions,
  ): void;
  /**
   * Convenience for `failNext(operation, errorOrFn, { afterCommit: true })`:
   * lets the server accept and commit the send (plus `completeClaim` and
   * `Idempotency-Key` replay state) and then throws as if the HTTP response
   * was lost on the network.
   */
  failNextAfterCommit(
    operation: "send" | "reply" | "forward" | "forwardSent",
    errorOrFn?: FakeFault,
  ): void;
  clearFaults(): void;

  // Inspection & seeding
  readonly sentEmails: readonly FakeSentEmailRecord[];
  readonly activities: readonly ThreadActivity[];
  readonly claims: readonly AgentClaim[];
  readonly changesLog: readonly Change[];
  readonly inboundEmails: readonly EmailSummary[];
  seedEmail(input: SeedEmailInput): SeedEmailResult;
  seedChange(change: Change): void;
  seedPrimitiveEvent(event: MailActivityEvent): void;
  reset(): void;
}

export function createFakePrimitiveClient(
  options?: FakePrimitiveClientOptions,
): FakePrimitiveClient {
  const orgId = options?.orgId ?? DEFAULT_ORG_ID;
  let clockOffsetMs = 0;
  let fixedTimeMs: number | null = null;

  const nowMs = (): number => {
    if (fixedTimeMs !== null) return fixedTimeMs + clockOffsetMs;
    if (options?.now) {
      const raw = options.now();
      return (raw instanceof Date ? raw.getTime() : raw) + clockOffsetMs;
    }
    return Date.now() + clockOffsetMs;
  };
  const nowIso = (): string => new Date(nowMs()).toISOString();

  type InternalAgent = {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    status: "active" | "paused" | "retired";
    paused_at: string | null;
    paused_reason: string | null;
    addresses: AgentSelfAddress[];
  };

  type StoredInbound = {
    summary: EmailSummary;
    text: string;
    html: string | null;
  };

  type QueuedFault = {
    fault: FakeFault;
    afterCommit: boolean;
  };

  let boundAgent: InternalAgent | null = null;
  const claimsList: AgentClaim[] = [];
  const activitiesList: ThreadActivity[] = [];
  const primitiveEventsList: MailActivityEvent[] = [];
  const sentEmailsList: FakeSentEmailRecord[] = [];
  const sendReplayCache = new Map<string, SendResult>();
  const inboundList: StoredInbound[] = [];
  const changesList: Change[] = [];
  const faultQueues = new Map<FakeOperationName, QueuedFault[]>();
  const streamListeners = new Set<() => void>();

  const notifyStreams = (): void => {
    for (const listener of [...streamListeners]) {
      listener();
    }
  };

  const waitForStreamUpdate = (signal?: AbortSignal): Promise<void> => {
    if (signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        streamListeners.delete(done);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      streamListeners.add(done);
      signal?.addEventListener("abort", done, { once: true });
    });
  };

  const buildInitialAgent = (
    cfg: FakeAgentConfig | null | undefined,
  ): InternalAgent | null => {
    if (cfg === null) return null;
    const status = cfg?.status ?? "active";
    return {
      id: cfg?.id ?? DEFAULT_AGENT_ID,
      slug: cfg?.slug ?? "test-agent",
      name: cfg?.name ?? "Test Agent",
      description: cfg?.description ?? null,
      status,
      paused_at:
        status === "paused"
          ? (cfg?.pausedAt ?? nowIso())
          : (cfg?.pausedAt ?? null),
      paused_reason:
        status === "paused"
          ? (cfg?.pausedReason ?? "Paused in test")
          : (cfg?.pausedReason ?? null),
      addresses: (cfg?.addresses ?? []).map((entry) => ({
        id: randomUUID(),
        address: entry.address.trim().toLowerCase(),
        display_name: entry.displayName.trim(),
        history_access_from: nowIso(),
      })),
    };
  };

  boundAgent = buildInitialAgent(options?.agent);

  const consumeFault = (
    op: FakeOperationName,
    args: unknown,
    afterCommit: boolean,
  ): void => {
    const queue = faultQueues.get(op);
    if (!queue || queue.length === 0) return;
    const head = queue[0];
    if (!head || head.afterCommit !== afterCommit) return;
    queue.shift();
    throw typeof head.fault === "function" ? head.fault(args) : head.fault;
  };

  /**
   * Matches API auth middleware: a paused or retired bound agent is rejected
   * on EVERY API call (reads and writes alike).
   */
  const assertAgentActive = (agent: InternalAgent | null): void => {
    if (!agent) return;
    if (agent.status === "paused") {
      throw apiError(
        403,
        "agent_paused",
        agent.paused_reason
          ? `This agent is paused: ${agent.paused_reason}`
          : "This agent is paused.",
        {
          agent_id: agent.id,
          paused_at: agent.paused_at,
          paused_reason: agent.paused_reason,
        },
      );
    }
    if (agent.status === "retired") {
      throw apiError(
        403,
        "agent_retired",
        "This agent identity has been retired.",
        { agent_id: agent.id },
      );
    }
  };

  const requireBoundAgent = (): InternalAgent => {
    if (!boundAgent) {
      throw apiError(
        403,
        "agent_binding_required",
        "This credential is not bound to a durable agent identity. Bind the credential to an agent before using /v1/agents/me/claims.",
      );
    }
    assertAgentActive(boundAgent);
    return boundAgent;
  };

  const agentSummary = (agent: InternalAgent): AgentSelfSummary => ({
    id: agent.id,
    org_id: orgId,
    slug: agent.slug,
    name: agent.name,
    description: agent.description,
    ownership_kind: "org",
    operator_kind: "internal",
    status: agent.status,
    paused_at: agent.paused_at,
    paused_reason: agent.paused_reason,
    addresses: agent.addresses.map((a) => ({ ...a })),
  });

  const actorForActivity = () => ({
    kind: "org_key",
    id: DEFAULT_KEY_ID,
    label: boundAgent?.name ?? "Test Key",
    ownership: "org_key" as const,
    owner_user_id: DEFAULT_OWNER_USER_ID,
    owner_label: "Test Owner",
    agent_id: boundAgent?.id ?? null,
    agent_connection_id: null,
    oauth_client_id: null,
  });

  const actorRefForClaim = () => ({
    kind: "org_key",
    id: DEFAULT_KEY_ID,
    label: boundAgent?.name ?? "Test Key",
  });

  const updateAgentClaimInternal = (
    claimId: string,
    input: UpdateAgentClaimInput,
    dryRunOnly = false,
  ): AgentClaim => {
    const agent = requireBoundAgent();
    if (input.if_revision !== undefined) {
      assertValidIfRevision(input.if_revision);
    }
    if (input.summary !== undefined) {
      assertValidSummary(input.summary);
    }
    if (input.run_id) {
      assertValidRunId(input.run_id);
    }
    if (typeof input.claim_ttl_seconds === "number") {
      assertValidClaimTtl(input.claim_ttl_seconds);
    }
    if (typeof input.retain_seconds === "number") {
      assertValidRetainSeconds(input.retain_seconds);
    }

    const idx = claimsList.findIndex(
      (c) => c.id === claimId && c.agent_id === agent.id,
    );
    const existing = idx >= 0 ? claimsList[idx] : undefined;
    if (!existing) {
      throw apiError(404, "not_found", "Agent claim not found.");
    }
    if (
      input.if_revision !== undefined &&
      existing.revision !== input.if_revision
    ) {
      throw apiError(
        409,
        "conflict",
        `Claim revision mismatch: expected ${input.if_revision}, current is ${existing.revision}.`,
        {
          reason: "revision_mismatch",
          expected_revision: input.if_revision,
          current_revision: existing.revision,
          claim: structuredClone(existing),
        },
      );
    }

    const nextStatus = input.status ?? existing.status;
    if (
      typeof input.claim_ttl_seconds === "number" &&
      nextStatus !== "started"
    ) {
      throw apiError(
        400,
        "validation_error",
        "claim_ttl_seconds can only be set when status is started.",
      );
    }

    const ts = nowMs();
    const iso = new Date(ts).toISOString();
    const nextSummary =
      input.summary !== undefined ? input.summary.trim() : existing.summary;
    const recordHistory =
      nextStatus !== existing.status || nextSummary !== existing.summary;
    const history = recordHistory
      ? [
          ...existing.status_history,
          {
            status: existing.status,
            summary: existing.summary,
            changed_at: existing.updated_at,
            actor_kind: existing.updated_by?.kind ?? existing.actor.kind,
            actor_id: existing.updated_by?.id ?? existing.actor.id,
            actor_label: existing.updated_by?.label ?? existing.actor.label,
          },
        ]
      : [...existing.status_history];

    const nextClaimExpiresAt =
      nextStatus !== "started"
        ? null
        : input.claim_ttl_seconds === null
          ? null
          : typeof input.claim_ttl_seconds === "number"
            ? new Date(ts + input.claim_ttl_seconds * 1000).toISOString()
            : existing.claim_expires_at;

    const updated: AgentClaim = {
      ...existing,
      status: nextStatus,
      summary: nextSummary,
      detail: input.detail !== undefined ? input.detail : existing.detail,
      data:
        input.data !== undefined ? structuredClone(input.data) : existing.data,
      run_id: input.run_id !== undefined ? input.run_id : existing.run_id,
      trace_url:
        input.trace_url !== undefined ? input.trace_url : existing.trace_url,
      activity_id:
        input.activity_id !== undefined
          ? input.activity_id
          : existing.activity_id,
      sent_email_id:
        input.sent_email_id !== undefined
          ? input.sent_email_id
          : existing.sent_email_id,
      revision: existing.revision + 1,
      status_history: history,
      completed_at: TERMINAL_STATUSES.has(nextStatus)
        ? nextStatus === existing.status && existing.completed_at
          ? existing.completed_at
          : iso
        : null,
      claim_expires_at: nextClaimExpiresAt,
      retain_until: computeNextRetainUntil(
        existing.retain_until,
        nextStatus,
        input.retain_seconds,
        ts,
      ),
      updated_by: actorRefForClaim(),
      updated_at: iso,
    };

    if (!dryRunOnly) {
      claimsList[idx] = updated;
    }
    return structuredClone(updated);
  };

  const updateThreadActivityInternal = (
    threadId: string,
    activityId: string,
    input: UpdateThreadActivityInput & { sent_email_id?: string | null },
    dryRunOnly = false,
  ): ThreadActivity => {
    assertAgentActive(boundAgent);
    if (input.if_revision !== undefined) {
      assertValidIfRevision(input.if_revision);
    }
    if (input.summary !== undefined) {
      assertValidSummary(input.summary);
    }
    if (input.run_id) {
      assertValidRunId(input.run_id);
    }
    if (typeof input.claim_ttl_seconds === "number") {
      assertValidClaimTtl(input.claim_ttl_seconds);
    }

    const idx = activitiesList.findIndex(
      (a) => a.thread_id === threadId && a.id === activityId,
    );
    const existing = idx >= 0 ? activitiesList[idx] : undefined;
    if (!existing) {
      throw apiError(404, "not_found", "Thread activity not found.");
    }
    if (
      input.if_revision !== undefined &&
      existing.revision !== input.if_revision
    ) {
      throw apiError(
        409,
        "conflict",
        `Activity revision mismatch: expected ${input.if_revision}, current is ${existing.revision}.`,
        {
          reason: "revision_mismatch",
          expected_revision: input.if_revision,
          current_revision: existing.revision,
          activity: structuredClone(existing),
        },
      );
    }

    const nextStatus = input.status ?? existing.status;
    if (
      typeof input.claim_ttl_seconds === "number" &&
      nextStatus !== "started"
    ) {
      throw apiError(
        400,
        "validation_error",
        "claim_ttl_seconds can only be set when status is started.",
      );
    }

    const ts = nowMs();
    const iso = new Date(ts).toISOString();
    const nextSummary =
      input.summary !== undefined ? input.summary.trim() : existing.summary;
    const recordHistory =
      nextStatus !== existing.status || nextSummary !== existing.summary;
    const history = recordHistory
      ? [
          ...existing.status_history,
          {
            status: existing.status,
            summary: existing.summary,
            changed_at: existing.updated_at,
            actor_kind: existing.updated_by?.kind ?? existing.actor.kind,
            actor_id: existing.updated_by?.id ?? existing.actor.id,
            actor_label: existing.updated_by?.label ?? existing.actor.label,
          },
        ]
      : [...existing.status_history];

    const nextClaimExpiresAt =
      nextStatus !== "started"
        ? null
        : input.claim_ttl_seconds === null
          ? null
          : typeof input.claim_ttl_seconds === "number"
            ? new Date(ts + input.claim_ttl_seconds * 1000).toISOString()
            : existing.claim_expires_at;

    const updated: ThreadActivity = {
      ...existing,
      status: nextStatus,
      summary: nextSummary,
      detail: input.detail !== undefined ? input.detail : existing.detail,
      external_ref:
        input.external_ref !== undefined
          ? input.external_ref
          : existing.external_ref,
      data:
        input.data !== undefined ? structuredClone(input.data) : existing.data,
      run_id: input.run_id !== undefined ? input.run_id : existing.run_id,
      trace_url:
        input.trace_url !== undefined ? input.trace_url : existing.trace_url,
      visibility: input.visibility ?? existing.visibility,
      sent_email_id:
        input.sent_email_id !== undefined
          ? input.sent_email_id
          : existing.sent_email_id,
      revision: existing.revision + 1,
      status_history: history,
      completed_at: TERMINAL_STATUSES.has(nextStatus)
        ? nextStatus === existing.status && existing.completed_at
          ? existing.completed_at
          : iso
        : null,
      claim_expires_at: nextClaimExpiresAt,
      updated_by: actorRefForClaim(),
      updated_at: iso,
    };

    if (!dryRunOnly) {
      activitiesList[idx] = updated;
    }
    return structuredClone(updated);
  };

  const resolveClaimedFrom = (rawFrom: string): string => {
    const parsed = parseFromDisplayAndAddress(rawFrom);
    const claimed = boundAgent?.addresses.find(
      (a) => a.address === parsed.address,
    );
    if (!claimed) return rawFrom;
    if (!parsed.displayName) {
      return formatClaimedFrom(claimed.display_name, claimed.address);
    }
    if (parsed.displayName.trim() !== claimed.display_name.trim()) {
      throw apiError(
        403,
        "display_name_mismatch",
        `Address ${claimed.address} is claimed with display name "${claimed.display_name}". Send with the bare address or the exact claimed display name.`,
        {
          address: claimed.address,
          expected_display_name: claimed.display_name,
          provided_display_name: parsed.displayName,
        },
      );
    }
    return rawFrom;
  };

  const executeSend = (
    op: "send" | "reply" | "forward" | "forwardSent",
    params: {
      from: string;
      to: string[];
      cc: string[];
      bcc: string[];
      subject: string;
      bodyText: string | null;
      bodyHtml: string | null;
      headers: Record<string, string>;
      scheduledAt?: string;
      repeat?: unknown;
      completeClaim?: SendCompleteClaim;
      threadId?: string;
      inReplyToEmailId?: string | null;
    },
    options?: RequestOptions,
  ): SendResult => {
    // 1. Auth middleware runs before everything else.
    assertAgentActive(boundAgent);

    // 2. Request validation.
    if (!params.bodyText && !params.bodyHtml) {
      throw apiError(
        400,
        "validation_error",
        "one of body_text or body_html is required",
      );
    }
    if (options?.idempotencyKey !== undefined) {
      assertValidIdempotencyKey(options.idempotencyKey, "Idempotency-Key");
    }
    if (params.completeClaim) {
      if (params.scheduledAt !== undefined) {
        throw apiError(
          400,
          "validation_error",
          "complete_claim cannot be combined with scheduled_at; it is checked and completed when the request is accepted",
        );
      }
      if (params.repeat !== undefined) {
        throw apiError(
          400,
          "validation_error",
          "complete_claim cannot be combined with repeat; it is checked and completed when the request is accepted",
        );
      }
    }

    // 3. Idempotent replay wins over the revision fence!
    const idemKey = options?.idempotencyKey?.trim() || null;
    if (idemKey) {
      const cached = sendReplayCache.get(idemKey);
      if (cached) {
        return {
          ...structuredClone(cached),
          idempotentReplay: true,
          idempotency: {
            replayed: true,
            keySource: "explicit",
            originalSentEmailId: cached.id,
            originalCreatedAt:
              sentEmailsList.find((s) => s.id === cached.id)?.createdAt ?? null,
            windowSeconds: null,
          },
          dedupReason: "content_hash_match",
        };
      }
    }

    // 4. Claimed-address display name enforcement.
    const effectiveFrom = resolveClaimedFrom(params.from);

    // 5. Pre-validate completeClaim atomically (throws before committing sent email).
    const sentId = randomUUID();
    const threadId = params.threadId ?? randomUUID();
    if (params.completeClaim) {
      if (params.completeClaim.kind === "agent") {
        updateAgentClaimInternal(
          params.completeClaim.claim_id,
          {
            if_revision: params.completeClaim.if_revision,
            status: params.completeClaim.status ?? "succeeded",
            ...(params.completeClaim.summary !== undefined
              ? { summary: params.completeClaim.summary }
              : {}),
            ...(params.completeClaim.detail !== undefined
              ? { detail: params.completeClaim.detail }
              : {}),
            ...(params.completeClaim.data !== undefined
              ? { data: params.completeClaim.data }
              : {}),
            ...(params.completeClaim.activity_id !== undefined
              ? { activity_id: params.completeClaim.activity_id }
              : {}),
            ...(params.completeClaim.retain_seconds !== undefined
              ? { retain_seconds: params.completeClaim.retain_seconds }
              : {}),
            sent_email_id: sentId,
          },
          true,
        );
      } else {
        updateThreadActivityInternal(
          params.completeClaim.thread_id,
          params.completeClaim.activity_id,
          {
            if_revision: params.completeClaim.if_revision,
            status: params.completeClaim.status ?? "succeeded",
            ...(params.completeClaim.summary !== undefined
              ? { summary: params.completeClaim.summary }
              : {}),
            ...(params.completeClaim.detail !== undefined
              ? { detail: params.completeClaim.detail }
              : {}),
            ...(params.completeClaim.data !== undefined
              ? { data: params.completeClaim.data }
              : {}),
            ...(params.completeClaim.thread_id.toLowerCase() ===
            threadId.toLowerCase()
              ? { sent_email_id: sentId }
              : {}),
          },
          true,
        );
      }
    }

    // 6. Commit sent email and claim completion together.
    const iso = nowIso();
    const messageId = `<${sentId}@fake.primitive.test>`;
    const record: FakeSentEmailRecord = {
      id: sentId,
      threadId,
      messageId,
      from: effectiveFrom,
      rawFrom: params.from,
      to: params.to,
      cc: params.cc,
      bcc: params.bcc,
      subject: params.subject,
      bodyText: params.bodyText,
      bodyHtml: params.bodyHtml,
      headers: { ...params.headers },
      idempotencyKey: idemKey,
      completeClaim: params.completeClaim
        ? structuredClone(params.completeClaim)
        : null,
      inReplyToEmailId: params.inReplyToEmailId ?? null,
      createdAt: iso,
    };
    sentEmailsList.push(record);

    if (params.completeClaim) {
      if (params.completeClaim.kind === "agent") {
        updateAgentClaimInternal(params.completeClaim.claim_id, {
          if_revision: params.completeClaim.if_revision,
          status: params.completeClaim.status ?? "succeeded",
          ...(params.completeClaim.summary !== undefined
            ? { summary: params.completeClaim.summary }
            : {}),
          ...(params.completeClaim.detail !== undefined
            ? { detail: params.completeClaim.detail }
            : {}),
          ...(params.completeClaim.data !== undefined
            ? { data: params.completeClaim.data }
            : {}),
          ...(params.completeClaim.activity_id !== undefined
            ? { activity_id: params.completeClaim.activity_id }
            : {}),
          ...(params.completeClaim.retain_seconds !== undefined
            ? { retain_seconds: params.completeClaim.retain_seconds }
            : {}),
          sent_email_id: sentId,
        });
      } else {
        updateThreadActivityInternal(
          params.completeClaim.thread_id,
          params.completeClaim.activity_id,
          {
            if_revision: params.completeClaim.if_revision,
            status: params.completeClaim.status ?? "succeeded",
            ...(params.completeClaim.summary !== undefined
              ? { summary: params.completeClaim.summary }
              : {}),
            ...(params.completeClaim.detail !== undefined
              ? { detail: params.completeClaim.detail }
              : {}),
            ...(params.completeClaim.data !== undefined
              ? { data: params.completeClaim.data }
              : {}),
            ...(params.completeClaim.thread_id.toLowerCase() ===
            threadId.toLowerCase()
              ? { sent_email_id: sentId }
              : {}),
          },
        );
      }
    }

    const result: SendResult = {
      id: sentId,
      status: params.scheduledAt ? "scheduled" : "submitted_to_agent",
      from: parseFromDisplayAndAddress(effectiveFrom).address,
      queueId: params.scheduledAt ? null : `q-${sentId.slice(0, 8)}`,
      accepted: [...params.to, ...params.cc, ...params.bcc],
      rejected: [],
      clientIdempotencyKey: idemKey,
      requestId: `req-${sentId.slice(0, 8)}`,
      contentHash: `fake-${sentId.replace(/-/g, "")}`,
      idempotentReplay: false,
    };

    if (idemKey) {
      sendReplayCache.set(idemKey, structuredClone(result));
    }

    // 7. Post-commit fault injection: simulates a dropped response after the
    // server has already committed the send and advanced the claim.
    consumeFault(op, { params, options, result }, true);

    return result;
  };

  const filterActivities = (
    items: ThreadActivity[],
    query: {
      thread_id?: string;
      email_id?: string;
      sent_email_id?: string;
      kind?: string;
      status?: string;
      attention?: "true" | "false";
      action?: string;
      actor_type?: "agent" | "human";
      agent_id?: string;
      run_id?: string;
      ref_system?: string;
      ref_id?: string;
      since?: string;
      until?: string;
    },
  ): ThreadActivity[] => {
    if (query.ref_id !== undefined && query.ref_system === undefined) {
      throw apiError(
        400,
        "validation_error",
        "ref_system is required when filtering by ref_id.",
      );
    }
    const statusSet = query.status
      ? new Set(query.status.split(",").map((s) => s.trim()))
      : null;
    const sinceMs = query.since ? Date.parse(query.since) : null;
    const untilMs = query.until ? Date.parse(query.until) : null;

    return items.filter((item) => {
      if (query.thread_id && item.thread_id !== query.thread_id) return false;
      if (query.email_id && item.email_id !== query.email_id) return false;
      if (query.sent_email_id && item.sent_email_id !== query.sent_email_id) {
        return false;
      }
      if (query.kind && item.kind !== query.kind) return false;
      if (statusSet && !statusSet.has(item.status)) return false;
      if (
        query.attention === "true" &&
        item.status !== "failed" &&
        item.status !== "needs_review"
      ) {
        return false;
      }
      if (query.action && item.action !== query.action) return false;
      if (
        query.actor_type &&
        activityActorType(item.actor) !== query.actor_type
      )
        return false;
      if (query.agent_id && item.actor.agent_id !== query.agent_id)
        return false;
      if (query.run_id && item.run_id !== query.run_id) return false;
      if (query.ref_system) {
        if (
          !item.external_ref ||
          item.external_ref.system !== query.ref_system
        ) {
          return false;
        }
        if (query.ref_id && item.external_ref.id !== query.ref_id) {
          return false;
        }
      }
      const occurred = Date.parse(item.occurred_at);
      if (sinceMs !== null && occurred < sinceMs) return false;
      if (untilMs !== null && occurred > untilMs) return false;
      return true;
    });
  };

  const logThreadActivity = (
    threadId: string,
    input: CreateThreadActivityInput,
    options?: RequestOptions,
  ): CreateThreadActivityResult => {
    assertAgentActive(boundAgent);
    const trimmedSummary = assertValidSummary(input.summary);
    if (input.action !== undefined) {
      assertValidActionSlug(input.action);
    }
    if (input.run_id) {
      assertValidRunId(input.run_id);
    }
    if (typeof input.claim_ttl_seconds === "number") {
      assertValidClaimTtl(input.claim_ttl_seconds);
    }
    const key = input.idempotency_key ?? options?.idempotencyKey ?? null;
    if (key !== null) {
      assertValidIdempotencyKey(key);
    }

    const ts = nowMs();
    const iso = new Date(ts).toISOString();
    const kind = input.kind ?? (input.action ? "action" : "note");
    const action = input.action ?? (kind === "handoff" ? "handoff" : "note");
    const status: ThreadActivityStatus =
      input.status ?? (kind === "handoff" ? "needs_review" : "succeeded");

    if (typeof input.claim_ttl_seconds === "number" && status !== "started") {
      throw apiError(
        400,
        "validation_error",
        "claim_ttl_seconds can only be set when status is started.",
      );
    }

    if (key) {
      const existingIdx = activitiesList.findIndex(
        (a) =>
          a.thread_id === threadId &&
          a.idempotency_key === key &&
          (boundAgent
            ? a.actor.agent_id === boundAgent.id
            : a.actor.id === DEFAULT_KEY_ID),
      );
      const existing =
        existingIdx >= 0 ? activitiesList[existingIdx] : undefined;
      if (existing) {
        if (input.if_absent) {
          const canTakeOverLease = isExpiredStarted(
            existing,
            input.claim_ttl_seconds,
            ts,
          );
          const canReclaimStatus = Boolean(
            input.reclaim_statuses?.includes(
              existing.status as "failed" | "needs_review",
            ),
          );
          if (!canTakeOverLease && !canReclaimStatus) {
            throw apiError(
              409,
              "conflict",
              "An activity with this idempotency_key already exists on this thread.",
              {
                reason: "activity_exists",
                activity: structuredClone(existing),
              },
            );
          }
        }
        const updated = updateThreadActivityInternal(threadId, existing.id, {
          status,
          summary: trimmedSummary,
          ...(input.detail !== undefined ? { detail: input.detail } : {}),
          ...(input.external_ref !== undefined
            ? { external_ref: input.external_ref }
            : {}),
          ...(input.data !== undefined ? { data: input.data } : {}),
          ...(input.run_id !== undefined ? { run_id: input.run_id } : {}),
          ...(input.trace_url !== undefined
            ? { trace_url: input.trace_url }
            : {}),
          ...(input.claim_ttl_seconds !== undefined
            ? { claim_ttl_seconds: input.claim_ttl_seconds }
            : {}),
        });
        return { activity: updated, updated: true };
      }
    }

    const created: ThreadActivity = {
      id: randomUUID(),
      source: "agent",
      thread_id: threadId,
      email_id: input.email_id ?? null,
      sent_email_id: input.sent_email_id ?? null,
      actor: actorForActivity(),
      kind,
      action,
      status,
      summary: trimmedSummary,
      detail: input.detail ?? null,
      external_ref: input.external_ref ?? null,
      data: input.data ? structuredClone(input.data) : {},
      run_id: input.run_id ?? options?.runId ?? null,
      trace_url: input.trace_url ?? null,
      idempotency_key: key,
      visibility: input.visibility ?? "thread",
      revision: 1,
      status_history: [],
      started_at: iso,
      completed_at: TERMINAL_STATUSES.has(status) ? iso : null,
      claim_expires_at:
        status === "started" && typeof input.claim_ttl_seconds === "number"
          ? new Date(ts + input.claim_ttl_seconds * 1000).toISOString()
          : null,
      updated_by: null,
      created_at: iso,
      updated_at: iso,
      occurred_at: iso,
    };
    activitiesList.push(created);
    return { activity: structuredClone(created), updated: false };
  };

  const expandChangeMessage = (change: Change): ChangeMessage | null => {
    if (change.kind === "email.visible" || change.kind === "email.updated") {
      if (!change.email_id) return null;
      const found = inboundList.find((e) => e.summary.id === change.email_id);
      if (!found) return null;
      return {
        ...structuredClone(found.summary),
        direction: "inbound",
      };
    }
    return null;
  };

  const buildActivitySummary = (
    threadId: string | null | undefined,
  ): ThreadActivitySummary | null => {
    if (!threadId) return null;
    const rows = activitiesList.filter((a) => a.thread_id === threadId);
    if (rows.length === 0) return null;
    const ts = nowMs();
    const isRowAttention = (row: ThreadActivity): boolean =>
      row.status === "failed" ||
      row.status === "needs_review" ||
      (row.status === "started" &&
        typeof row.claim_expires_at === "string" &&
        Date.parse(row.claim_expires_at) <= ts);
    const rank = (row: ThreadActivity): number => {
      if (row.status === "failed") return 6;
      if (row.status === "needs_review") return 5;
      if (isRowAttention(row)) return 4;
      if (row.status === "started") return 3;
      if (row.status === "succeeded") return 2;
      return 1;
    };
    const sorted = [...rows].sort((a, b) => {
      const rDiff = rank(b) - rank(a);
      if (rDiff !== 0) return rDiff;
      return Date.parse(b.updated_at) - Date.parse(a.updated_at);
    });
    const top = sorted[0];
    if (!top) return null;
    const attentionCount = rows.filter(isRowAttention).length;
    return {
      status: top.status,
      action: top.action,
      summary: top.summary,
      actor_label: top.actor.label ?? top.actor.kind,
      actor_ownership: top.actor.ownership,
      agent_id: top.actor.agent_id ?? null,
      updated_at: top.updated_at,
      needs_attention: attentionCount > 0,
      count: rows.length,
      attention_count: attentionCount,
    };
  };

  const buildWorklogForAgent = (
    agentId: string,
    query?: AgentWorklogQuery,
  ): AgentWorklogResult => {
    const kindFilter = query?.kind ?? "all";
    const statusFilter = query?.status;
    const actionFilter = query?.action;
    const sinceMs = query?.since ? Date.parse(query.since) : null;
    const items: AgentWorklogItem[] = [];

    if (kindFilter === "all" || kindFilter === "claim") {
      for (const c of claimsList) {
        if (c.agent_id !== agentId) continue;
        items.push({
          id: c.id,
          kind: "claim",
          created_at: c.created_at,
          updated_at: c.updated_at,
          status: c.status,
          action: c.action,
          summary: c.summary,
          detail: c.detail,
          thread_id: null,
          email_id: null,
          sent_email_id: c.sent_email_id,
          claim_id: c.id,
          external_ref: null,
          run_id: c.run_id,
          from_address: null,
          to_addresses: null,
          subject: null,
        });
      }
    }

    if (kindFilter === "all" || kindFilter === "activity") {
      for (const a of activitiesList) {
        if (a.actor.agent_id !== agentId) continue;
        items.push({
          id: a.id,
          kind: "activity",
          created_at: a.created_at,
          updated_at: a.updated_at,
          status: a.status,
          action: a.action,
          summary: a.summary,
          detail: a.detail,
          thread_id: a.thread_id,
          email_id: a.email_id,
          sent_email_id: a.sent_email_id,
          claim_id: null,
          external_ref: a.external_ref
            ? {
                system: a.external_ref.system,
                id: a.external_ref.id ?? "",
                url: a.external_ref.url ?? null,
              }
            : null,
          run_id: a.run_id,
          from_address: null,
          to_addresses: null,
          subject: null,
        });
      }
    }

    if (
      (kindFilter === "all" || kindFilter === "sent") &&
      !statusFilter &&
      boundAgent?.id === agentId
    ) {
      for (const s of sentEmailsList) {
        items.push({
          id: s.id,
          kind: "sent",
          created_at: s.createdAt,
          updated_at: s.createdAt,
          status: "succeeded",
          action: s.inReplyToEmailId ? "email.replied" : "email.sent",
          summary: s.subject,
          detail: null,
          thread_id: s.threadId,
          email_id: s.inReplyToEmailId,
          sent_email_id: s.id,
          claim_id: null,
          external_ref: null,
          run_id: null,
          from_address: s.from,
          to_addresses: [...s.to],
          subject: s.subject,
        });
      }
    }

    const filtered = items
      .filter((item) => (statusFilter ? item.status === statusFilter : true))
      .filter((item) => (actionFilter ? item.action === actionFilter : true))
      .filter((item) =>
        sinceMs !== null ? Date.parse(item.created_at) >= sinceMs : true,
      )
      .sort((a, b) => {
        const diff = Date.parse(b.created_at) - Date.parse(a.created_at);
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      });
    const { page, nextCursor, hasMore } = paginateSlice(
      filtered,
      query?.limit ?? 50,
      query?.cursor,
    );
    return {
      items: page.map((item) => structuredClone(item)),
      next_cursor: nextCursor,
      has_more: hasMore,
    };
  };

  const fake: FakePrimitiveClient = {
    agents: {
      async me(options?: RequestOptions): Promise<AgentSelfSummary> {
        consumeFault("agents.me", { options }, false);
        const agent = requireBoundAgent();
        return agentSummary(agent);
      },
      async worklog(
        query?: AgentWorklogQuery,
        options?: RequestOptions,
      ): Promise<AgentWorklogResult> {
        consumeFault("agents.worklog", { query, options }, false);
        const agent = requireBoundAgent();
        return buildWorklogForAgent(agent.id, query);
      },
      async worklogForAgent(
        agentId: string,
        query?: AgentWorklogQuery,
        options?: RequestOptions,
      ): Promise<AgentWorklogResult> {
        consumeFault("agents.worklog", { agentId, query, options }, false);
        assertAgentActive(boundAgent);
        return buildWorklogForAgent(agentId, query);
      },
      claims: {
        async claim(
          input: CreateAgentClaimInput,
          options?: RequestOptions,
        ): Promise<AgentClaimWriteResult> {
          consumeFault("agents.claims.claim", { input, options }, false);
          const agent = requireBoundAgent();
          assertValidIdempotencyKey(input.idempotency_key);
          assertValidActionSlug(input.action);
          const trimmedSummary = assertValidSummary(input.summary);
          if (input.run_id) {
            assertValidRunId(input.run_id);
          }
          if (typeof input.claim_ttl_seconds === "number") {
            assertValidClaimTtl(input.claim_ttl_seconds);
          }
          if (typeof input.retain_seconds === "number") {
            assertValidRetainSeconds(input.retain_seconds);
          }

          const ts = nowMs();
          const iso = new Date(ts).toISOString();
          const status: ThreadActivityStatus = input.status ?? "started";

          if (
            typeof input.claim_ttl_seconds === "number" &&
            status !== "started"
          ) {
            throw apiError(
              400,
              "validation_error",
              "claim_ttl_seconds can only be set when status is started.",
            );
          }

          const existingIdx = claimsList.findIndex(
            (c) =>
              c.agent_id === agent.id &&
              c.idempotency_key === input.idempotency_key,
          );
          const existing =
            existingIdx >= 0 ? claimsList[existingIdx] : undefined;
          const claimTtl = effectiveAgentClaimTtl(input, status);
          if (existing) {
            if (isExpiredRetainedClaim(existing, ts)) {
              claimsList.splice(existingIdx, 1);
            } else {
              if (input.if_absent) {
                const canTakeOverLease = isExpiredAgentClaimLease(existing, ts);
                const canReclaimStatus = Boolean(
                  input.reclaim_statuses?.includes(
                    existing.status as "failed" | "needs_review",
                  ),
                );
                if (!canTakeOverLease && !canReclaimStatus) {
                  throw apiError(
                    409,
                    "conflict",
                    "A claim with this idempotency_key already exists for this agent.",
                    {
                      reason: "claim_exists",
                      claim: structuredClone(existing),
                    },
                  );
                }
              }
              const updated = updateAgentClaimInternal(existing.id, {
                status,
                summary: trimmedSummary,
                ...(input.detail !== undefined ? { detail: input.detail } : {}),
                ...(input.data !== undefined ? { data: input.data } : {}),
                ...(input.run_id !== undefined ? { run_id: input.run_id } : {}),
                ...(input.trace_url !== undefined
                  ? { trace_url: input.trace_url }
                  : {}),
                ...(input.activity_id !== undefined
                  ? { activity_id: input.activity_id }
                  : {}),
                ...(input.sent_email_id !== undefined
                  ? { sent_email_id: input.sent_email_id }
                  : {}),
                ...(claimTtl !== undefined
                  ? { claim_ttl_seconds: claimTtl }
                  : {}),
                ...(input.retain_seconds !== undefined
                  ? { retain_seconds: input.retain_seconds }
                  : {}),
              });
              return { claim: updated, updated: true };
            }
          }

          const retainUntil =
            typeof input.retain_seconds === "number"
              ? new Date(ts + input.retain_seconds * 1000).toISOString()
              : TERMINAL_STATUSES.has(status)
                ? new Date(ts + DEFAULT_RETAIN_SECONDS * 1000).toISOString()
                : null;

          const created: AgentClaim = {
            id: randomUUID(),
            org_id: orgId,
            agent_id: agent.id,
            idempotency_key: input.idempotency_key,
            action: input.action,
            status,
            summary: trimmedSummary,
            detail: input.detail ?? null,
            data: input.data ? structuredClone(input.data) : {},
            run_id: input.run_id ?? options?.runId ?? null,
            trace_url: input.trace_url ?? null,
            activity_id: input.activity_id ?? null,
            sent_email_id: input.sent_email_id ?? null,
            revision: 1,
            status_history: [],
            started_at: iso,
            completed_at: TERMINAL_STATUSES.has(status) ? iso : null,
            claim_expires_at:
              status === "started" && typeof claimTtl === "number"
                ? new Date(ts + claimTtl * 1000).toISOString()
                : null,
            retain_until: retainUntil,
            actor: actorRefForClaim(),
            updated_by: null,
            created_at: iso,
            updated_at: iso,
          };
          claimsList.push(created);
          return { claim: structuredClone(created), updated: false };
        },

        async list(
          query?: AgentClaimsListQuery,
          options?: RequestOptions,
        ): Promise<ListAgentClaimsResult> {
          consumeFault("agents.claims.list", { query, options }, false);
          const agent = requireBoundAgent();
          const ts = nowMs();
          const statusSet = query?.status
            ? new Set(query.status.split(",").map((s) => s.trim()))
            : null;
          const filtered = claimsList
            .filter((c) => c.agent_id === agent.id)
            .filter((c) =>
              query?.include_expired === "true"
                ? true
                : !isExpiredRetainedClaim(c, ts),
            )
            .filter((c) => (statusSet ? statusSet.has(c.status) : true))
            .filter((c) => (query?.action ? c.action === query.action : true))
            .filter((c) =>
              query?.key_prefix
                ? c.idempotency_key.startsWith(query.key_prefix)
                : true,
            )
            .sort((a, b) => {
              const diff = Date.parse(b.updated_at) - Date.parse(a.updated_at);
              return diff !== 0 ? diff : b.id.localeCompare(a.id);
            });
          const { page, nextCursor } = paginateSlice(
            filtered,
            query?.limit ?? 50,
            query?.cursor,
          );
          return {
            claims: page.map((c) => structuredClone(c)),
            next_cursor: nextCursor,
          };
        },

        async get(
          claimId: string,
          options?: RequestOptions,
        ): Promise<AgentClaim> {
          consumeFault("agents.claims.get", { claimId, options }, false);
          const agent = requireBoundAgent();
          const found = claimsList.find(
            (c) => c.id === claimId && c.agent_id === agent.id,
          );
          if (!found) {
            throw apiError(404, "not_found", "Agent claim not found.");
          }
          return structuredClone(found);
        },

        async update(
          claimId: string,
          input: UpdateAgentClaimInput,
          options?: RequestOptions,
        ): Promise<AgentClaim> {
          consumeFault(
            "agents.claims.update",
            { claimId, input, options },
            false,
          );
          return updateAgentClaimInternal(claimId, input);
        },

        async listForAgent(
          agentId: string,
          query?: AgentClaimsListQuery,
        ): Promise<ListAgentClaimsResult> {
          assertAgentActive(boundAgent);
          const ts = nowMs();
          const statusSet = query?.status
            ? new Set(query.status.split(",").map((s) => s.trim()))
            : null;
          const filtered = claimsList
            .filter((c) => c.agent_id === agentId)
            .filter((c) =>
              query?.include_expired === "true"
                ? true
                : !isExpiredRetainedClaim(c, ts),
            )
            .filter((c) => (statusSet ? statusSet.has(c.status) : true))
            .filter((c) => (query?.action ? c.action === query.action : true))
            .filter((c) =>
              query?.key_prefix
                ? c.idempotency_key.startsWith(query.key_prefix)
                : true,
            )
            .sort((a, b) => {
              const diff = Date.parse(b.updated_at) - Date.parse(a.updated_at);
              return diff !== 0 ? diff : b.id.localeCompare(a.id);
            });
          const { page, nextCursor } = paginateSlice(
            filtered,
            query?.limit ?? 50,
            query?.cursor,
          );
          return {
            claims: page.map((c) => structuredClone(c)),
            next_cursor: nextCursor,
          };
        },

        async getForAgent(
          agentId: string,
          claimId: string,
        ): Promise<AgentClaim> {
          assertAgentActive(boundAgent);
          const found = claimsList.find(
            (c) => c.agent_id === agentId && c.id === claimId,
          );
          if (!found) {
            throw apiError(404, "not_found", "Agent claim not found.");
          }
          return structuredClone(found);
        },
      },
    },

    activity: {
      async logThread(
        threadId: string,
        input: CreateThreadActivityInput,
        options?: RequestOptions,
      ): Promise<CreateThreadActivityResult> {
        consumeFault("activity.logThread", { threadId, input, options }, false);
        return logThreadActivity(threadId, input, options);
      },

      async logEmail(
        emailId: string,
        input: CreateEmailActivityInput,
        options?: RequestOptions,
      ): Promise<CreateThreadActivityResult> {
        consumeFault("activity.logEmail", { emailId, input, options }, false);
        assertAgentActive(boundAgent);
        const inbound = inboundList.find((e) => e.summary.id === emailId);
        if (!inbound?.summary.thread_id) {
          throw apiError(404, "not_found", "Email not found.");
        }
        return logThreadActivity(
          inbound.summary.thread_id,
          { ...input, email_id: emailId },
          options,
        );
      },

      async update(
        threadId: string,
        activityId: string,
        input: UpdateThreadActivityInput,
        options?: RequestOptions,
      ): Promise<UpdateThreadActivityResult> {
        consumeFault(
          "activity.update",
          { threadId, activityId, input, options },
          false,
        );
        return {
          activity: updateThreadActivityInternal(threadId, activityId, input),
        };
      },

      timeline: (async (
        threadId: string,
        query?: ThreadTimelineQuery,
        options?: RequestOptions,
      ): Promise<ThreadTimelineResult> => {
        consumeFault("activity.timeline", { threadId, query, options }, false);
        assertAgentActive(boundAgent);
        const q = query ?? {};
        const includeAgent = q.source !== "primitive";
        const includePrimitive =
          q.source !== "agent" &&
          !q.kind &&
          !q.status &&
          !q.attention &&
          !q.ref_system &&
          !q.ref_id;

        const agentItems: ThreadTimelineItem[] = includeAgent
          ? filterActivities(activitiesList, { ...q, thread_id: threadId })
          : [];
        const primitiveItems: ThreadTimelineItem[] = includePrimitive
          ? primitiveEventsList.filter((e) => e.thread_id === threadId)
          : [];
        const merged = [...primitiveItems, ...agentItems].sort((a, b) => {
          const diff = Date.parse(a.occurred_at) - Date.parse(b.occurred_at);
          if (diff !== 0) return q.order === "asc" ? diff : -diff;
          return q.order === "asc"
            ? a.id.localeCompare(b.id)
            : b.id.localeCompare(a.id);
        });
        const { page, nextCursor } = paginateSlice(
          merged,
          q.limit ?? 50,
          q.cursor,
        );
        return {
          thread_id: threadId,
          items: page.map((i) => structuredClone(i)),
          next_cursor: nextCursor,
        };
      }) as FakePrimitiveClient["activity"]["timeline"],

      list: (async (
        query?: OrgMailActivityQuery,
        options?: RequestOptions,
      ): Promise<OrgMailActivityResult> => {
        consumeFault("activity.list", { query, options }, false);
        assertAgentActive(boundAgent);
        const q = query ?? {};
        const includeAgent = q.source !== "primitive";
        const includePrimitive =
          q.source !== "agent" &&
          !q.kind &&
          !q.status &&
          !q.attention &&
          !q.ref_system &&
          !q.ref_id;

        const agentItems: ThreadTimelineItem[] = includeAgent
          ? filterActivities(activitiesList, q)
          : [];
        const primitiveItems: ThreadTimelineItem[] = includePrimitive
          ? primitiveEventsList.filter((e) => {
              if (q.thread_id && e.thread_id !== q.thread_id) return false;
              if (q.action && e.action !== q.action) return false;
              if (q.actor_type && activityActorType(e.actor) !== q.actor_type)
                return false;
              return true;
            })
          : [];
        const merged = [...primitiveItems, ...agentItems].sort((a, b) => {
          const diff = Date.parse(b.occurred_at) - Date.parse(a.occurred_at);
          return diff !== 0 ? diff : b.id.localeCompare(a.id);
        });
        const { page, nextCursor } = paginateSlice(
          merged,
          q.limit ?? 50,
          q.cursor,
        );
        return {
          items: page.map((i) => structuredClone(i)),
          next_cursor: nextCursor,
        };
      }) as FakePrimitiveClient["activity"]["list"],
    },

    changes: {
      async poll(
        query?: ChangesPollQuery,
        options?: RequestOptions,
      ): Promise<ChangePage> {
        consumeFault("changes.poll", { query, options }, false);
        assertAgentActive(boundAgent);

        // Matches GET /v1/changes: omitting `since` OR passing `since: "start"`
        // returns an empty baseline page anchored at the current head cursor.
        if (query?.since === undefined || query.since === "start") {
          return {
            changes: [],
            next_cursor: encodeChangeCursor(changesList.length),
            has_more: false,
            baseline: true,
          };
        }

        const offset = decodeChangeCursor(query.since);
        if (offset === null) {
          throw apiError(
            400,
            "invalid_cursor",
            "Invalid cursor. Pass next_cursor from the previous response unchanged, or since=start.",
          );
        }

        const limit = Math.max(
          1,
          Math.min(200, Math.trunc(query.limit ?? 100)),
        );
        const slice = changesList.slice(offset, offset + limit);
        const nextOffset = offset + slice.length;
        const expandMessage = query.expand === "message";

        return {
          changes: slice.map((c) => {
            const copy: Change = structuredClone(c);
            if (expandMessage) {
              copy.message = copy.message ?? expandChangeMessage(copy);
            } else {
              delete copy.message;
            }
            return copy;
          }),
          next_cursor: encodeChangeCursor(nextOffset),
          has_more: nextOffset < changesList.length,
          baseline: false,
        };
      },

      async *stream(
        query?: ChangesStreamQuery,
        options?: StreamOptions,
      ): AsyncGenerator<ChangeStreamEvent, void, undefined> {
        let cursor: string | null = (options?.lastEventId || undefined) ?? null;
        try {
          if (options?.signal?.aborted) return;
          consumeFault("changes.stream", { query, options }, false);
          assertAgentActive(boundAgent);

          const effectiveSince =
            (options?.lastEventId || undefined) ?? query?.since;
          let nextIndex: number;
          if (
            effectiveSince === undefined ||
            effectiveSince === "now" ||
            effectiveSince === "start"
          ) {
            nextIndex = changesList.length;
          } else {
            const decoded = decodeChangeCursor(effectiveSince);
            if (decoded === null) {
              throw apiError(
                400,
                "invalid_cursor",
                "Invalid cursor. Pass a previous cursor unchanged, or since=start.",
              );
            }
            nextIndex = decoded;
          }

          const addressSet = query?.address
            ? new Set(
                query.address
                  .split(",")
                  .map((addr) => addr.trim().toLowerCase())
                  .filter((addr) => addr.length > 0),
              )
            : null;
          const expandMessage = query?.expand === "message";
          cursor = encodeChangeCursor(nextIndex);
          options?.onStatus?.({ type: "ready", cursor });

          while (!options?.signal?.aborted) {
            assertAgentActive(boundAgent);
            while (nextIndex < changesList.length) {
              if (options?.signal?.aborted) return;
              assertAgentActive(boundAgent);
              const raw = changesList[nextIndex];
              nextIndex += 1;
              if (!raw) continue;
              cursor = encodeChangeCursor(nextIndex);

              const copy: Change = structuredClone(raw);
              const expanded = copy.message ?? expandChangeMessage(copy);
              if (addressSet && expanded) {
                const participants =
                  "direction" in expanded && expanded.direction === "outbound"
                    ? [expanded.from_address, expanded.to_address ?? ""]
                    : [
                        expanded.sender,
                        expanded.from_header_email ?? "",
                        expanded.recipient,
                      ];
                const matches = participants.some((p) =>
                  addressSet.has(p.trim().toLowerCase()),
                );
                if (!matches) continue;
              }

              if (expandMessage) {
                copy.message = expanded;
              } else {
                delete copy.message;
              }

              yield {
                id: cursor,
                event: "change",
                cursor,
                change: copy,
              };
            }

            if (options?.signal?.aborted || options?.reconnect === false) {
              return;
            }
            await waitForStreamUpdate(options?.signal);
          }
        } finally {
          options?.onStatus?.({ type: "closed", cursor });
        }
      },
    },

    emails: {
      async list(
        query?: EmailsListQuery,
        options?: RequestOptions,
      ): Promise<EmailsListResult> {
        consumeFault("emails.list", { query, options }, false);
        assertAgentActive(boundAgent);
        const sinceMs = query?.since ? Date.parse(query.since) : null;
        const hydrated = inboundList.map((e) => ({
          ...e.summary,
          activity_summary: buildActivitySummary(e.summary.thread_id),
        }));
        const filtered = hydrated
          .filter((e) =>
            sinceMs !== null ? Date.parse(e.received_at) >= sinceMs : true,
          )
          .filter((e) => {
            if (query?.needs_attention === "true") {
              return e.activity_summary?.needs_attention === true;
            }
            return true;
          });
        const limit = query?.limit ?? 50;
        const { page, nextCursor, hasMore } = paginateSlice(
          filtered,
          limit,
          query?.cursor,
        );
        return {
          emails: page.map((e) => structuredClone(e)),
          cursor: nextCursor,
          hasMore,
          meta: {
            total: filtered.length,
            limit,
            cursor: nextCursor,
            has_more: hasMore,
          },
        };
      },

      async *stream(
        query?: EmailsStreamQuery,
        options?: StreamOptions,
      ): AsyncGenerator<EmailStreamEvent, void, undefined> {
        let cursor: string | null = (options?.lastEventId || undefined) ?? null;
        try {
          if (options?.signal?.aborted) return;
          consumeFault("emails.stream", { query, options }, false);
          assertAgentActive(boundAgent);

          const emailCursor = (summary: EmailSummary): string =>
            `${summary.received_at}|${summary.id}`;

          const effectiveSince =
            (options?.lastEventId || undefined) ?? query?.since;
          let nextIndex: number;
          if (effectiveSince === "start") {
            nextIndex = 0;
          } else if (effectiveSince === undefined || effectiveSince === "now") {
            nextIndex = inboundList.length;
          } else {
            const matchIdx = inboundList.findIndex(
              (item) =>
                emailCursor(item.summary) === effectiveSince ||
                item.summary.id === effectiveSince,
            );
            if (matchIdx >= 0) {
              nextIndex = matchIdx + 1;
            } else {
              const sep = effectiveSince.indexOf("|");
              const ts =
                sep > 0 ? Date.parse(effectiveSince.slice(0, sep)) : Number.NaN;
              const cursorId = sep > 0 ? effectiveSince.slice(sep + 1) : "";
              if (!Number.isFinite(ts) || cursorId.length === 0) {
                throw apiError(
                  400,
                  "invalid_cursor",
                  "Invalid cursor. Pass a previous event id unchanged, or since=start/now.",
                );
              }
              const firstAfter = inboundList.findIndex((item) => {
                const itemTs = Date.parse(item.summary.received_at);
                return (
                  itemTs > ts || (itemTs === ts && item.summary.id > cursorId)
                );
              });
              nextIndex = firstAfter >= 0 ? firstAfter : inboundList.length;
            }
          }

          const recipientFilter =
            query?.recipient?.trim().toLowerCase() ?? null;
          const domainIds = query?.domain_ids
            ? new Set(
                (Array.isArray(query.domain_ids)
                  ? query.domain_ids
                  : [query.domain_ids]
                )
                  .flatMap((entry) => entry.split(","))
                  .map((id) => id.trim())
                  .filter((id) => id.length > 0),
              )
            : null;
          const spamFilter = query?.spam ?? "exclude";
          const maxChars = Math.max(1, Math.trunc(query?.max_chars ?? 16_000));
          const expand = query?.expand ?? "readable";

          if (nextIndex > 0 && inboundList[nextIndex - 1]) {
            cursor = emailCursor(inboundList[nextIndex - 1].summary);
          }
          options?.onStatus?.({ type: "ready", cursor });

          while (!options?.signal?.aborted) {
            assertAgentActive(boundAgent);
            while (nextIndex < inboundList.length) {
              if (options?.signal?.aborted) return;
              assertAgentActive(boundAgent);
              const entry = inboundList[nextIndex];
              nextIndex += 1;
              if (!entry) continue;

              const { summary, text, html } = entry;
              if (
                recipientFilter &&
                summary.recipient.trim().toLowerCase() !== recipientFilter
              ) {
                continue;
              }
              if (query?.thread_id && summary.thread_id !== query.thread_id) {
                continue;
              }
              if (
                domainIds &&
                (!summary.domain_id || !domainIds.has(summary.domain_id))
              ) {
                continue;
              }
              const isSpam =
                summary.spam_state === "spam" ||
                (summary.spam_state !== "clean" &&
                  (summary.spam_score ?? 0) >= 5);
              if (spamFilter === "exclude" && isSpam) {
                continue;
              }
              if (spamFilter === "only" && !isSpam) {
                continue;
              }

              cursor = emailCursor(summary);
              const item: EmailStreamItem = {
                ...structuredClone(summary),
                activity_summary: buildActivitySummary(summary.thread_id),
              };
              if (expand === "readable") {
                const truncated = text.length > maxChars;
                item.readable = {
                  text: truncated ? text.slice(0, maxChars) : text,
                  preheader: null,
                  body_source: text.length > 0 ? "text" : "none",
                  body_chars: text.length,
                  truncated,
                  quoted_chars_removed: 0,
                  link_count: 0,
                  image_count: 0,
                };
              } else if (expand === "full") {
                const textTrunc = text.length > maxChars;
                const htmlTrunc = html !== null && html.length > maxChars;
                item.body_text = textTrunc ? text.slice(0, maxChars) : text;
                item.body_html =
                  html !== null && htmlTrunc ? html.slice(0, maxChars) : html;
                item.body_truncated = textTrunc || htmlTrunc;
              }

              yield {
                id: cursor,
                event: "email.received",
                cursor,
                email: item,
              };
            }

            if (options?.signal?.aborted || options?.reconnect === false) {
              return;
            }
            await waitForStreamUpdate(options?.signal);
          }
        } finally {
          options?.onStatus?.({ type: "closed", cursor });
        }
      },

      async get(
        emailId: string,
        options?: RequestOptions,
      ): Promise<EmailDetail> {
        consumeFault("emails.get", { emailId, options }, false);
        assertAgentActive(boundAgent);
        const found = inboundList.find((e) => e.summary.id === emailId);
        if (!found) {
          throw apiError(404, "not_found", "Email not found.");
        }
        const s = found.summary;
        const detail: EmailDetail = {
          id: s.id,
          message_id: s.message_id ?? null,
          domain_id: s.domain_id ?? null,
          org_id: s.org_id ?? null,
          sender: s.sender,
          recipient: s.recipient,
          subject: s.subject ?? null,
          snippet: s.snippet ?? null,
          body_text: found.text,
          body_html: found.html,
          status: s.status,
          domain: s.domain,
          spam_score: s.spam_score ?? null,
          raw_size_bytes: s.raw_size_bytes ?? null,
          raw_sha256: null,
          created_at: s.created_at,
          received_at: s.received_at,
          rejection_reason: null,
          webhook_status: s.webhook_status ?? "fired",
          webhook_attempt_count: s.webhook_attempt_count,
          thread_id: s.thread_id ?? null,
          from_email: s.from_header_email ?? s.sender,
          to_email: s.recipient,
          sender_connected_agent_verified: false,
          replies: [],
          parsed: null,
          auth: {
            spf: (s.from_verified ?? true) ? "pass" : "none",
            dmarc: (s.from_verified ?? true) ? "pass" : "none",
            dmarcSpfAligned: s.from_verified ?? true,
            dmarcDkimAligned: s.from_verified ?? true,
            dkimSignatures: [],
          },
          attachments: [],
          from_name: s.from_name ?? null,
          from_verified: s.from_verified ?? true,
          from_header_email: s.from_header_email ?? null,
          reply_count: s.reply_count,
          last_replied_at: s.last_replied_at,
          awaiting: s.awaiting,
          automated: s.automated,
          automated_reasons: [...s.automated_reasons],
          parse_status: s.parse_status ?? "complete",
          imported: null,
          activity_summary: buildActivitySummary(s.thread_id),
        };
        return structuredClone(detail);
      },

      async readable(
        emailId: string,
        query?: EmailReadableQuery,
        options?: RequestOptions,
      ): Promise<EmailReadable> {
        consumeFault("emails.readable", { emailId, query, options }, false);
        assertAgentActive(boundAgent);
        const found = inboundList.find((e) => e.summary.id === emailId);
        if (!found) {
          throw apiError(404, "not_found", "Email not found.");
        }
        const s = found.summary;
        const fullText = found.text;
        const bodyOffset = Math.max(0, Math.trunc(query?.offset ?? 0));
        const maxChars =
          query?.max_chars !== undefined
            ? Math.max(1, Math.trunc(query.max_chars))
            : null;
        const sliced =
          maxChars !== null
            ? fullText.slice(bodyOffset, bodyOffset + maxChars)
            : fullText.slice(bodyOffset);
        const nextOffset =
          bodyOffset + sliced.length < fullText.length
            ? bodyOffset + sliced.length
            : null;
        const fromAddress = s.from_header_email ?? s.sender;
        const formattedFrom = s.from_name
          ? `${s.from_name} <${fromAddress}>`
          : fromAddress;

        const readable: EmailReadable = {
          imported: null,
          id: s.id,
          thread_id: s.thread_id ?? null,
          received_at: s.received_at,
          from: formattedFrom,
          to: s.recipient,
          subject: s.subject ?? null,
          parse_status: s.parse_status ?? "complete",
          preheader: null,
          body_text: sliced,
          body_source: fullText.length > 0 ? "text" : "none",
          body_chars: fullText.length,
          body_offset: bodyOffset,
          body_next_offset: nextOffset,
          body_incomplete: false,
          quoted_chars_removed: 0,
          image_count: 0,
          link_count: 0,
          attachments: [],
        };
        return readable;
      },

      async conversation(
        emailId: string,
        query?: EmailConversationQuery,
        options?: RequestOptions,
      ): Promise<Conversation> {
        consumeFault("emails.conversation", { emailId, query, options }, false);
        assertAgentActive(boundAgent);
        const found = inboundList.find((e) => e.summary.id === emailId);
        if (!found) {
          throw apiError(404, "not_found", "Email not found.");
        }
        const threadId = found.summary.thread_id ?? null;
        const threadInbound: ConversationMessage[] = inboundList
          .filter((e) => (e.summary.thread_id ?? null) === threadId)
          .map((e) => ({
            role: "user",
            direction: "inbound",
            id: e.summary.id,
            message_id: e.summary.message_id ?? null,
            from: e.summary.from_header_email ?? e.summary.sender,
            to: e.summary.recipient,
            subject: e.summary.subject ?? null,
            text: e.text,
            timestamp: e.summary.received_at,
          }));
        const threadOutbound: ConversationMessage[] = threadId
          ? sentEmailsList
              .filter((s) => s.threadId === threadId)
              .map((s) => ({
                role: "assistant",
                direction: "outbound",
                id: s.id,
                message_id: s.messageId,
                from: s.from,
                to: s.to.join(", "),
                subject: s.subject,
                text: s.bodyText ?? "",
                timestamp: s.createdAt,
              }))
          : [];
        const messages = [...threadInbound, ...threadOutbound].sort(
          (a, b) =>
            Date.parse(a.timestamp ?? "") - Date.parse(b.timestamp ?? ""),
        );
        const latestMessage = messages.at(-1);
        const threadActs =
          query?.include_activity === "true" && threadId
            ? activitiesList
                .filter((a) => a.thread_id === threadId)
                .map((a) => structuredClone(a))
            : undefined;
        const conversation: Conversation = {
          thread_id: threadId,
          subject: found.summary.subject ?? null,
          message_count: messages.length,
          truncated: false,
          messages,
          latest_message_id: latestMessage?.id ?? null,
          activity_summary: buildActivitySummary(threadId),
          ...(threadActs !== undefined ? { activities: threadActs } : {}),
        };
        return conversation;
      },
    },

    async send(
      input: SendInput,
      options?: RequestOptions,
    ): Promise<SendResult> {
      consumeFault("send", { input, options }, false);
      return executeSend(
        "send",
        {
          from: input.from,
          to: toStringArray(input.to),
          cc: toStringArray(input.cc),
          bcc: toStringArray(input.bcc),
          subject: input.subject,
          bodyText: input.bodyText ?? null,
          bodyHtml: input.bodyHtml ?? null,
          headers: input.headers ?? {},
          scheduledAt: input.scheduledAt,
          repeat: input.repeat,
          completeClaim: input.completeClaim,
        },
        options,
      );
    },

    async reply(
      email: Pick<ReceivedEmail, "id"> | string,
      input: ReplyInput,
      options?: RequestOptions,
    ): Promise<SendResult> {
      consumeFault("reply", { email, input, options }, false);
      assertAgentActive(boundAgent);
      const emailId = typeof email === "string" ? email : email.id;
      const inbound = inboundList.find((e) => e.summary.id === emailId);
      if (!inbound) {
        throw apiError(404, "not_found", "Email not found.");
      }
      const resolved = typeof input === "string" ? { text: input } : input;
      const subject = inbound.summary.subject ?? "";
      return executeSend(
        "reply",
        {
          from: resolved.from ?? inbound.summary.recipient,
          to: [inbound.summary.from_header_email ?? inbound.summary.sender],
          cc: [],
          bcc: [],
          subject: subject.toLowerCase().startsWith("re:")
            ? subject
            : `Re: ${subject}`,
          bodyText: resolved.text ?? null,
          bodyHtml: resolved.html ?? null,
          headers: resolved.headers ?? {},
          repeat: resolved.repeat,
          completeClaim: resolved.completeClaim,
          threadId: inbound.summary.thread_id ?? undefined,
          inReplyToEmailId: emailId,
        },
        options,
      );
    },

    async forward(
      email: Pick<ReceivedEmail, "id"> | string,
      input: ForwardInput,
      options?: RequestOptions,
    ): Promise<SendResult> {
      consumeFault("forward", { email, input, options }, false);
      assertAgentActive(boundAgent);
      const emailId = typeof email === "string" ? email : email.id;
      const inbound = inboundList.find((e) => e.summary.id === emailId);
      if (!inbound) {
        throw apiError(404, "not_found", "Email not found.");
      }
      const origSubject = inbound.summary.subject ?? "";
      const subject =
        input.subject ??
        (/^(?:fwd?|fw)\s*:/i.test(origSubject.trim())
          ? origSubject.trim()
          : origSubject.trim()
            ? `Fwd: ${origSubject.trim()}`
            : "Fwd:");
      const { bodyText, bodyHtml } = composeForwardBodies(input, {
        from: inbound.summary.from_header_email ?? inbound.summary.sender,
        to: inbound.summary.recipient,
        subject: origSubject,
        text: inbound.text,
        html: inbound.html,
      });
      return executeSend(
        "forward",
        {
          from: input.from ?? inbound.summary.recipient,
          to: toStringArray(input.to),
          cc: toStringArray(input.cc),
          bcc: toStringArray(input.bcc),
          subject,
          bodyText,
          bodyHtml,
          headers: input.headers ?? {},
          scheduledAt: input.scheduledAt,
          completeClaim: input.completeClaim,
          inReplyToEmailId: null,
        },
        options,
      );
    },

    async forwardSent(
      sentEmailId: string,
      input: ForwardInput,
      options?: RequestOptions,
    ): Promise<SendResult> {
      consumeFault("forwardSent", { sentEmailId, input, options }, false);
      assertAgentActive(boundAgent);
      const sent = sentEmailsList.find((e) => e.id === sentEmailId);
      if (!sent) {
        throw apiError(404, "not_found", "SentEmail not found.");
      }
      const origSubject = sent.subject ?? "";
      const subject =
        input.subject ??
        (/^(?:fwd?|fw)\s*:/i.test(origSubject.trim())
          ? origSubject.trim()
          : origSubject.trim()
            ? `Fwd: ${origSubject.trim()}`
            : "Fwd:");
      const { bodyText, bodyHtml } = composeForwardBodies(input, {
        from: sent.from,
        to: sent.to.join(", "),
        subject: origSubject,
        text: sent.bodyText,
        html: sent.bodyHtml,
      });
      return executeSend(
        "forwardSent",
        {
          from: input.from ?? sent.from,
          to: toStringArray(input.to),
          cc: toStringArray(input.cc),
          bcc: toStringArray(input.bcc),
          subject,
          bodyText,
          bodyHtml,
          headers: input.headers ?? {},
          scheduledAt: input.scheduledAt,
          completeClaim: input.completeClaim,
          inReplyToEmailId: null,
        },
        options,
      );
    },

    now(): Date {
      return new Date(nowMs());
    },

    advanceTime(ms: number): void {
      clockOffsetMs += ms;
    },

    setTime(dateOrMs: number | Date): void {
      fixedTimeMs = dateOrMs instanceof Date ? dateOrMs.getTime() : dateOrMs;
      clockOffsetMs = 0;
    },

    bindAgent(config?: FakeAgentConfig): AgentSelfSummary {
      const next = buildInitialAgent(config ?? {});
      if (!next) {
        throw new Error("Expected agent configuration");
      }
      boundAgent = next;
      return agentSummary(next);
    },

    unbindAgent(): void {
      boundAgent = null;
    },

    pause(reason?: string): void {
      const target = boundAgent ?? buildInitialAgent({});
      if (!target) return;
      boundAgent = target;
      target.status = "paused";
      target.paused_at = nowIso();
      target.paused_reason = reason ?? null;
      notifyStreams();
    },

    resume(): void {
      if (!boundAgent) return;
      boundAgent.status = "active";
      boundAgent.paused_at = null;
      boundAgent.paused_reason = null;
      notifyStreams();
    },

    retire(): void {
      const target = boundAgent ?? buildInitialAgent({});
      if (!target) return;
      boundAgent = target;
      target.status = "retired";
      notifyStreams();
    },

    claimAddress(address: string, displayName: string): AgentSelfAddress {
      const target = boundAgent ?? buildInitialAgent({});
      if (!target) {
        throw new Error("Expected agent configuration");
      }
      boundAgent = target;
      const norm = address.trim().toLowerCase();
      const existing = target.addresses.find((a) => a.address === norm);
      if (existing) {
        existing.display_name = displayName.trim();
        return { ...existing };
      }
      const created: AgentSelfAddress = {
        id: randomUUID(),
        address: norm,
        display_name: displayName.trim(),
        history_access_from: nowIso(),
      };
      target.addresses.push(created);
      return { ...created };
    },

    releaseAddress(address: string): void {
      if (!boundAgent) return;
      const norm = address.trim().toLowerCase();
      boundAgent.addresses = boundAgent.addresses.filter(
        (a) => a.address !== norm,
      );
    },

    failNext(
      operation: FakeOperationName,
      errorOrFn?: FakeFault,
      faultOptions?: FakeFaultOptions,
    ): void {
      const queue = faultQueues.get(operation) ?? [];
      queue.push({
        fault:
          errorOrFn ??
          apiError(
            503,
            "service_unavailable",
            `Injected fault for ${operation}`,
          ),
        afterCommit: faultOptions?.afterCommit === true,
      });
      faultQueues.set(operation, queue);
    },

    failNextAfterCommit(
      operation: "send" | "reply" | "forward" | "forwardSent",
      errorOrFn?: FakeFault,
    ): void {
      fake.failNext(operation, errorOrFn, { afterCommit: true });
    },

    clearFaults(): void {
      faultQueues.clear();
    },

    get sentEmails(): readonly FakeSentEmailRecord[] {
      return sentEmailsList;
    },

    get activities(): readonly ThreadActivity[] {
      return activitiesList;
    },

    get claims(): readonly AgentClaim[] {
      return claimsList;
    },

    get changesLog(): readonly Change[] {
      return changesList;
    },

    get inboundEmails(): readonly EmailSummary[] {
      return inboundList.map((e) => e.summary);
    },

    seedEmail(input: SeedEmailInput): SeedEmailResult {
      const id = input.id ?? randomUUID();
      const threadId = input.threadId ?? randomUUID();
      const receivedAt = input.receivedAt ?? nowIso();
      const domain = input.to.split("@")[1] ?? "example.com";
      const envelopeSender = (input.sender ?? input.from).trim().toLowerCase();
      const fromHeaderEmail =
        input.fromHeaderEmail !== undefined
          ? input.fromHeaderEmail
          : input.from.trim().toLowerCase();
      const bodyText = input.bodyText ?? input.text ?? "";
      const bodyHtml =
        input.bodyHtml !== undefined ? input.bodyHtml : (input.html ?? null);

      const summary: EmailSummary = {
        id,
        message_id: input.messageId ?? `<${id}@inbound.test>`,
        domain_id: null,
        org_id: orgId,
        status: "completed",
        sender: envelopeSender,
        recipient: input.to.trim().toLowerCase(),
        subject: input.subject ?? null,
        snippet: bodyText ? bodyText.slice(0, 160) : null,
        domain,
        spam_score: input.spamScore ?? 0,
        ...(input.spamState !== undefined
          ? { spam_state: input.spamState }
          : {}),
        created_at: receivedAt,
        received_at: receivedAt,
        raw_size_bytes: bodyText.length,
        webhook_status: "fired",
        webhook_attempt_count: 1,
        thread_id: threadId,
        reply_count: 0,
        last_replied_at: null,
        awaiting: "you",
        automated: input.automated ?? false,
        automated_reasons: [],
        from_verified:
          input.fromVerified !== undefined ? input.fromVerified : true,
        from_header_email: fromHeaderEmail,
        from_name: input.fromName ?? null,
        parse_status: "complete",
        imported: null,
      };

      inboundList.push({
        summary,
        text: bodyText,
        html: bodyHtml,
      });

      let change: Change | null = null;
      if (input.emitChange !== false) {
        change = {
          kind: "email.visible",
          email_id: id,
          sent_email_id: null,
          thread_id: threadId,
          status: null,
          agent_address: null,
          reason: null,
          changed_at: receivedAt,
        };
        changesList.push(change);
      }

      notifyStreams();
      return { id, threadId, email: structuredClone(summary), change };
    },

    seedChange(change: Change): void {
      changesList.push(structuredClone(change));
      notifyStreams();
    },

    seedPrimitiveEvent(event: MailActivityEvent): void {
      primitiveEventsList.push(structuredClone(event));
    },

    reset(): void {
      clockOffsetMs = 0;
      fixedTimeMs = null;
      boundAgent = buildInitialAgent(options?.agent);
      claimsList.length = 0;
      activitiesList.length = 0;
      primitiveEventsList.length = 0;
      sentEmailsList.length = 0;
      sendReplayCache.clear();
      inboundList.length = 0;
      changesList.length = 0;
      faultQueues.clear();
      notifyStreams();
    },
  };

  return fake;
}
