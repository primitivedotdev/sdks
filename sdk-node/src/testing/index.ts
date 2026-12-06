/**
 * Official in-memory fake Primitive client for deterministic agent unit and
 * integration tests (`@primitivedotdev/sdk/testing`).
 *
 * Implements the same server state machine for:
 * - durable agent identity (`agents.me()`, pause/resume/retire, unbound 403),
 * - claimed agent address From enforcement (`display_name_mismatch` and bare-address auto-stamp),
 * - cross-thread agent claims (`agents.claims.*`: `if_absent`, lease TTL takeover,
 *   `reclaim_statuses`, `if_revision`, `retain_seconds` clock rules, expired reuse),
 * - thread activities (`activity.*`: atomic claims, `if_revision`, `ref_system`/`ref_id` filtering),
 * - atomic fenced `send()` / `reply()` with `completeClaim` and `Idempotency-Key` replay winning over the fence,
 * - inbound emails (`emails.list/get/readable/conversation`) and incremental feed (`changes.poll`),
 * - injectable clock (`now`, `advanceTime`, `setTime`) and per-operation fault injection (`failNext`).
 */

import { randomUUID } from "node:crypto";
import type {
  AgentClaim,
  AgentClaimWriteResult,
  AgentSelfAddress,
  AgentSelfSummary,
  Change,
  ChangePage,
  Conversation,
  CreateAgentClaimInput,
  CreateEmailActivityInput,
  CreateThreadActivityInput,
  CreateThreadActivityResult,
  EmailDetail,
  EmailReadable,
  EmailSummary,
  ListAgentClaimsResult,
  MailActivityEvent,
  OrgMailActivityResult,
  ThreadActivity,
  ThreadActivityStatus,
  ThreadTimelineItem,
  ThreadTimelineResult,
  UpdateAgentClaimInput,
  UpdateThreadActivityInput,
  UpdateThreadActivityResult,
} from "@primitivedotdev/api-core";
import {
  type AgentClaimsListQuery,
  type ChangesPollQuery,
  createPrimitiveApiError,
  type EmailConversationQuery,
  type EmailReadableQuery,
  type EmailsListQuery,
  type EmailsListResult,
  type OrgMailActivityQuery,
  type PrimitiveApiError,
  type ReplyInput,
  type RequestOptions,
  type SendCompleteClaim,
  type SendInput,
  type SendResult,
  type ThreadTimelineQuery,
} from "../api/client-core.js";
import type { ReceivedEmail } from "../webhook/received-email.js";

const DEFAULT_RETAIN_SECONDS = 30 * 24 * 60 * 60;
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
  | "agents.me"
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
  | "emails.list"
  | "emails.get"
  | "emails.readable"
  | "emails.conversation";

export type FakeFault = Error | ((args: unknown) => Error);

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
  from: string;
  fromName?: string | null;
  to: string;
  subject?: string | null;
  text?: string;
  html?: string | null;
  receivedAt?: string;
  /** Append a `message.received` entry to `changes.poll()` (default true). */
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

export interface FakePrimitiveClient {
  readonly agents: {
    me(options?: RequestOptions): Promise<AgentSelfSummary>;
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
  };
  readonly emails: {
    list(
      query?: EmailsListQuery,
      options?: RequestOptions,
    ): Promise<EmailsListResult>;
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
  failNext(operation: FakeOperationName, errorOrFn?: FakeFault): void;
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
    fromName: string | null;
  };

  let boundAgent: InternalAgent | null = null;
  const claimsList: AgentClaim[] = [];
  const activitiesList: ThreadActivity[] = [];
  const primitiveEventsList: MailActivityEvent[] = [];
  const sentEmailsList: FakeSentEmailRecord[] = [];
  const sendReplayCache = new Map<string, SendResult>();
  const inboundList: StoredInbound[] = [];
  const changesList: Change[] = [];
  const faultQueues = new Map<FakeOperationName, FakeFault[]>();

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

  const consumeFault = (op: FakeOperationName, args: unknown): void => {
    const queue = faultQueues.get(op);
    if (!queue || queue.length === 0) return;
    const next = queue.shift();
    if (!next) return;
    throw typeof next === "function" ? next(args) : next;
  };

  const requireBoundAgent = (forWrite: boolean): InternalAgent => {
    if (!boundAgent) {
      throw apiError(
        403,
        "agent_binding_required",
        "This credential is not bound to a durable agent identity. Bind the credential to an agent before using /v1/agents/me/claims.",
      );
    }
    if (forWrite) {
      assertAgentActive(boundAgent);
    }
    return boundAgent;
  };

  const assertAgentActive = (agent: InternalAgent | null): void => {
    if (!agent) return;
    if (agent.status === "paused") {
      throw apiError(
        403,
        "agent_paused",
        "This agent identity is paused and cannot perform write actions.",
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
        "This agent identity has been retired and cannot perform write actions.",
        { agent_id: agent.id },
      );
    }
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
    const agent = requireBoundAgent(true);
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
    const nextSummary = input.summary ?? existing.summary;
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
    const nextSummary = input.summary ?? existing.summary;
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
    // 1. Validate completeClaim incompatibility with scheduledAt/repeat.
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

    // 2. Idempotent replay wins over the revision fence!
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

    // 3. Enforce agent lifecycle and claimed-address display name rules.
    assertAgentActive(boundAgent);
    const effectiveFrom = resolveClaimedFrom(params.from);

    // 4. Pre-validate completeClaim atomically (throws before committing sent email).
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

    // 5. Commit sent email and claim completion together.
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
    const ts = nowMs();
    const iso = new Date(ts).toISOString();
    const key = input.idempotency_key ?? options?.idempotencyKey ?? null;
    const kind = input.kind ?? (input.action ? "action" : "note");
    const action = input.action ?? (kind === "handoff" ? "handoff" : "note");
    const status: ThreadActivityStatus =
      input.status ?? (kind === "handoff" ? "needs_review" : "succeeded");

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
          summary: input.summary,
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
      summary: input.summary,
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

  const fake: FakePrimitiveClient = {
    agents: {
      async me(options?: RequestOptions): Promise<AgentSelfSummary> {
        consumeFault("agents.me", { options });
        const agent = requireBoundAgent(false);
        return agentSummary(agent);
      },
      claims: {
        async claim(
          input: CreateAgentClaimInput,
          options?: RequestOptions,
        ): Promise<AgentClaimWriteResult> {
          consumeFault("agents.claims.claim", { input, options });
          const agent = requireBoundAgent(true);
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
          if (existing) {
            if (isExpiredRetainedClaim(existing, ts)) {
              claimsList.splice(existingIdx, 1);
            } else {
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
                summary: input.summary,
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
                ...(input.claim_ttl_seconds !== undefined
                  ? { claim_ttl_seconds: input.claim_ttl_seconds }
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
            summary: input.summary,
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
              status === "started" &&
              typeof input.claim_ttl_seconds === "number"
                ? new Date(ts + input.claim_ttl_seconds * 1000).toISOString()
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
          consumeFault("agents.claims.list", { query, options });
          const agent = requireBoundAgent(false);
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
            .sort(
              (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at),
            );
          const limit = query?.limit ?? 50;
          return {
            claims: filtered.slice(0, limit).map((c) => structuredClone(c)),
            next_cursor: null,
          };
        },

        async get(
          claimId: string,
          options?: RequestOptions,
        ): Promise<AgentClaim> {
          consumeFault("agents.claims.get", { claimId, options });
          const agent = requireBoundAgent(false);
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
          consumeFault("agents.claims.update", { claimId, input, options });
          return updateAgentClaimInternal(claimId, input);
        },

        async listForAgent(
          agentId: string,
          query?: AgentClaimsListQuery,
        ): Promise<ListAgentClaimsResult> {
          const ts = nowMs();
          const filtered = claimsList
            .filter((c) => c.agent_id === agentId)
            .filter((c) =>
              query?.include_expired === "true"
                ? true
                : !isExpiredRetainedClaim(c, ts),
            )
            .filter((c) =>
              query?.key_prefix
                ? c.idempotency_key.startsWith(query.key_prefix)
                : true,
            );
          return {
            claims: filtered.map((c) => structuredClone(c)),
            next_cursor: null,
          };
        },

        async getForAgent(
          agentId: string,
          claimId: string,
        ): Promise<AgentClaim> {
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
        consumeFault("activity.logThread", { threadId, input, options });
        return logThreadActivity(threadId, input, options);
      },

      async logEmail(
        emailId: string,
        input: CreateEmailActivityInput,
        options?: RequestOptions,
      ): Promise<CreateThreadActivityResult> {
        consumeFault("activity.logEmail", { emailId, input, options });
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
        consumeFault("activity.update", {
          threadId,
          activityId,
          input,
          options,
        });
        return {
          activity: updateThreadActivityInternal(threadId, activityId, input),
        };
      },

      timeline: (async (
        threadId: string,
        query?: ThreadTimelineQuery,
        options?: RequestOptions,
      ): Promise<ThreadTimelineResult> => {
        consumeFault("activity.timeline", { threadId, query, options });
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
          return q.order === "asc" ? diff : -diff;
        });
        const limit = q.limit ?? 50;
        return {
          thread_id: threadId,
          items: merged.slice(0, limit).map((i) => structuredClone(i)),
          next_cursor: null,
        };
      }) as FakePrimitiveClient["activity"]["timeline"],

      list: (async (
        query?: OrgMailActivityQuery,
        options?: RequestOptions,
      ): Promise<OrgMailActivityResult> => {
        consumeFault("activity.list", { query, options });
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
              return true;
            })
          : [];
        const merged = [...primitiveItems, ...agentItems].sort(
          (a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at),
        );
        const limit = q.limit ?? 50;
        return {
          items: merged.slice(0, limit).map((i) => structuredClone(i)),
          next_cursor: null,
        };
      }) as FakePrimitiveClient["activity"]["list"],
    },

    changes: {
      async poll(
        query?: ChangesPollQuery,
        options?: RequestOptions,
      ): Promise<ChangePage> {
        consumeFault("changes.poll", { query, options });
        if (query?.since === "start") {
          return {
            changes: [],
            next_cursor: String(changesList.length),
            has_more: false,
            baseline: true,
          };
        }
        const offset = query?.since ? Number.parseInt(query.since, 10) || 0 : 0;
        const limit = query?.limit ?? 100;
        const slice = changesList.slice(offset, offset + limit);
        const nextOffset = offset + slice.length;
        return {
          changes: slice.map((c) => structuredClone(c)),
          next_cursor: String(nextOffset),
          has_more: nextOffset < changesList.length,
          baseline: false,
        };
      },
    },

    emails: {
      async list(
        query?: EmailsListQuery,
        options?: RequestOptions,
      ): Promise<EmailsListResult> {
        consumeFault("emails.list", { query, options });
        const sinceMs = query?.since ? Date.parse(query.since) : null;
        const offset = query?.cursor
          ? Number.parseInt(query.cursor, 10) || 0
          : 0;
        const limit = query?.limit ?? 50;
        const filtered = inboundList
          .map((e) => e.summary)
          .filter((e) =>
            sinceMs !== null ? Date.parse(e.received_at) >= sinceMs : true,
          );
        const page = filtered.slice(offset, offset + limit);
        const nextOffset = offset + page.length;
        const hasMore = nextOffset < filtered.length;
        const cursor = hasMore ? String(nextOffset) : null;
        return {
          emails: page.map((e) => structuredClone(e)),
          cursor,
          hasMore,
          meta: {
            limit,
            cursor,
            has_more: hasMore,
          } as EmailsListResult["meta"],
        };
      },

      async get(
        emailId: string,
        options?: RequestOptions,
      ): Promise<EmailDetail> {
        consumeFault("emails.get", { emailId, options });
        const found = inboundList.find((e) => e.summary.id === emailId);
        if (!found) {
          throw apiError(404, "not_found", "Email not found.");
        }
        return structuredClone({
          ...found.summary,
          from_email: found.summary.sender,
          from_name: found.fromName,
          text_body: found.text,
          html_body: found.html,
          parsed_data: {
            text: found.text,
            html: found.html,
          },
        }) as unknown as EmailDetail;
      },

      async readable(
        emailId: string,
        query?: EmailReadableQuery,
        options?: RequestOptions,
      ): Promise<EmailReadable> {
        consumeFault("emails.readable", { emailId, query, options });
        const found = inboundList.find((e) => e.summary.id === emailId);
        if (!found) {
          throw apiError(404, "not_found", "Email not found.");
        }
        return {
          id: found.summary.id,
          thread_id: found.summary.thread_id,
          subject: found.summary.subject,
          from: found.summary.sender,
          to: [found.summary.recipient],
          text: found.text,
          received_at: found.summary.received_at,
        } as unknown as EmailReadable;
      },

      async conversation(
        emailId: string,
        query?: EmailConversationQuery,
        options?: RequestOptions,
      ): Promise<Conversation> {
        consumeFault("emails.conversation", { emailId, query, options });
        const found = inboundList.find((e) => e.summary.id === emailId);
        if (!found) {
          throw apiError(404, "not_found", "Email not found.");
        }
        const threadId = found.summary.thread_id;
        const threadEmails = inboundList
          .filter((e) => e.summary.thread_id === threadId)
          .map((e) => ({
            id: e.summary.id,
            direction: "inbound",
            from: e.summary.sender,
            to: [e.summary.recipient],
            subject: e.summary.subject,
            text: e.text,
            received_at: e.summary.received_at,
          }));
        const threadActs =
          query?.include_activity === "true" && threadId
            ? activitiesList
                .filter((a) => a.thread_id === threadId)
                .map((a) => structuredClone(a))
            : undefined;
        return {
          thread_id: threadId,
          messages: threadEmails,
          ...(threadActs !== undefined ? { activities: threadActs } : {}),
        } as unknown as Conversation;
      },
    },

    async send(
      input: SendInput,
      options?: RequestOptions,
    ): Promise<SendResult> {
      consumeFault("send", { input, options });
      return executeSend(
        {
          from: input.from,
          to: [input.to],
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
      consumeFault("reply", { email, input, options });
      const emailId = typeof email === "string" ? email : email.id;
      const inbound = inboundList.find((e) => e.summary.id === emailId);
      if (!inbound) {
        throw apiError(404, "not_found", "Email not found.");
      }
      const resolved = typeof input === "string" ? { text: input } : input;
      const subject = inbound.summary.subject ?? "";
      return executeSend(
        {
          from: resolved.from ?? inbound.summary.recipient,
          to: [inbound.summary.sender],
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
    },

    resume(): void {
      if (!boundAgent) return;
      boundAgent.status = "active";
      boundAgent.paused_at = null;
      boundAgent.paused_reason = null;
    },

    retire(): void {
      const target = boundAgent ?? buildInitialAgent({});
      if (!target) return;
      boundAgent = target;
      target.status = "retired";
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

    failNext(operation: FakeOperationName, errorOrFn?: FakeFault): void {
      const queue = faultQueues.get(operation) ?? [];
      queue.push(
        errorOrFn ??
          apiError(
            503,
            "service_unavailable",
            `Injected fault for ${operation}`,
          ),
      );
      faultQueues.set(operation, queue);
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
      const summary = {
        id,
        message_id: input.messageId ?? `<${id}@inbound.test>`,
        domain_id: null,
        org_id: orgId,
        status: "completed",
        sender: input.from,
        recipient: input.to,
        subject: input.subject ?? null,
        domain,
        spam_score: 0,
        created_at: receivedAt,
        received_at: receivedAt,
        raw_size_bytes: (input.text ?? "").length,
        webhook_status: "fired",
        webhook_attempt_count: 1,
        thread_id: threadId,
      } as EmailSummary;

      inboundList.push({
        summary,
        text: input.text ?? "",
        html: input.html ?? null,
        fromName: input.fromName ?? null,
      });

      let change: Change | null = null;
      if (input.emitChange !== false) {
        change = {
          cursor: String(changesList.length + 1),
          type: "message.received",
          occurred_at: receivedAt,
          thread_id: threadId,
          email_id: id,
          message: {
            ...summary,
            direction: "inbound",
          },
        } as unknown as Change;
        changesList.push(change);
      }

      return { id, threadId, email: structuredClone(summary), change };
    },

    seedChange(change: Change): void {
      changesList.push(structuredClone(change));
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
    },
  };

  return fake;
}
