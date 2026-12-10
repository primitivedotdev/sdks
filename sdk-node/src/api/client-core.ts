import { bytesToBase64, bytesToBase64Url, hexToBytes } from "./encoding.js";
import { EventsResource } from "./events.js";

export {
  type ConversationSyncResult,
  type ConversationSyncState,
  MAX_CONVERSATION_SYNC_PAGES,
  mergeConversationMessages,
  runConversationSync,
} from "./conversation-sync.js";
export * from "./events.js";
export {
  type ChangeStreamEvent,
  type EmailStreamEvent,
  type EmailStreamItem,
  type EmailStreamReadable,
  parseSseStream,
  type SseRawEvent,
  type StreamOptions,
  type StreamStatus,
} from "./sse.js";

/**
 * Primitive API client module.
 *
 * The generated API surface (operations, types, host-aware client,
 * shared error type) lives in the workspace-internal
 * `@primitivedotdev/api-core` package. The bundler inlines that
 * code into the published `@primitivedotdev/sdk` tarball, so
 * consumers see a single package; the split exists only to keep
 * sdk-node and cli-node decoupled at the source level.
 *
 * This module re-exports the api-core surface and adds the
 * higher-level `PrimitiveClient` (send / reply / forward) on top.
 * Those high-level methods depend on the parsed `ReceivedEmail`
 * shape from sdk-node's webhook module, which is why they live
 * here rather than in api-core.
 */

import {
  type AccessMode,
  type AgentAccountResult,
  type AgentClaimLinkResult,
  type AgentClaimResult,
  type AgentClaimStartResult,
  type AgentSelfSummary,
  type CallerIdentity,
  type CreateAgentAccountInput,
  type CreateAgentClaimLinkInput,
  type CreatedKey,
  type CreateKeyInput,
  type CredentialEventList,
  type CredentialKind,
  type CredentialList,
  type CredentialPolicy,
  createPrimitiveApiError,
  type GateDenial,
  type Account as GeneratedAccount,
  type AgentAddressResult as GeneratedAgentAddressResult,
  type AgentClaim as GeneratedAgentClaim,
  type AgentClaimDetailResult as GeneratedAgentClaimDetailResult,
  type AgentClaimWriteResult as GeneratedAgentClaimWriteResult,
  type AgentCredentialBindKind as GeneratedAgentCredentialBindKind,
  type AgentDetailResult as GeneratedAgentDetailResult,
  type AgentDormantCapabilitiesResult as GeneratedAgentDormantCapabilitiesResult,
  type AgentSelfResult as GeneratedAgentSelfResult,
  type AgentWorklogResult as GeneratedAgentWorklogResult,
  type BindAgentCredentialInput as GeneratedBindAgentCredentialInput,
  type BindAgentCredentialResult as GeneratedBindAgentCredentialResult,
  type Change as GeneratedChange,
  type ChangeMessage as GeneratedChangeMessage,
  type ChangePage as GeneratedChangePage,
  type ClaimAgentAddressInput as GeneratedClaimAgentAddressInput,
  type Conversation as GeneratedConversation,
  type CreateAgentClaimInput as GeneratedCreateAgentClaimInput,
  type CreateAgentInput as GeneratedCreateAgentInput,
  type CreateEmailActivityInput as GeneratedCreateEmailActivityInput,
  type CreateThreadActivityInput as GeneratedCreateThreadActivityInput,
  type CreateThreadActivityResult as GeneratedCreateThreadActivityResult,
  type DeleteMemoryData as GeneratedDeleteMemoryData,
  type DeleteMemoryResult as GeneratedDeleteMemoryResult,
  type EmailDetail as GeneratedEmailDetail,
  type EmailListMeta as GeneratedEmailListMeta,
  type EmailReadable as GeneratedEmailReadable,
  type EmailStatus as GeneratedEmailStatus,
  type EmailSummary as GeneratedEmailSummary,
  type ErrorResponse as GeneratedErrorResponse,
  type ForwardEmailInput as GeneratedForwardEmailInput,
  type GetConversationData as GeneratedGetConversationData,
  type GetEmailReadableData as GeneratedGetEmailReadableData,
  type GetMemoryData as GeneratedGetMemoryData,
  type GetMyAgentWorklogData as GeneratedGetMyAgentWorklogData,
  type GetThreadTimelineData as GeneratedGetThreadTimelineData,
  type ListAgentClaimsResult as GeneratedListAgentClaimsResult,
  type ListAgentsData as GeneratedListAgentsData,
  type ListAgentsResult as GeneratedListAgentsResult,
  type ListChangesData as GeneratedListChangesData,
  type ListEmailsData as GeneratedListEmailsData,
  type ListMailActivityActorsData as GeneratedListMailActivityActorsData,
  type ListMyAgentClaimsData as GeneratedListMyAgentClaimsData,
  type ListOrgMailActivityData as GeneratedListOrgMailActivityData,
  type MailActivityActorsResult as GeneratedMailActivityActorsResult,
  type MailActivityEvent as GeneratedMailActivityEvent,
  type MemoryRecord as GeneratedMemoryRecord,
  type MemoryRecordWithValue as GeneratedMemoryRecordWithValue,
  type OrgMailActivityResult as GeneratedOrgMailActivityResult,
  type PaginationMeta as GeneratedPaginationMeta,
  type PauseAgentInput as GeneratedPauseAgentInput,
  type PauseAgentResult as GeneratedPauseAgentResult,
  type RenameAgentAddressInput as GeneratedRenameAgentAddressInput,
  type RenameAgentAddressResult as GeneratedRenameAgentAddressResult,
  type RepeatInput as GeneratedRepeatInput,
  type RepeatingSend as GeneratedRepeatingSend,
  type RepeatingSendStatus as GeneratedRepeatingSendStatus,
  type RepeatStopResult as GeneratedRepeatStopResult,
  type ReplyInput as GeneratedReplyInput,
  type ResumeAgentInput as GeneratedResumeAgentInput,
  type ResumeAgentResult as GeneratedResumeAgentResult,
  type RetireAgentResult as GeneratedRetireAgentResult,
  type SearchMemoriesData as GeneratedSearchMemoriesData,
  type SemanticSearchInput as GeneratedSemanticSearchInput,
  type SemanticSearchMeta as GeneratedSemanticSearchMeta,
  type SemanticSearchResult as GeneratedSemanticSearchResult,
  type SendCompleteAgentClaim as GeneratedSendCompleteAgentClaim,
  type SendCompleteClaim as GeneratedSendCompleteClaim,
  type SendCompleteThreadClaim as GeneratedSendCompleteThreadClaim,
  type SendMailAttachment as GeneratedSendMailAttachment,
  type SendMailInput as GeneratedSendMailInput,
  type SendMailResult as GeneratedSendMailResult,
  type SetMemoryInput as GeneratedSetMemoryInput,
  type StreamChangesData as GeneratedStreamChangesData,
  type StreamEmailsData as GeneratedStreamEmailsData,
  type ThreadActivity as GeneratedThreadActivity,
  type ThreadTimelineResult as GeneratedThreadTimelineResult,
  type UnbindAgentCredentialResult as GeneratedUnbindAgentCredentialResult,
  type UpdateAgentClaimInput as GeneratedUpdateAgentClaimInput,
  type UpdateAgentDormantPinsInput as GeneratedUpdateAgentDormantPinsInput,
  type UpdateAgentDormantPinsResult as GeneratedUpdateAgentDormantPinsResult,
  type UpdateAgentInput as GeneratedUpdateAgentInput,
  type UpdateRepeatingSendRequest as GeneratedUpdateRepeatingSendRequest,
  type UpdateThreadActivityInput as GeneratedUpdateThreadActivityInput,
  type UpdateThreadActivityResult as GeneratedUpdateThreadActivityResult,
  type GroupList,
  operations as generatedOperations,
  isMemoryJsonValue,
  type KeyBuilder,
  type ListCredentialEventsData,
  type MailboxAccessList,
  type Permission,
  PRIMITIVE_REASON_HEADER,
  PRIMITIVE_RUN_ID_HEADER,
  PrimitiveApiClient,
  type PrimitiveApiClientOptions,
  PrimitiveApiError,
  type PrimitiveApiErrorDetails,
  type PrimitiveRateLimit,
  type RevokeCredentialResult,
  type RoleList,
  type RotatedKey,
  type StartAgentClaimInput,
  type UpdatedKey,
  type UpdateKeyInput,
  type VerifyAgentClaimInput,
  validateActivityReason,
  validateActivityRunId,
} from "@primitivedotdev/api-core";
import { buildRepeatStopBody } from "../interactions/repeats.js";
import { type PushResult, pushBytes, pushFile } from "../payloads/index.js";
import { loadNodeFsPromises } from "../payloads/node-fs.js";
import type { ReceivedEmail } from "../webhook/received-email.js";
import {
  type ConversationSyncResult,
  type ConversationSyncState,
  runConversationSync,
} from "./conversation-sync.js";
import {
  type ChangeStreamEvent,
  type EmailStreamEvent,
  type EmailStreamItem,
  openSseStream,
  type StreamOptions,
} from "./sse.js";

export type {
  ReceivedEmail,
  ReceivedEmailAddress,
  ReceivedEmailThread,
} from "../webhook/received-email.js";

// Domain is dot-separated labels (each label excludes '.', '@', whitespace) so
// the quantifiers don't overlap — a plain `[^\s@]+\.[^\s@]+` is a polynomial
// ReDoS on inputs with many dots.
const EMAIL_REGEX = /^[^\s@]+@[^\s.@]+(?:\.[^\s.@]+)+$/;
const MAX_THREAD_REFERENCES = 100;
const MAX_THREAD_HEADER_BYTES = 8 * 1024;
const MAX_FROM_HEADER_LENGTH = 998;
const MAX_TO_HEADER_LENGTH = 320;

function validateAddressHeader(field: string, value: string): void {
  const trimmed = value.trim();
  const maxLength =
    field === "from" ? MAX_FROM_HEADER_LENGTH : MAX_TO_HEADER_LENGTH;

  if (trimmed.length < 3) {
    throw new TypeError(`${field} must be at least 3 characters`);
  }
  if (trimmed.length > maxLength) {
    throw new TypeError(`${field} must be at most ${maxLength} characters`);
  }
}

function validateEmailAddress(field: string, value: string): void {
  if (
    !EMAIL_REGEX.test(value) &&
    // Display-name form: `Name <addr>`. `[^<]+` (not `.+`) before the bracket
    // and the same dot-separated-domain shape keep this ReDoS-free.
    !/^[^<]+<[^\s@]+@[^\s.@]+(?:\.[^\s.@]+)+>$/.test(value)
  ) {
    throw new TypeError(`${field} must be a valid email address`);
  }
}

const TEXT_ENCODER = new TextEncoder();
const QUOTED_LOCAL_EMAIL_REGEX =
  /^"(?:[^"\\]|\\[\x20-\x7e])+"@[^\s.@]+(?:\.[^\s.@]+)+$/;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Pure, dependency-free, Workers-safe single RFC 5322 mailbox check.
 * Accepts bare addresses (`a@b.com`), quoted local parts (`"a b"@b.com`),
 * angle-bracketed addresses (`<a@b.com>`), and display names including quoted
 * strings containing angle brackets (`"Team <US>" <ops@example.com>`).
 */
function isValidSingleMailbox(trimmed: string): boolean {
  if (hasControlChars(trimmed)) return false;

  // Scan outside quoted strings to reject unquoted commas and locate angle brackets.
  let inQuotes = false;
  let escaped = false;
  let lastOpenAngle = -1;
  let lastCloseAngle = -1;
  let unquotedOpenAngles = 0;
  let unquotedCloseAngles = 0;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (inQuotes) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inQuotes = false;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      return false;
    } else if (ch === "<") {
      unquotedOpenAngles += 1;
      lastOpenAngle = i;
    } else if (ch === ">") {
      unquotedCloseAngles += 1;
      lastCloseAngle = i;
    }
  }
  if (inQuotes) return false;

  if (unquotedOpenAngles === 0 && unquotedCloseAngles === 0) {
    return EMAIL_REGEX.test(trimmed) || QUOTED_LOCAL_EMAIL_REGEX.test(trimmed);
  }
  if (
    unquotedOpenAngles === 1 &&
    unquotedCloseAngles === 1 &&
    lastCloseAngle === trimmed.length - 1 &&
    lastOpenAngle < lastCloseAngle
  ) {
    const inner = trimmed.slice(lastOpenAngle + 1, lastCloseAngle).trim();
    return EMAIL_REGEX.test(inner) || QUOTED_LOCAL_EMAIL_REGEX.test(inner);
  }
  return false;
}

function validateRecipientField(
  field: "to" | "cc" | "bcc" | "replyTo",
  value: string | string[] | undefined,
  max: number,
  required: boolean,
): void {
  if (value === undefined) {
    if (!required) return;
    throw new TypeError(`${field} must contain at least one recipient address`);
  }

  const validateOne = (label: string, raw: string) => {
    if (typeof raw !== "string") {
      throw new TypeError(`${label} must be a valid email address`);
    }
    const trimmed = raw.trim();
    if (trimmed.length < 3) {
      throw new TypeError(`${label} must be at least 3 characters`);
    }
    if (TEXT_ENCODER.encode(trimmed).byteLength > MAX_FROM_HEADER_LENGTH) {
      throw new TypeError(
        `${label} must be at most ${MAX_FROM_HEADER_LENGTH} characters`,
      );
    }
    if (!isValidSingleMailbox(trimmed)) {
      throw new TypeError(`${label} must be a valid email address`);
    }
  };

  if (Array.isArray(value)) {
    if (required && value.length === 0) {
      throw new TypeError(
        `${field} must be a non-empty list of email addresses`,
      );
    }
    if (value.length > max) {
      throw new TypeError(
        `${field} must contain at most ${max} recipient addresses`,
      );
    }
    for (const [index, addr] of value.entries()) {
      validateOne(`${field}[${index}]`, addr);
    }
  } else {
    validateOne(field, value);
  }
}

export interface SendThreadInput {
  inReplyTo?: string;
  references?: string[];
}

export type SendAttachment = GeneratedSendMailAttachment;

/**
 * A reference to an already-uploaded Primitive Payloads object, delivered as an
 * attachment without inlining the bytes — the way to send an attachment larger
 * than the inline cap. Upload the object with `payloads.pushFile` / `pushBytes`
 * (client-held CEK), then reference it here. Prefer {@link PrimitiveClient.sendAttachment},
 * which picks inline-vs-reference by size for you.
 */
export interface SendPayloadReference {
  /** 64-char lowercase-hex Merkle root of the finalized object (`PushResult.merkleRoot`). */
  root: string;
  /** Filename presented to the recipient. */
  filename: string;
  /** Optional MIME content type. */
  contentType?: string;
  /**
   * Hex-encoded content-encryption key the recipient needs to decrypt — pass
   * `PushResult.cek` verbatim. `send` converts it to the base64url the wire
   * carries, so the whole SDK surface (push/pull/reference) stays hex.
   */
  cek: string;
}

export interface SendInput {
  from: string;
  /** Primary recipient address or list of 1 to 100 single addresses. */
  to: string | string[];
  /** Optional carbon-copy recipient(s). Each entry must be a single address. */
  cc?: string | string[];
  /** Optional blind-carbon-copy recipient(s). Each entry must be a single address. */
  bcc?: string | string[];
  /** Optional Reply-To address(es), up to 10 single addresses. */
  replyTo?: string | string[];
  subject: string;
  bodyText?: string;
  bodyHtml?: string;
  thread?: SendThreadInput;
  /** Inline attachments (base64 content). Combined raw bytes must stay under the inline cap (~30 MiB). */
  attachments?: SendAttachment[];
  /** Deliver already-uploaded payloads objects by reference (v1: at most one). No size ceiling. */
  payloadAttachments?: SendPayloadReference[];
  wait?: boolean;
  waitTimeoutMs?: number;
  /**
   * Extra headers to set on the message, as `{ Name: value }`: the named
   * allowlist (`Auto-Submitted`, `Precedence`, `X-Auto-Response-Suppress`, ...)
   * or a custom `X-` name of letters, digits and hyphens that is neither
   * credential-like (`X-Auth-Token`, `X-ApiKey`, ...) nor in a reserved family
   * (`X-Primitive*`, `X-Spam*`, `X-Google-*` and similar; see the API
   * reference). The server validates the names and refuses others with a
   * `validation_error`. Headers a send sets can be searched with `header` on
   * the sent-mail list.
   */
  headers?: Record<string, string>;
  /**
   * Key-value tags attached to the send (for webhook filtering and sent-mail search).
   */
  tags?: NonNullable<GeneratedSendMailInput["tags"]>;
  /**
   * List-Unsubscribe configuration (URL and/or mailto address).
   */
  unsubscribe?: NonNullable<GeneratedSendMailInput["unsubscribe"]>;
  /**
   * Mark the message as informational (FYI) where no reply is expected. Allows bodyless sends.
   */
  fyi?: boolean;
  /**
   * Optimistic concurrency fence: refuse the send with 409 if a newer message
   * has arrived in the thread since this message ID.
   */
  ifLatestMessageId?: string;
  /**
   * Optional future execution time (ISO 8601). When set, the send is recorded
   * with status `scheduled` and executed at the requested time instead of
   * immediately. Server-enforced bounds: strictly in the future, at most 30
   * days out. Incompatible with `wait`, `payloadAttachments`, and non-interaction
   * `attachments`. Reschedule via PATCH /sent-emails/{id}; cancel via
   * POST /sent-emails/{id}/cancel.
   */
  scheduledAt?: string;
  /**
   * Send this message now and then again every `everyMinutes` in the same
   * thread. See {@link RepeatOptions}. The result carries `repeatId`.
   */
  repeat?: RepeatOptions;
  /**
   * Atomically fence this send on a claim revision and complete that claim in
   * the same database transaction that accepts the outbound email.
   *
   * Idempotent replays return the original success without re-checking
   * `if_revision`; stale revisions roll back the send with `409 conflict`.
   * Cannot be combined with `scheduledAt` or `repeat`.
   */
  completeClaim?: GeneratedSendCompleteClaim;
}

/**
 * Options for a repeating send or reply. The recipient must be an address of
 * your own organization unless it is entitled to repeat externally, and the
 * send needs exactly one `to` recipient, no cc, bcc or attachments.
 */
export interface RepeatOptions {
  /** Minutes between messages, 1 to 10080. */
  everyMinutes: number;
  /** Skip a repeat while the recipient has sent mail within this many minutes. */
  onlyIfRecipientIdleMinutes?: number;
  /** Let the recipient stop the repeat. Defaults to true. */
  stoppableByRecipient?: boolean;
  /** Total messages including the first, 2 to 10000. */
  maxSends?: number;
  /** ISO 8601 time after which no repeat is sent. */
  until?: string;
}

function buildRepeatInput(repeat: RepeatOptions): GeneratedRepeatInput {
  if (!repeat || typeof repeat !== "object") {
    throw new TypeError("repeat must be an object");
  }
  return {
    every_minutes: repeat.everyMinutes,
    ...(repeat.onlyIfRecipientIdleMinutes !== undefined
      ? { only_if_recipient_idle_minutes: repeat.onlyIfRecipientIdleMinutes }
      : {}),
    ...(repeat.stoppableByRecipient !== undefined
      ? { stoppable_by_recipient: repeat.stoppableByRecipient }
      : {}),
    ...(repeat.maxSends !== undefined ? { max_sends: repeat.maxSends } : {}),
    ...(repeat.until !== undefined ? { until: repeat.until } : {}),
  };
}

/** Attachments at or below this size are sent inline; larger ones are uploaded + referenced. */
const DEFAULT_INLINE_ATTACHMENT_MAX = 25 * 1024 * 1024;

/**
 * Input for {@link PrimitiveClient.sendAttachment}: the normal send fields plus
 * one attachment, given as in-memory `content` OR a file `path`. The SDK sends
 * it inline when it's small and uploads-then-references it when it's large, so
 * the caller never has to choose the mechanism. Provide exactly one of
 * `content` / `path`.
 */
export type SendAttachmentInput = Omit<
  SendInput,
  "attachments" | "payloadAttachments"
> & {
  attachment: {
    filename: string;
    contentType?: string;
    /** In-memory bytes. Use `path` for large files that shouldn't be resident. */
    content?: Uint8Array;
    /** Path to a file streamed from disk (bounded memory) — for large attachments. */
    path?: string;
  };
  /**
   * Size at or below which the attachment goes inline; larger ones are uploaded
   * as an E2E-encrypted payloads object and delivered by reference. Defaults to
   * 25 MiB (the server's inline/offload threshold).
   */
  inlineThreshold?: number;
};

export interface RequestOptions {
  /** Cancel the in-flight request when this signal fires. Surfaces as AbortError. */
  signal?: AbortSignal;
  /** Per-call timeout in milliseconds. Composed with `signal` via AbortSignal.any so either fires AbortError. */
  timeout?: number;
  /** Per-call headers merged on top of client-level headers. Last write wins. */
  headers?: Record<string, string>;
  /** Idempotency key for safe retries. Sent as the Idempotency-Key request header. */
  idempotencyKey?: string;
  /** Per-call X-Primitive-Reason header explaining why this action is being performed. Pass null to clear a client default. */
  reason?: string | null;
  /** Per-call X-Primitive-Run-Id header correlating requests across one agent run. Pass null to clear a client default. */
  runId?: string | null;
}

/**
 * Input shape for `client.reply(email, input)`.
 *
 * Can be a bare string (treated as `text`) or an object. The reply
 * operation calls the server's `/emails/{id}/reply` endpoint, which
 * derives recipients, subject (`Re: <parent>`), and threading headers
 * from the inbound row. The shape here is the small subset of fields
 * the customer can still control:
 *
 * - `text` / `html`: the reply body. At least one is required.
 * - `from`: optional override for the From header. Defaults server-
 *   side to the address that received the inbound. Use to add a
 *   display name (`"Acme Support" <agent@company.com>`) or to reply
 *   from a different verified outbound address. The from-domain must
 *   be a verified outbound domain for your org.
 * - `attachments`: optional inline MIME attachments, using base64
 *   content. The SDK routes replies to the attachment-capable host.
 * - `wait`: when true, wait for the first downstream SMTP delivery
 *   outcome before resolving. Mirrors send-mail's `wait` semantics.
 * - `headers`: optional extra headers, under the same rules as
 *   {@link SendInput.headers}.
 *
 * `subject` is intentionally not accepted: a custom subject silently
 * breaks Gmail's threading because Gmail's Conversation View requires
 * both a References match and a normalized-subject match. Always
 * sends `Re: <parent>` with idempotent prefixing.
 */
export type ReplyInput =
  | string
  | {
      text?: string;
      html?: string;
      from?: string;
      attachments?: SendAttachment[];
      wait?: boolean;
      /** Reply to all recipients on the original message (To and Cc). */
      replyAll?: boolean;
      /** Mark the reply as informational (FYI). Allows bodyless replies. */
      fyi?: boolean;
      /**
       * Optimistic concurrency fence: refuse the reply with 409 if a newer
       * message has arrived in the thread since this message ID.
       */
      ifLatestMessageId?: string;
      /** List-Unsubscribe configuration (URL and/or mailto address). */
      unsubscribe?: NonNullable<GeneratedReplyInput["unsubscribe"]>;
      /** Extra headers. Same rules as {@link SendInput.headers}. */
      headers?: Record<string, string>;
      /** Repeat this reply in the same thread. See {@link RepeatOptions}. */
      repeat?: RepeatOptions;
      /**
       * Atomically fence this reply on a claim revision and complete that claim
       * in the same database transaction that accepts the reply. Cannot be
       * combined with `repeat`.
       */
      completeClaim?: GeneratedSendCompleteClaim;
    };

export interface ForwardInput {
  /** Primary recipient address or array of addresses. Subject to all send restrictions. */
  to: string | string[];
  /** Carbon-copy recipient address or array of addresses. */
  cc?: string | string[];
  /** Blind-carbon-copy recipient address or array of addresses. */
  bcc?: string | string[];
  /** Optional Reply-To address or array of addresses. */
  replyTo?: string | string[];
  /** Optional plain-text introductory note prepended above the forwarded message. */
  text?: string;
  /** Alias for `text` (plain-text introductory note). */
  bodyText?: string;
  /** Optional HTML introductory note prepended above the forwarded message. */
  html?: string;
  /** Alias for `html` (HTML introductory note). */
  bodyHtml?: string;
  /** Optional subject override. Defaults server-side to `Fwd: <original subject>`. */
  subject?: string;
  /** Optional From header override. Defaults server-side from your send scope. */
  from?: string;
  /**
   * Whether to carry the source email attachments onto the forwarded message.
   * Defaults to true on the server. Pass `false` when scheduling a forward of
   * an email that has attachments.
   */
  includeAttachments?: boolean;
  /** Optional additional inline attachments appended after any carried source attachments. */
  attachments?: SendAttachment[];
  /** Extra headers under the same allowlist and rules as {@link SendInput.headers}. */
  headers?: Record<string, string>;
  /** Optional one-click unsubscribe headers under the same rules as `/send-mail`. */
  unsubscribe?: GeneratedForwardEmailInput["unsubscribe"];
  /** Optional metadata tags stored with the send record. */
  tags?: Array<{ name: string; value: string }>;
  /** When true, block until the first downstream SMTP delivery outcome returns. */
  wait?: boolean;
  /** Maximum milliseconds to wait for delivery when `wait` is true (1000 to 30000). */
  waitTimeoutMs?: number;
  /**
   * Optional future execution time (ISO 8601), forwarded through to the
   * underlying send. Same semantics and server-enforced bounds as
   * {@link SendInput.scheduledAt}. Pass `includeAttachments: false` when
   * scheduling a forward of an email that has attachments.
   */
  scheduledAt?: string;
  /**
   * Atomically fence this forward on a claim revision and complete that claim
   * in the same database transaction that accepts the forward.
   */
  completeClaim?: GeneratedSendCompleteClaim;
}

/**
 * How the idempotency key of a replayed send was derived.
 *
 * - `explicit`: the request carried an idempotency key.
 * - `auto_content`: the request carried none, so the API derived one from
 *   the request content (recipients included) and a fixed 5-minute window.
 * - `function_trigger`: a keyless send made by a Function; the key came
 *   from the content, the Function and the email or event that invoked it.
 */
export type SendIdempotencyKeySource = NonNullable<
  GeneratedSendMailResult["idempotency"]
>["key_source"];

/**
 * Why a send was answered with an existing send instead of being made.
 * Present on {@link SendResult} only when `idempotentReplay` is true:
 * nothing was sent for that request.
 */
export interface SendIdempotency {
  /** Always true. The object is absent on a request that sent. */
  replayed: true;
  keySource: SendIdempotencyKeySource;
  /** The send this request collapsed onto. Same value as `SendResult.id`. */
  originalSentEmailId: string;
  /** When that send was created (ISO 8601). */
  originalCreatedAt: string | null;
  /**
   * Length of the content window (300) when an `auto_content` key matched
   * on content. Null for `explicit` and `function_trigger` keys, which
   * have no window, and for a keyless reply matched because its parent
   * already has a reply (`dedupReason: "parent_already_replied"`).
   */
  windowSeconds: number | null;
}

export interface SendResult {
  id: string;
  status: GeneratedSendMailResult["status"];
  /**
   * The bare from-address actually written on the wire. Load-bearing on the
   * server-derived reply path, where `from` is derived from the inbound rather
   * than anything the caller passed.
   */
  from: string;
  queueId: string | null;
  accepted: string[];
  rejected: string[];
  /** Null when a replayed send was stored without one. */
  clientIdempotencyKey: string | null;
  /** Null when a replayed send was stored without one. */
  requestId: string | null;
  contentHash: string;
  /**
   * True when the response replays a previously-recorded send keyed by
   * `clientIdempotencyKey` (same key, same canonical payload). False on
   * a fresh send and on gate-denied responses.
   */
  idempotentReplay: boolean;
  /**
   * Present only when `idempotentReplay` is true. Says how the key that
   * matched was derived and which earlier send answered this request.
   */
  idempotency?: SendIdempotency;
  /**
   * Why the response was a replay: `content_hash_match` (the idempotency
   * key matched an earlier send) or `parent_already_replied` (a keyless
   * reply to an email that already has a reply). Absent on a fresh send.
   */
  dedupReason?: string;
  deliveryStatus?: GeneratedSendMailResult["delivery_status"];
  smtpResponseCode?: number | null;
  smtpResponseText?: string;
  /**
   * Echoed requested execution time on a `scheduled` response (ISO 8601).
   * Absent on immediate sends.
   */
  scheduledAt?: string;
  /** Present when the request carried `repeat`; manage it with `client.repeats`. */
  repeatId?: string;
}

/**
 * Page of semantic-search results plus pagination meta. Returned by
 * `PrimitiveClient.semanticSearch`. `data` is the ranked rows (newest
 * tiebreak first within equal scores); `meta.cursor` is non-null when
 * there's another page.
 */
export interface SemanticSearchResponse {
  data: GeneratedSemanticSearchResult[];
  meta: GeneratedSemanticSearchMeta;
}

export type MemoryJsonValue =
  | null
  | string
  | number
  | boolean
  | MemoryJsonValue[]
  | { [key: string]: MemoryJsonValue };
export type MemorySetInput = Omit<GeneratedSetMemoryInput, "value"> & {
  value: MemoryJsonValue;
};
export type MemoryGetInput = GeneratedGetMemoryData["query"];
export type MemoryDeleteInput = GeneratedDeleteMemoryData["query"];
export type MemoryRecord = Omit<GeneratedMemoryRecord, "value"> & {
  value?: MemoryJsonValue;
};
export type MemoryRecordWithValue = Omit<
  GeneratedMemoryRecordWithValue,
  "value"
> & {
  value: MemoryJsonValue;
};

export type MemorySearchInput = Omit<
  NonNullable<GeneratedSearchMemoriesData["query"]>,
  "include_value"
> & {
  /**
   * Return memory values with each record. Defaults to true. Use false for
   * metadata-only key scans.
   */
  includeValue?: boolean;
  /**
   * Wire-compatible spelling for callers that already use generated query
   * field names. Boolean values are accepted for convenience and normalized
   * to the API's `"true"` / `"false"` strings.
   */
  include_value?: "true" | "false" | boolean;
};

export interface MemorySearchResponse {
  data: Array<GeneratedMemoryRecord | GeneratedMemoryRecordWithValue>;
  meta: GeneratedPaginationMeta;
}

function validateThreadHeaderValue(field: string, value: string): void {
  if (value.trim().length === 0) {
    throw new TypeError(`${field} must be a non-empty string`);
  }
  if (
    [...value].some((char) => {
      const code = char.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    })
  ) {
    throw new TypeError(`${field} must not contain control characters`);
  }
  if (value.length > 998) {
    throw new TypeError(`${field} must be at most 998 characters`);
  }
}

function decodedBase64Bytes(base64: string): number {
  const clean = base64.replace(/\s+/g, "");
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.floor((clean.length * 3) / 4) - padding;
}

function isAllowedScheduledInteractionAttachment(
  attachments: SendAttachment[] | undefined,
): boolean {
  if (!attachments || attachments.length === 0) return true;
  if (attachments.length !== 1) return false;
  const [only] = attachments;
  return (
    only.filename === "interaction.json" &&
    decodedBase64Bytes(only.content_base64) <= 8192
  );
}

function validateRecipientListField(
  field: "to" | "cc" | "bcc" | "replyTo",
  value: string | string[] | undefined,
  max = 100,
): void {
  if (value === undefined) return;
  const entries = Array.isArray(value) ? value : [value];
  if (entries.length === 0) {
    throw new TypeError(`${field} must contain at least one recipient address`);
  }
  if (entries.length > max) {
    throw new TypeError(
      `${field} must contain at most ${max} recipient addresses`,
    );
  }
  for (const [index, addr] of entries.entries()) {
    const label = Array.isArray(value) ? `${field}[${index}]` : field;
    validateAddressHeader(label, addr);
    validateEmailAddress(label, addr);
  }
}

function validateSendInput(input: SendInput): void {
  validateAddressHeader("from", input.from);
  if (input.to === undefined) {
    throw new TypeError("to must contain at least one recipient address");
  }
  validateRecipientListField("to", input.to, 100);
  validateRecipientListField("cc", input.cc, 100);
  validateRecipientListField("bcc", input.bcc, 100);
  validateRecipientListField("replyTo", input.replyTo, 10);

  if (input.subject.trim().length === 0) {
    throw new TypeError("subject must be a non-empty string");
  }

  if (!input.bodyText && !input.bodyHtml && input.fyi !== true) {
    throw new TypeError("one of bodyText or bodyHtml is required");
  }

  if (input.thread?.inReplyTo) {
    validateThreadHeaderValue("thread.inReplyTo", input.thread.inReplyTo);
  }

  if (input.thread?.references) {
    if (input.thread.references.length > MAX_THREAD_REFERENCES) {
      throw new TypeError(
        `thread.references must contain at most ${MAX_THREAD_REFERENCES} values`,
      );
    }
    for (const [index, reference] of input.thread.references.entries()) {
      validateThreadHeaderValue(`thread.references[${index}]`, reference);
    }
    if (input.thread.references.join(" ").length > MAX_THREAD_HEADER_BYTES) {
      throw new TypeError(
        `thread.references header must be at most ${MAX_THREAD_HEADER_BYTES} characters`,
      );
    }
  }

  if (input.waitTimeoutMs !== undefined) {
    if (!Number.isInteger(input.waitTimeoutMs)) {
      throw new TypeError("waitTimeoutMs must be an integer");
    }
    if (input.waitTimeoutMs < 1000 || input.waitTimeoutMs > 30000) {
      throw new TypeError("waitTimeoutMs must be between 1000 and 30000");
    }
  }

  if (input.scheduledAt !== undefined) {
    // Time-window bounds (future, <= 30 days) are left to the server so a
    // skewed client clock can't reject a valid request. The structural
    // incompatibilities below are clock-independent, so fail them fast.
    if (Number.isNaN(Date.parse(input.scheduledAt))) {
      throw new TypeError("scheduledAt must be an ISO 8601 date-time string");
    }
    if (input.wait === true) {
      throw new TypeError(
        "wait cannot be combined with scheduledAt (a scheduled send resolves after this request completes)",
      );
    }
    if (
      input.payloadAttachments?.length ||
      !isAllowedScheduledInteractionAttachment(input.attachments)
    ) {
      throw new TypeError(
        "attachments are not supported on scheduled sends yet; use an immediate send",
      );
    }
  }
}

function validateForwardInput(input: ForwardInput): void {
  validateRecipientField("to", input.to, 100, true);
  validateRecipientField("cc", input.cc, 100, false);
  validateRecipientField("bcc", input.bcc, 100, false);
  validateRecipientField("replyTo", input.replyTo, 10, false);

  if (input.from !== undefined) {
    validateAddressHeader("from", input.from);
  }

  if (input.subject !== undefined && input.subject.trim().length === 0) {
    throw new TypeError("subject must be a non-empty string");
  }

  if (input.text !== undefined && input.bodyText !== undefined) {
    throw new TypeError("Pass only one of text or bodyText");
  }
  if (input.html !== undefined && input.bodyHtml !== undefined) {
    throw new TypeError("Pass only one of html or bodyHtml");
  }

  if (input.waitTimeoutMs !== undefined) {
    if (!Number.isInteger(input.waitTimeoutMs)) {
      throw new TypeError("waitTimeoutMs must be an integer");
    }
    if (input.waitTimeoutMs < 1000 || input.waitTimeoutMs > 30000) {
      throw new TypeError("waitTimeoutMs must be between 1000 and 30000");
    }
  }

  if (input.scheduledAt !== undefined) {
    if (Number.isNaN(Date.parse(input.scheduledAt))) {
      throw new TypeError("scheduledAt must be an ISO 8601 date-time string");
    }
    if (input.wait === true) {
      throw new TypeError("wait cannot be combined with scheduledAt");
    }
    if (input.includeAttachments === true) {
      throw new TypeError(
        "includeAttachments cannot be true when scheduledAt is set",
      );
    }
    if (input.attachments?.length) {
      throw new TypeError(
        "attachments are not supported on scheduled sends yet; use an immediate send",
      );
    }
  }
}

function isAbortLikeError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "AbortError" || error.name === "TimeoutError";
}

function parseRetryAfterHeader(
  response: Response | undefined,
): number | undefined {
  if (!response) return undefined;
  const raw = response.headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number.parseInt(raw, 10);
  return Number.isFinite(seconds) ? seconds : undefined;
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

// On a 429 the `ratelimit-*` headers describe the limiter that rejected the
// request. On other statuses they describe the API budget instead, so they
// are not attached to those errors.
function parseRateLimitHeaders(
  response: Response | undefined,
): PrimitiveRateLimit | undefined {
  if (response?.status !== 429) return undefined;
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

function parseApiErrorPayload(payload: unknown): ParsedApiError {
  const fallback: ParsedApiError = {
    message: "Primitive API request failed",
    code: undefined,
    gates: undefined,
    requestId: undefined,
    details: undefined,
  };

  if (!payload || typeof payload !== "object") {
    return fallback;
  }

  if (
    "error" in payload &&
    payload.error &&
    typeof payload.error === "object"
  ) {
    const err = payload.error as {
      message?: unknown;
      code?: unknown;
      gates?: unknown;
      request_id?: unknown;
      details?: unknown;
    };
    return {
      message: typeof err.message === "string" ? err.message : fallback.message,
      code: typeof err.code === "string" ? err.code : undefined,
      gates: Array.isArray(err.gates) ? (err.gates as GateDenial[]) : undefined,
      requestId:
        typeof err.request_id === "string" ? err.request_id : undefined,
      details:
        err.details && typeof err.details === "object"
          ? (err.details as PrimitiveApiErrorDetails)
          : undefined,
    };
  }

  if ("message" in payload && typeof payload.message === "string") {
    return { ...fallback, message: payload.message };
  }

  return fallback;
}

export type PrimitiveClientOptions = PrimitiveApiClientOptions;

/** Original attachment bytes and server-provided download metadata. */
export interface AttachmentPartDownload {
  bytes: Uint8Array;
  sha256: string | null;
  contentDisposition: string | null;
  cacheControl: string | null;
}

interface ResolvedRequestOptions {
  signal?: AbortSignal;
  headers?: Record<string, string | null>;
}

function resolveRequestOptions(
  options: RequestOptions | undefined,
): ResolvedRequestOptions {
  const signals: AbortSignal[] = [];
  if (options?.signal) signals.push(options.signal);
  if (options?.timeout !== undefined) {
    signals.push(AbortSignal.timeout(options.timeout));
  }

  const signal =
    signals.length === 0
      ? undefined
      : signals.length === 1
        ? signals[0]
        : AbortSignal.any(signals);

  const headersObj = new Headers(options?.headers ?? undefined);
  if (options?.idempotencyKey) {
    headersObj.set("Idempotency-Key", options.idempotencyKey);
  }
  if (options?.reason !== undefined && options.reason !== null) {
    headersObj.set(
      PRIMITIVE_REASON_HEADER,
      validateActivityReason(options.reason),
    );
  }
  if (options?.runId !== undefined && options.runId !== null) {
    headersObj.set(
      PRIMITIVE_RUN_ID_HEADER,
      validateActivityRunId(options.runId),
    );
  }
  const headers: Record<string, string | null> = Object.fromEntries(
    headersObj.entries(),
  );
  if (options?.reason === null) {
    delete headers[PRIMITIVE_REASON_HEADER.toLowerCase()];
    headers[PRIMITIVE_REASON_HEADER] = null;
  }
  if (options?.runId === null) {
    delete headers[PRIMITIVE_RUN_ID_HEADER.toLowerCase()];
    headers[PRIMITIVE_RUN_ID_HEADER] = null;
  }

  const resolved: ResolvedRequestOptions = {};
  if (signal) resolved.signal = signal;
  if (Object.keys(headers).length > 0) resolved.headers = headers;
  return resolved;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function rejectGeneratedOptionsShape(
  value: unknown,
  method: "set" | "get" | "delete" | "search",
): void {
  if (!isRecord(value)) return;
  if ("client" in value || "body" in value || "query" in value) {
    const example =
      method === "set"
        ? "client.memories.set({ key, value })"
        : method === "search"
          ? "client.memories.search({ prefix })"
          : `client.memories.${method}({ key })`;
    throw new TypeError(
      `client.memories.${method} takes the memory fields directly; use ${example}, not the generated operation options shape.`,
    );
  }
}

function assertMemoryJsonValue(
  value: unknown,
): asserts value is MemoryJsonValue {
  if (isMemoryJsonValue(value)) return;
  throw new TypeError(
    "client.memories.set value must be a JSON value: string, finite number, boolean, null, array, or plain object. Undefined, bigint, symbol, function, NaN, Infinity, sparse arrays, class instances, and cyclic values are not valid memory values.",
  );
}

function assertMemorySetInput(input: unknown): asserts input is MemorySetInput {
  if (!isRecord(input)) {
    throw new TypeError(
      "client.memories.set takes the memory fields directly; use client.memories.set({ key, value }).",
    );
  }
  if (!("value" in input)) {
    throw new TypeError("client.memories.set requires a value field.");
  }
  assertMemoryJsonValue(input.value);
}

function assertMemoryQueryInput(
  input: unknown,
  method: "get" | "delete" | "search",
): asserts input is Record<string, unknown> {
  if (isRecord(input)) return;
  const example =
    method === "search"
      ? "client.memories.search({ prefix })"
      : `client.memories.${method}({ key })`;
  throw new TypeError(
    `client.memories.${method} takes the memory fields directly; use ${example}.`,
  );
}

function normalizeMemorySearchInput(
  input: MemorySearchInput | undefined,
): GeneratedSearchMemoriesData["query"] {
  if (input === undefined) return undefined;
  assertMemoryQueryInput(input, "search");
  if (isRecord(input) && "query" in input) {
    if (typeof input.query !== "string") {
      rejectGeneratedOptionsShape(input, "search");
    }
    throw new TypeError(
      "client.memories.search is key-prefix search; pass { prefix } directly. For free-text mail search, use client.semanticSearch(...).",
    );
  }
  rejectGeneratedOptionsShape(input, "search");

  const { includeValue, include_value, ...rest } = input;
  const normalized: NonNullable<GeneratedSearchMemoriesData["query"]> = {
    ...rest,
  };
  const includeValueRaw =
    include_value !== undefined ? include_value : includeValue;
  if (includeValueRaw !== undefined) {
    normalized.include_value =
      typeof includeValueRaw === "boolean"
        ? includeValueRaw
          ? "true"
          : "false"
        : includeValueRaw;
  }
  return normalized;
}

/**
 * Generic `{ success, data }` envelope unwrap for the simple
 * data-returning agent operations. Mirrors the error-mapping path of
 * `unwrapSendResult` so every agent call surfaces a `PrimitiveApiError`
 * with code / status / request id / retry-after, and re-throws abort and
 * timeout errors untouched. `label` names the resource in the
 * empty-body error message.
 */
/**
 * Unwrap a generated operation `{ data, error, response }` result into its
 * `data.data` payload, throwing `PrimitiveApiError` (or `GrantForbiddenError`
 * on `403 grant_forbidden`) when the call failed.
 */
export function unwrapApiResult<T>(
  result: {
    data?: { data?: T } | undefined;
    error?: GeneratedErrorResponse | unknown;
    response?: Response;
  },
  label = "response",
): T {
  return unwrapData<T>(result, label);
}

/**
 * Unwrap a generated operation `{ data, error, response }` result into both
 * its `data` payload and `meta` block (for paginated endpoints such as
 * `listEmails` where `meta.cursor` and `meta.has_more` live alongside `data`).
 */
export function unwrapApiEnvelope<TData, TMeta = unknown>(
  result: {
    data?: { data?: TData; meta?: TMeta } | undefined;
    error?: GeneratedErrorResponse | unknown;
    response?: Response;
  },
  label = "response",
): { data: TData; meta: TMeta } {
  const data = unwrapData<TData>(result, label);
  return { data, meta: result.data?.meta as TMeta };
}

export type ClaimConflictReason = "already_exists" | "revision_mismatch";

/**
 * Structured representation of a `409 conflict` returned by either a
 * thread-scoped activity claim (`error.details.activity`) or a cross-thread
 * agent claim (`error.details.claim`).
 */
export type ClaimConflict =
  | {
      kind: "thread";
      reason: ClaimConflictReason;
      activity: GeneratedThreadActivity;
      expectedRevision?: number;
      currentRevision?: number;
      error: PrimitiveApiError;
    }
  | {
      kind: "agent";
      reason: ClaimConflictReason;
      claim: GeneratedAgentClaim;
      expectedRevision?: number;
      currentRevision?: number;
      error: PrimitiveApiError;
    };

/**
 * Inspect an unknown thrown error and return a typed `ClaimConflict` when it is
 * a `409 conflict` from either a thread activity claim (`error.details.activity`)
 * or a cross-thread agent claim (`error.details.claim`). Returns `null` for any
 * other error.
 */
export function claimConflict(error: unknown): ClaimConflict | null {
  if (!(error instanceof PrimitiveApiError)) return null;
  if (error.status !== 409 || error.code !== "conflict") return null;
  const details = error.details as Record<string, unknown> | undefined;
  if (!details || typeof details !== "object") return null;
  const reason: ClaimConflictReason =
    details.reason === "revision_mismatch"
      ? "revision_mismatch"
      : "already_exists";
  const expectedRevision =
    typeof details.expected_revision === "number"
      ? details.expected_revision
      : undefined;
  const currentRevision =
    typeof details.current_revision === "number"
      ? details.current_revision
      : undefined;

  if (
    details.claim &&
    typeof details.claim === "object" &&
    !Array.isArray(details.claim)
  ) {
    return {
      kind: "agent",
      reason,
      claim: details.claim as GeneratedAgentClaim,
      ...(expectedRevision !== undefined ? { expectedRevision } : {}),
      ...(currentRevision !== undefined ? { currentRevision } : {}),
      error,
    };
  }
  if (
    details.activity &&
    typeof details.activity === "object" &&
    !Array.isArray(details.activity)
  ) {
    return {
      kind: "thread",
      reason,
      activity: details.activity as GeneratedThreadActivity,
      ...(expectedRevision !== undefined ? { expectedRevision } : {}),
      ...(currentRevision !== undefined ? { currentRevision } : {}),
      error,
    };
  }
  return null;
}

function unwrapData<T>(
  result: {
    data?: { data?: T } | undefined;
    error?: GeneratedErrorResponse | unknown;
    response?: Response;
  },
  label: string,
): T {
  const response = (result as { response?: Response }).response;

  if (result.error) {
    if (isAbortLikeError(result.error)) {
      throw result.error;
    }
    const parsed = parseApiErrorPayload(result.error);
    throw createPrimitiveApiError(parsed.message, {
      payload: result.error,
      status: response?.status,
      code: parsed.code,
      gates: parsed.gates,
      requestId: parsed.requestId,
      retryAfter: parseRetryAfterHeader(response),
      rateLimit: parseRateLimitHeaders(response),
      details: parsed.details,
      cause: result.error instanceof Error ? result.error : undefined,
    });
  }

  if (result.data?.data === undefined) {
    throw new PrimitiveApiError(`Primitive API returned no ${label}`, {
      payload: result,
      status: response?.status,
    });
  }

  return result.data.data;
}

/**
 * Agent-account operations, grouped under `client.agent`.
 *
 * These cover the emailless agent lifecycle: create a zero-touch account
 * (no auth required), then later upgrade it to a full developer account by
 * confirming an email (the claim flow, authenticated by the agent's own
 * API key). Field shapes are the generated request/response types, matching
 * the documented API surface.
 */
export class AgentResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  /**
   * Create an emailless agent account. Unauthenticated: call this on a
   * client constructed without an API key. Returns a one-time `api_key`
   * (prefixed `prim_`, shown once) plus a provisioned managed inbox. The
   * account is on the reply-only `agent` plan and can be upgraded later via
   * the claim flow.
   */
  async createAccount(
    input: CreateAgentAccountInput,
    options?: RequestOptions,
  ): Promise<AgentAccountResult> {
    const result = await generatedOperations.createAgentAccount({
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<AgentAccountResult>(result, "agent account");
  }

  /**
   * Start the email-claim upgrade for the authenticated agent account.
   * Sends a verification code to `email` and returns the claim session id
   * plus resend timing. Authenticated by the agent's own API key.
   */
  async claimStart(
    input: StartAgentClaimInput,
    options?: RequestOptions,
  ): Promise<AgentClaimStartResult> {
    const result = await generatedOperations.startAgentClaim({
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<AgentClaimStartResult>(result, "claim start result");
  }

  /**
   * Confirm the claim verification code and upgrade the account to the
   * `developer` plan. The org id, API key, and managed inbox carry over;
   * the send cap lifts.
   */
  async claimVerify(
    input: VerifyAgentClaimInput,
    options?: RequestOptions,
  ): Promise<AgentClaimResult> {
    const result = await generatedOperations.verifyAgentClaim({
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<AgentClaimResult>(result, "claim result");
  }

  /**
   * Mint a browser claim link to hand to a human for the email-confirmation
   * upgrade. `claim_url` is null when the API host has no web origin to
   * build the link.
   */
  async claimLink(
    input: CreateAgentClaimLinkInput = {},
    options?: RequestOptions,
  ): Promise<AgentClaimLinkResult> {
    const result = await generatedOperations.createAgentClaimLink({
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<AgentClaimLinkResult>(result, "claim link result");
  }
}

// A `since` cursor strictly before any real row, used when a caller streams the
// inbox without supplying a starting cursor: the stream then yields the org's
// inbound mail oldest-first and tails new arrivals. (To process only mail that
// arrives from now on, persist a cursor and pass it as `since`.)
const INBOX_EPOCH_CURSOR =
  "1970-01-01T00:00:00.000000Z|00000000-0000-0000-0000-000000000000";
const DEFAULT_WAIT_SECONDS = 30;

/**
 * One inbound email from the forward tail, plus the cursor positioned just
 * after it and a bound `reply()`. Persist `cursor` after processing to resume
 * the stream exactly where you left off; the stream advances one email at a
 * time, so the cursor is per-email exact.
 *
 * Carries every field of the server's `EmailSummary` row under its API name
 * (`snippet`, `copies`, `sent_email_id`, `from_header_email` and the rest),
 * plus the camelCase convenience fields below.
 */
export interface InboundEmail extends GeneratedEmailSummary {
  id: string;
  messageId: string | null;
  /** SMTP envelope sender (return-path) of the inbound mail. */
  from: string;
  to: string;
  subject: string | null;
  status: GeneratedEmailStatus;
  domain: string;
  spamScore: number | null;
  threadId: string | null;
  createdAt: string;
  receivedAt: string;
  /** Forward-tail cursor positioned just after this email (persist to resume). */
  cursor: string;
  /** Reply to this email. Reply-only agents may reply to senders that mailed them. */
  reply(input: ReplyInput, options?: RequestOptions): Promise<SendResult>;
  /** Forward this email to new recipients. Subject to all outbound send restrictions. */
  forward(input: ForwardInput, options?: RequestOptions): Promise<SendResult>;
}

export interface InboxStreamOptions {
  /** Resume cursor. Omit to stream from the beginning (oldest-first) then tail. */
  since?: string;
  /** Per-request long-poll hold in seconds (1-30). Default 30. */
  waitSeconds?: number;
  /** Stop the stream when this fires. */
  signal?: AbortSignal;
  /**
   * Only mail whose server-decided `automated` verdict has this value:
   * `false` skips bounces, auto-replies, list and newsletter mail on the
   * server. Omit for all mail. A server without the filter rejects it.
   */
  automated?: boolean;
  /** Per-call X-Primitive-Reason header. Pass null to clear a client default. */
  reason?: string | null;
  /** Per-call X-Primitive-Run-Id header. Pass null to clear a client default. */
  runId?: string | null;
}

export interface WaitForNextOptions {
  since?: string;
  waitSeconds?: number;
  signal?: AbortSignal;
  /**
   * Only mail whose server-decided `automated` verdict has this value:
   * `false` skips bounces, auto-replies, list and newsletter mail on the
   * server. Omit for all mail. A server without the filter rejects it.
   */
  automated?: boolean;
  /** Per-call X-Primitive-Reason header. Pass null to clear a client default. */
  reason?: string | null;
  /** Per-call X-Primitive-Run-Id header. Pass null to clear a client default. */
  runId?: string | null;
}

function automatedQuery(automated: boolean | undefined): {
  automated?: "true" | "false";
} {
  return automated === undefined
    ? {}
    : { automated: automated ? "true" : "false" };
}

function buildReplyBody(input: ReplyInput): GeneratedReplyInput {
  const resolved = typeof input === "string" ? { text: input } : input;
  // Reject a subject override loudly (mirrors PrimitiveClient.reply): a custom
  // subject silently breaks Gmail threading, so it is never accepted.
  if ("subject" in resolved) {
    throw new TypeError(
      "reply does not support a subject override; the server prepends 'Re:' to the parent's subject for thread continuity",
    );
  }
  if (!resolved.text && !resolved.html && resolved.fyi !== true) {
    throw new TypeError("reply requires text or html");
  }
  return {
    ...(resolved.text !== undefined ? { body_text: resolved.text } : {}),
    ...(resolved.html !== undefined ? { body_html: resolved.html } : {}),
    ...(resolved.from !== undefined ? { from: resolved.from } : {}),
    ...(resolved.attachments !== undefined
      ? { attachments: resolved.attachments }
      : {}),
    ...(resolved.wait !== undefined ? { wait: resolved.wait } : {}),
    ...(resolved.replyAll !== undefined
      ? { reply_all: resolved.replyAll }
      : {}),
    ...(resolved.fyi !== undefined ? { fyi: resolved.fyi } : {}),
    ...(resolved.ifLatestMessageId !== undefined
      ? { if_latest_message_id: resolved.ifLatestMessageId }
      : {}),
    ...(resolved.unsubscribe !== undefined
      ? { unsubscribe: resolved.unsubscribe }
      : {}),
    ...(resolved.headers !== undefined &&
    Object.keys(resolved.headers).length > 0
      ? { headers: resolved.headers }
      : {}),
    ...(resolved.repeat !== undefined
      ? { repeat: buildRepeatInput(resolved.repeat) }
      : {}),
    ...(resolved.completeClaim !== undefined
      ? { complete_claim: resolved.completeClaim }
      : {}),
  };
}

async function replyById(
  client: PrimitiveApiClient["client"],
  id: string,
  input: ReplyInput,
  options?: RequestOptions,
): Promise<SendResult> {
  const result = await generatedOperations.replyToEmail({
    body: buildReplyBody(input),
    path: { id },
    ...resolveRequestOptions(options),
    client,
    responseStyle: "fields",
  });
  return unwrapSendResult(result);
}

function nonEmptyRecipientField(
  value: string | string[] | undefined,
): string | string[] | undefined {
  if (value === undefined) return undefined;
  if (Array.isArray(value)) return value.length > 0 ? value : undefined;
  return value;
}

function buildForwardBody(input: ForwardInput): GeneratedForwardEmailInput {
  validateForwardInput(input);
  const bodyText = input.text ?? input.bodyText;
  const bodyHtml = input.html ?? input.bodyHtml;
  const cc = nonEmptyRecipientField(input.cc);
  const bcc = nonEmptyRecipientField(input.bcc);
  const replyTo = nonEmptyRecipientField(input.replyTo);
  return {
    to: input.to,
    ...(cc !== undefined ? { cc } : {}),
    ...(bcc !== undefined ? { bcc } : {}),
    ...(replyTo !== undefined ? { reply_to: replyTo } : {}),
    ...(input.from !== undefined ? { from: input.from } : {}),
    ...(input.subject !== undefined ? { subject: input.subject } : {}),
    ...(bodyText !== undefined ? { body_text: bodyText } : {}),
    ...(bodyHtml !== undefined ? { body_html: bodyHtml } : {}),
    ...(input.includeAttachments !== undefined
      ? { include_attachments: input.includeAttachments }
      : {}),
    ...(input.attachments?.length ? { attachments: input.attachments } : {}),
    ...(input.headers !== undefined && Object.keys(input.headers).length > 0
      ? { headers: input.headers }
      : {}),
    ...(input.unsubscribe !== undefined
      ? { unsubscribe: input.unsubscribe }
      : {}),
    ...(input.tags?.length ? { tags: input.tags } : {}),
    ...(input.wait !== undefined ? { wait: input.wait } : {}),
    ...(input.waitTimeoutMs !== undefined
      ? { wait_timeout_ms: input.waitTimeoutMs }
      : {}),
    ...(input.scheduledAt !== undefined
      ? { scheduled_at: input.scheduledAt }
      : {}),
    ...(input.completeClaim !== undefined
      ? { complete_claim: input.completeClaim }
      : {}),
  };
}

async function forwardById(
  client: PrimitiveApiClient["client"],
  id: string,
  input: ForwardInput,
  options?: RequestOptions,
): Promise<SendResult> {
  if (typeof id !== "string" || id.trim().length === 0) {
    throw new TypeError("email id must be a non-empty string");
  }
  const result = await generatedOperations.forwardEmail({
    body: buildForwardBody(input),
    path: { id },
    ...resolveRequestOptions(options),
    client,
    responseStyle: "fields",
  });
  return unwrapSendResult(result);
}

async function forwardSentById(
  client: PrimitiveApiClient["client"],
  id: string,
  input: ForwardInput,
  options?: RequestOptions,
): Promise<SendResult> {
  if (typeof id !== "string" || id.trim().length === 0) {
    throw new TypeError("sentEmailId must be a non-empty string");
  }
  const result = await generatedOperations.forwardSentEmail({
    body: buildForwardBody(input),
    path: { id },
    ...resolveRequestOptions(options),
    client,
    responseStyle: "fields",
  });
  return unwrapSendResult(result);
}

function toInboundEmail(
  row: GeneratedEmailSummary,
  cursor: string,
  client: PrimitiveApiClient["client"],
): InboundEmail {
  return {
    ...row,
    id: row.id,
    messageId: row.message_id ?? null,
    from: row.sender,
    to: row.recipient,
    subject: row.subject ?? null,
    status: row.status,
    domain: row.domain,
    spamScore: row.spam_score ?? null,
    threadId: row.thread_id ?? null,
    createdAt: row.created_at,
    receivedAt: row.received_at,
    cursor,
    reply: (input, options) => replyById(client, row.id, input, options),
    forward: (input, options) => forwardById(client, row.id, input, options),
  };
}

/** Unwrap a `listEmails` page into rows + the next forward-tail cursor. */
function unwrapInboxPage(result: {
  data?:
    | { data?: GeneratedEmailSummary[]; meta?: { cursor?: string | null } }
    | undefined;
  error?: GeneratedErrorResponse | unknown;
  response?: Response;
}): { emails: GeneratedEmailSummary[]; cursor: string | null } {
  const response = (result as { response?: Response }).response;
  if (result.error) {
    if (isAbortLikeError(result.error)) throw result.error;
    const parsed = parseApiErrorPayload(result.error);
    throw createPrimitiveApiError(parsed.message, {
      payload: result.error,
      status: response?.status,
      code: parsed.code,
      gates: parsed.gates,
      requestId: parsed.requestId,
      retryAfter: parseRetryAfterHeader(response),
      rateLimit: parseRateLimitHeaders(response),
      details: parsed.details,
      cause: result.error instanceof Error ? result.error : undefined,
    });
  }
  return {
    emails: result.data?.data ?? [],
    cursor: result.data?.meta?.cursor ?? null,
  };
}

/**
 * Inbound mail, grouped under `client.inbox`. Wraps the GET /v1/emails forward
 * tail (`?since` + `?wait` long-poll) so an agent's receive loop is a single
 * `for await`, with the cursor advanced for you.
 */
export class InboxResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  /**
   * Stream inbound emails as they arrive. Long-polls the forward tail, yielding
   * one email at a time and advancing the cursor. Resumes from `since` (omit to
   * start oldest-first); stops when `signal` aborts.
   *
   *   for await (const email of client.inbox.stream()) {
   *     await email.reply("got it");
   *   }
   */
  async *stream(
    options: InboxStreamOptions = {},
  ): AsyncGenerator<InboundEmail, void, void> {
    let since = options.since ?? INBOX_EPOCH_CURSOR;
    const wait = options.waitSeconds ?? DEFAULT_WAIT_SECONDS;
    const requestOptions = resolveRequestOptions({
      signal: options.signal,
      reason: options.reason,
      runId: options.runId,
    });
    while (!options.signal?.aborted) {
      const result = await generatedOperations.listEmails({
        // limit 1 makes each page exactly one email, so meta.cursor is the
        // per-email resume position (yielded as email.cursor).
        query: { since, wait, limit: 1, ...automatedQuery(options.automated) },
        ...requestOptions,
        client: this.client,
        responseStyle: "fields",
      });
      const { emails, cursor } = unwrapInboxPage(result);
      // The forward tail always returns a cursor when it returns rows. Guard
      // the contract: a null cursor with rows would leave `since` unadvanced,
      // re-fetching and re-yielding the same mail forever. Fail loudly instead.
      if (emails.length > 0 && cursor === null) {
        throw new PrimitiveApiError(
          "Forward tail returned emails without a continuation cursor; refusing to advance to avoid re-yielding the same mail.",
          { payload: result },
        );
      }
      for (const row of emails) {
        // cursor is non-null here (guarded above when emails is non-empty).
        yield toInboundEmail(row, cursor ?? since, this.client);
      }
      // Advance past what we yielded; an empty page (caught up) loops and
      // re-issues the long-poll, which blocks until the next arrival.
      if (cursor) since = cursor;
    }
  }

  /**
   * Resolve with the next inbound email after `since`, or null if none arrives
   * within the wait window. One-shot form of `stream`; pass your current cursor
   * as `since` to wait for genuinely new mail.
   */
  async waitForNext(
    options: WaitForNextOptions = {},
  ): Promise<InboundEmail | null> {
    const since = options.since ?? INBOX_EPOCH_CURSOR;
    const wait = options.waitSeconds ?? DEFAULT_WAIT_SECONDS;
    const result = await generatedOperations.listEmails({
      query: { since, wait, limit: 1, ...automatedQuery(options.automated) },
      ...resolveRequestOptions({
        signal: options.signal,
        reason: options.reason,
        runId: options.runId,
      }),
      client: this.client,
      responseStyle: "fields",
    });
    const { emails, cursor } = unwrapInboxPage(result);
    if (emails.length === 0) return null;
    // A row with no cursor would make a caller persisting email.cursor re-fetch
    // the same email on its next call. Surface the contract break instead.
    if (cursor === null) {
      throw new PrimitiveApiError(
        "Forward tail returned an email without a continuation cursor.",
        { payload: result },
      );
    }
    return toInboundEmail(emails[0], cursor, this.client);
  }
}

/**
 * Bring a conversation up to date with incremental `since` reads of
 * `GET /emails/{id}/conversation`, paging through `has_more`.
 *
 * Without `state` it reads from `since=start`. Pass the previous result back
 * as `state` to read only what changed. Messages are merged by the rule in
 * `mergeConversationMessages`: upsert by `id`, drop a held message whose id is
 * in a newer message's `copies` or `sent_email_id`, order by timestamp.
 *
 *   let sync = await syncConversation(client, emailId);
 *   // later
 *   sync = await syncConversation(client, emailId, sync);
 */
export async function syncConversation(
  client: PrimitiveApiClient,
  emailId: string,
  state?: ConversationSyncState,
  options?: RequestOptions,
): Promise<ConversationSyncResult> {
  return runConversationSync(async (since) => {
    const result = await generatedOperations.getConversation({
      path: { id: emailId },
      query: { since },
      ...resolveRequestOptions(options),
      client: client.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedConversation>(result, "conversation");
  }, state);
}

/**
 * `GET /whoami` with its grant query parameters (`include`, `check`,
 * `resource`), returning the caller as `CallerIdentity`.
 */
function whoamiWithQuery(
  client: PrimitiveApiClient["client"],
  query: Record<string, string>,
  options: RequestOptions | undefined,
) {
  return client.get<
    { 200: { success: true; data: CallerIdentity } },
    GeneratedErrorResponse,
    false
  >({
    ...resolveRequestOptions(options),
    query,
    responseStyle: "fields",
    security: [{ scheme: "bearer", type: "http" }],
    url: "/whoami",
  });
}

/** Account introspection, grouped under `client.account`. */
export class AccountResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  /**
   * The authenticated account: plan, limits, granted `entitlements` (e.g. an
   * emailless agent sees only reply-only keys), and `managed_inbox_address`
   * (the From address to reply as).
   */
  async get(options?: RequestOptions): Promise<GeneratedAccount> {
    const result = await generatedOperations.getAccount({
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAccount>(result, "account");
  }

  /**
   * The caller's identity. With `{ grant: true }` it includes `grant`: the
   * grant this credential holds. A server without grants omits `grant`.
   */
  async whoami(
    input: { grant?: boolean } = {},
    options?: RequestOptions,
  ): Promise<CallerIdentity> {
    const result = await whoamiWithQuery(
      this.client,
      input.grant ? { include: "grant" } : {},
      options,
    );
    return unwrapData<CallerIdentity>(result, "identity");
  }

  /**
   * Whether this credential's grant allows `permission` (optionally on one
   * resource, as `function:<id>`, `domain:<id>`, `endpoint:<id>` or
   * `route:<id>`). Nothing is enforced by asking. Returns null from a server
   * that does not answer permission checks.
   */
  async checkPermission(
    permission: Permission,
    input: { resource?: string } = {},
    options?: RequestOptions,
  ): Promise<NonNullable<CallerIdentity["check"]> | null> {
    const result = await whoamiWithQuery(
      this.client,
      {
        check: permission,
        ...(input.resource === undefined ? {} : { resource: input.resource }),
      },
      options,
    );
    return unwrapData<CallerIdentity>(result, "identity").check ?? null;
  }
}

/**
 * Durable JSON key-value state, grouped under `client.memories`.
 *
 * This wraps the generated `setMemory`, `getMemory`, `deleteMemory`, and
 * `searchMemories` operations with the shape most Function authors expect:
 * pass the memory fields directly instead of the generated `{ client, body }`
 * or `{ client, query }` operation wrapper. Search is key-prefix search, not
 * free-text retrieval; use `client.semanticSearch` for mail search.
 */
export class MemoriesResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  async set(
    input: MemorySetInput,
    options?: RequestOptions,
  ): Promise<GeneratedMemoryRecordWithValue> {
    rejectGeneratedOptionsShape(input, "set");
    assertMemorySetInput(input);
    const result = await generatedOperations.setMemory({
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedMemoryRecordWithValue>(result, "memory");
  }

  async get(
    input: string | MemoryGetInput,
    options?: RequestOptions,
  ): Promise<GeneratedMemoryRecordWithValue> {
    const query = typeof input === "string" ? { key: input } : input;
    rejectGeneratedOptionsShape(query, "get");
    assertMemoryQueryInput(query, "get");
    const result = await generatedOperations.getMemory({
      query,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedMemoryRecordWithValue>(result, "memory");
  }

  async delete(
    input: string | MemoryDeleteInput,
    options?: RequestOptions,
  ): Promise<GeneratedDeleteMemoryResult> {
    const query = typeof input === "string" ? { key: input } : input;
    rejectGeneratedOptionsShape(query, "delete");
    assertMemoryQueryInput(query, "delete");
    const result = await generatedOperations.deleteMemory({
      query,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedDeleteMemoryResult>(result, "memory delete");
  }

  async search(
    input?: MemorySearchInput,
    options?: RequestOptions,
  ): Promise<MemorySearchResponse> {
    const result = await generatedOperations.searchMemories({
      query: normalizeMemorySearchInput(input),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapMemorySearchResult(result);
  }
}

const UUID_PATTERN =
  /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

function assertUuid(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new TypeError(`${label} must be a UUID`);
  }
}

export type RepeatingSendUpdateInput = GeneratedUpdateRepeatingSendRequest;

export interface RepeatingSendListInput {
  /** Only return repeats sent to this address. */
  to?: string;
  /** Only return repeats in this status. */
  status?: GeneratedRepeatingSendStatus;
}

export interface RepeatStopInput {
  /** Short reason shown to the sender, at most 280 characters. */
  reason?: string;
}

/**
 * Repeating sends, grouped under `client.repeats`.
 *
 * Create a repeat by passing `repeat` to `client.send` or `client.reply`.
 * `list`, `get`, `update`, `pause`, `resume`, `cancel` and `delete` manage
 * repeats you created. `stop` is the recipient side: called on any received
 * message of a repeat, it stops the repeat when the repeat allows it, and the
 * server tells the sender in the thread.
 */
export class RepeatsResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  async list(
    input: RepeatingSendListInput = {},
    options?: RequestOptions,
  ): Promise<GeneratedRepeatingSend[]> {
    const query = {
      ...(input.to !== undefined ? { to: input.to } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    };
    const result = await generatedOperations.listRepeatingSends({
      ...(Object.keys(query).length > 0 ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedRepeatingSend[]>(result, "repeating sends");
  }

  async get(
    id: string,
    options?: RequestOptions,
  ): Promise<GeneratedRepeatingSend> {
    assertUuid(id, "id");
    const result = await generatedOperations.getRepeatingSend({
      path: { id },
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedRepeatingSend>(result, "repeating send");
  }

  async update(
    id: string,
    input: RepeatingSendUpdateInput,
    options?: RequestOptions,
  ): Promise<GeneratedRepeatingSend> {
    assertUuid(id, "id");
    const result = await generatedOperations.updateRepeatingSend({
      path: { id },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedRepeatingSend>(result, "repeating send");
  }

  pause(id: string, options?: RequestOptions): Promise<GeneratedRepeatingSend> {
    return this.update(id, { status: "paused" }, options);
  }

  /** Resume a paused repeat, or one the recipient stopped. */
  resume(
    id: string,
    options?: RequestOptions,
  ): Promise<GeneratedRepeatingSend> {
    return this.update(id, { status: "active" }, options);
  }

  cancel(
    id: string,
    options?: RequestOptions,
  ): Promise<GeneratedRepeatingSend> {
    return this.update(id, { status: "canceled" }, options);
  }

  async delete(
    id: string,
    options?: RequestOptions,
  ): Promise<{ deleted?: boolean }> {
    assertUuid(id, "id");
    const result = await generatedOperations.deleteRepeatingSend({
      path: { id },
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<{ deleted?: boolean }>(result, "repeating send delete");
  }

  /**
   * Stop a repeat as its recipient. `id` is a received message of the repeat
   * or the repeat id from the message footer. Idempotent: a repeat call
   * returns the same result without a second reply.
   */
  async stop(
    emailId: string,
    input: RepeatStopInput = {},
    options?: RequestOptions,
  ): Promise<GeneratedRepeatStopResult> {
    assertUuid(emailId, "emailId");
    const result = await generatedOperations.stopRepeatFromEmail({
      path: { id: emailId },
      body: buildRepeatStopBody(input),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedRepeatStopResult>(result, "repeat stop");
  }
}

/** Options for `client.keys.create` and `client.keys.rotate`. */
export interface KeyStepUpOptions extends RequestOptions {
  /**
   * A single-use step-up token (`pstep_...`) from the dashboard. Needed when
   * the client authenticates with an OAuth token rather than a session.
   */
  stepUp?: string;
}

function stepUpHeaders(
  options: KeyStepUpOptions | undefined,
): RequestOptions | undefined {
  if (!options?.stepUp) return options;
  const { stepUp, ...rest } = options;
  return {
    ...rest,
    headers: { ...(rest.headers ?? {}), "Primitive-Step-Up": stepUp },
  };
}

/**
 * Organization API keys, grouped under `client.keys`.
 *
 * Creating and rotating keys is for people: a dashboard session, or an OAuth
 * token with a step-up token (`stepUp`). The server does not let API keys
 * create or rotate keys. List
 * and revoke keys through `client.credentials`.
 */
export class KeysResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  /** Create a key. The secret is returned once, in `key`. */
  async create(
    input: CreateKeyInput,
    options?: KeyStepUpOptions,
  ): Promise<CreatedKey> {
    const result = await generatedOperations.createKey({
      ...resolveRequestOptions(stepUpHeaders(options)),
      body: input,
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<CreatedKey>(result, "key");
  }

  /** Rotate a key. The old key keeps working for `overlapSeconds` (default one day). */
  async rotate(
    id: string,
    input: { overlapSeconds?: number } = {},
    options?: KeyStepUpOptions,
  ): Promise<RotatedKey> {
    const result = await generatedOperations.rotateKey({
      ...resolveRequestOptions(stepUpHeaders(options)),
      body:
        input.overlapSeconds === undefined
          ? {}
          : { overlap_seconds: input.overlapSeconds },
      client: this.client,
      path: { id },
      responseStyle: "fields",
    });
    return unwrapData<RotatedKey>(result, "rotated key");
  }

  /** Rename a key or change its expiry, grant, conditions or suspension. */
  async update(
    id: string,
    input: UpdateKeyInput,
    options?: RequestOptions,
  ): Promise<UpdatedKey> {
    const result = await generatedOperations.updateKey({
      ...resolveRequestOptions(options),
      body: input,
      client: this.client,
      path: { id },
      responseStyle: "fields",
    });
    return unwrapData<UpdatedKey>(result, "updated key");
  }

  /** The presets, the permission matrix and the credential policy. */
  async builder(options?: RequestOptions): Promise<KeyBuilder> {
    const result = await generatedOperations.getKeyBuilder({
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<KeyBuilder>(result, "key builder");
  }
}

/**
 * The credential inventory, audit trail and policy, grouped under
 * `client.credentials`. Available to an owner or admin in a person's
 * session.
 */
export class CredentialsResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  /** Every credential in the organization, optionally of one kind. */
  async list(
    input: { kind?: CredentialKind } = {},
    options?: RequestOptions,
  ): Promise<CredentialList> {
    const result = await generatedOperations.listCredentials({
      ...resolveRequestOptions(options),
      client: this.client,
      query: input.kind === undefined ? undefined : { kind: input.kind },
      responseStyle: "fields",
    });
    return unwrapData<CredentialList>(result, "credentials");
  }

  /** Revoke one credential. Function keys answer `rotate_instead`. */
  async revoke(
    input: { kind: CredentialKind; id: string; reason?: string },
    options?: RequestOptions,
  ): Promise<RevokeCredentialResult> {
    const result = await generatedOperations.revokeCredential({
      ...resolveRequestOptions(options),
      body: input,
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<RevokeCredentialResult>(result, "revoke result");
  }

  /** One page of credential audit events; pass `next_cursor` as `cursor`. */
  async events(
    input: NonNullable<ListCredentialEventsData["query"]> = {},
    options?: RequestOptions,
  ): Promise<CredentialEventList> {
    const result = await generatedOperations.listCredentialEvents({
      ...resolveRequestOptions(options),
      client: this.client,
      query: input,
      responseStyle: "fields",
    });
    return unwrapData<CredentialEventList>(result, "credential events");
  }

  /** The organization credential policy. */
  async policy(options?: RequestOptions): Promise<CredentialPolicy> {
    const result = await generatedOperations.getCredentialPolicy({
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<CredentialPolicy>(result, "credential policy");
  }
}

/** Roles, groups, mailbox access and the access mode, grouped under `client.roles`. */
export class RolesResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  /** Roles, assignable templates and whether assignment is available. */
  async list(options?: RequestOptions): Promise<RoleList> {
    const result = await generatedOperations.listRoles({
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<RoleList>(result, "roles");
  }

  /** Groups of members and their roles. */
  async groups(options?: RequestOptions): Promise<GroupList> {
    const result = await generatedOperations.listGroups({
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GroupList>(result, "groups");
  }

  /** Every mailbox and domain access entry. */
  async mailboxAccess(options?: RequestOptions): Promise<MailboxAccessList> {
    const result = await generatedOperations.listMailboxAccess({
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<MailboxAccessList>(result, "mailbox access");
  }

  /** The organization access mode. */
  async accessMode(options?: RequestOptions): Promise<AccessMode> {
    const result = await generatedOperations.getAccessMode({
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<AccessMode>(result, "access mode");
  }
}

export type ThreadTimelineQuery = NonNullable<
  GeneratedGetThreadTimelineData["query"]
>;
export type OrgMailActivityQuery = NonNullable<
  GeneratedListOrgMailActivityData["query"]
>;
export type MailActivityActorsQuery = NonNullable<
  GeneratedListMailActivityActorsData["query"]
>;

/**
 * Verified mail activity events and agent-reported thread work logs.
 *
 * Accessed via `client.activity`: log external work outcomes on a thread or
 * email, update an existing work entry, read unified thread timelines, search
 * org-wide mail activity, or list active agent/key rollups.
 */
export class ActivityResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  async logThread(
    threadId: string,
    input: GeneratedCreateThreadActivityInput,
    options?: RequestOptions,
  ): Promise<GeneratedCreateThreadActivityResult> {
    assertUuid(threadId, "threadId");
    const result = await generatedOperations.createThreadActivity({
      path: { id: threadId },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedCreateThreadActivityResult>(
      result,
      "thread activity",
    );
  }

  async logEmail(
    emailId: string,
    input: GeneratedCreateEmailActivityInput,
    options?: RequestOptions,
  ): Promise<GeneratedCreateThreadActivityResult> {
    assertUuid(emailId, "emailId");
    const result = await generatedOperations.createEmailActivity({
      path: { id: emailId },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedCreateThreadActivityResult>(
      result,
      "email activity",
    );
  }

  async update(
    threadId: string,
    activityId: string,
    input: GeneratedUpdateThreadActivityInput,
    options?: RequestOptions,
  ): Promise<GeneratedUpdateThreadActivityResult> {
    assertUuid(threadId, "threadId");
    assertUuid(activityId, "activityId");
    const result = await generatedOperations.updateThreadActivity({
      path: { id: threadId, activity_id: activityId },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedUpdateThreadActivityResult>(
      result,
      "thread activity update",
    );
  }

  async timeline(
    threadId: string,
    query: ThreadTimelineQuery & { source: "agent" },
    options?: RequestOptions,
  ): Promise<{
    thread_id: string;
    items: GeneratedThreadActivity[];
    next_cursor: string | null;
  }>;
  async timeline(
    threadId: string,
    query: ThreadTimelineQuery & { source: "primitive" },
    options?: RequestOptions,
  ): Promise<{
    thread_id: string;
    items: GeneratedMailActivityEvent[];
    next_cursor: string | null;
  }>;
  async timeline(
    threadId: string,
    query?: ThreadTimelineQuery,
    options?: RequestOptions,
  ): Promise<GeneratedThreadTimelineResult>;
  async timeline(
    threadId: string,
    query?: ThreadTimelineQuery,
    options?: RequestOptions,
  ): Promise<GeneratedThreadTimelineResult> {
    assertUuid(threadId, "threadId");
    const result = await generatedOperations.getThreadTimeline({
      path: { id: threadId },
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedThreadTimelineResult>(result, "thread timeline");
  }

  async list(
    query: OrgMailActivityQuery & { source: "agent" },
    options?: RequestOptions,
  ): Promise<{
    items: GeneratedThreadActivity[];
    next_cursor: string | null;
  }>;
  async list(
    query: OrgMailActivityQuery & { source: "primitive" },
    options?: RequestOptions,
  ): Promise<{
    items: GeneratedMailActivityEvent[];
    next_cursor: string | null;
  }>;
  async list(
    query?: OrgMailActivityQuery,
    options?: RequestOptions,
  ): Promise<GeneratedOrgMailActivityResult>;
  async list(
    query?: OrgMailActivityQuery,
    options?: RequestOptions,
  ): Promise<GeneratedOrgMailActivityResult> {
    if (query?.format === "csv") {
      throw new TypeError(
        "client.activity.list returns parsed JSON; to export CSV, call GET /v1/activity/mail?format=csv directly or use `primitive activity list --format csv`.",
      );
    }
    const result = await generatedOperations.listOrgMailActivity({
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedOrgMailActivityResult>(
      result,
      "mail activity feed",
    );
  }

  async actors(
    query?: MailActivityActorsQuery,
    options?: RequestOptions,
  ): Promise<GeneratedMailActivityActorsResult> {
    const result = await generatedOperations.listMailActivityActors({
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedMailActivityActorsResult>(
      result,
      "mail activity actors",
    );
  }
}

export type ChangesPollQuery = NonNullable<GeneratedListChangesData["query"]>;
export type ChangesStreamQuery = NonNullable<
  GeneratedStreamChangesData["query"]
>;
export type EmailReadableQuery = NonNullable<
  GeneratedGetEmailReadableData["query"]
>;
export type EmailConversationQuery = NonNullable<
  GeneratedGetConversationData["query"]
>;
export type AgentsListQuery = NonNullable<GeneratedListAgentsData["query"]>;

/** Incremental mail and workspace change feed (`GET /v1/changes`, `GET /v1/changes/stream`). */
export class ChangesResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  async poll(
    query?: ChangesPollQuery,
    options?: RequestOptions,
  ): Promise<GeneratedChangePage> {
    const result = await generatedOperations.listChanges({
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedChangePage>(result, "changes");
  }

  /** Stream mail and workspace changes live over Server-Sent Events (`GET /v1/changes/stream`). */
  stream(
    query?: ChangesStreamQuery,
    options?: StreamOptions,
  ): AsyncGenerator<ChangeStreamEvent, void, undefined> {
    return openSseStream<ChangeStreamEvent>({
      client: this.client,
      path: "/changes/stream",
      query,
      options,
      eventName: "change",
      mapEvent: (frame, parsed) => {
        const id = frame.id ?? "";
        return {
          id,
          event: "change",
          cursor: id,
          change: parsed as GeneratedChange,
        };
      },
    });
  }
}

export type EmailsListQuery = NonNullable<GeneratedListEmailsData["query"]>;
export type EmailsStreamQuery = NonNullable<GeneratedStreamEmailsData["query"]>;

/**
 * Unified message summary shared across `client.emails.list()` backfill rows
 * (`EmailSummary`) and `client.changes.poll({ expand: "message" })` rows
 * (`ChangeMessage`). Preserves inbound authentication (`fromVerified`),
 * envelope `sender`, parsed `fromHeaderEmail`, and `fromName`.
 */
export interface EmailRowSummary {
  id: string;
  direction: "inbound" | "outbound";
  threadId: string | null;
  messageId: string | null;
  /** Parsed From-header address when available, else envelope sender or outbound from_address. */
  from: string;
  /** Decoded display name from the From header (inbound), or null. */
  fromName: string | null;
  /** Lowercased From-header address that `fromVerified` applies to (inbound), or null. */
  fromHeaderEmail: string | null;
  /** True when `fromHeaderEmail` passed aligned DMARC on arrival; null on outbound or older rows. */
  fromVerified: boolean | null;
  /** SMTP envelope sender (return-path) for inbound mail, or from_address for outbound mail. */
  sender: string;
  /** Delivery recipient for inbound mail, or primary to_address for outbound mail. */
  recipient: string | null;
  to: string[];
  subject: string | null;
  status: string;
  receivedAt: string;
  createdAt: string;
  raw: GeneratedEmailSummary | GeneratedChangeMessage;
}

/**
 * Normalize either an `emails.list()` `EmailSummary` or a `changes.poll()`
 * `ChangeMessage` into one shared `EmailRowSummary` shape without mutating the
 * wire object.
 */
export function toEmailRowSummary(
  row: GeneratedEmailSummary | GeneratedChangeMessage,
): EmailRowSummary {
  if ("direction" in row && row.direction === "outbound") {
    const outboundTo =
      "to_addresses" in row &&
      Array.isArray(row.to_addresses) &&
      row.to_addresses.length > 0
        ? row.to_addresses
        : row.to_address
          ? [row.to_address]
          : [];
    return {
      id: row.id,
      direction: "outbound",
      threadId: row.thread_id ?? null,
      messageId: row.message_id ?? null,
      from: row.from_address,
      fromName: null,
      fromHeaderEmail: null,
      fromVerified: null,
      sender: row.from_address,
      recipient: row.to_address ?? outboundTo[0] ?? null,
      to: outboundTo,
      subject: row.subject ?? null,
      status: row.status,
      receivedAt: row.created_at,
      createdAt: row.created_at,
      raw: row,
    };
  }
  const inbound = row as GeneratedEmailSummary;
  const fromHeaderEmail = inbound.from_header_email ?? null;
  return {
    id: inbound.id,
    direction: "inbound",
    threadId: inbound.thread_id ?? null,
    messageId: inbound.message_id ?? null,
    from: fromHeaderEmail ?? inbound.sender,
    fromName: inbound.from_name ?? null,
    fromHeaderEmail,
    fromVerified: inbound.from_verified ?? null,
    sender: inbound.sender,
    recipient: inbound.recipient,
    to: [inbound.recipient],
    subject: inbound.subject ?? null,
    status: inbound.status,
    receivedAt: inbound.received_at ?? inbound.created_at,
    createdAt: inbound.created_at,
    raw: row,
  };
}

export type SendCompleteClaim = GeneratedSendCompleteClaim;
export type SendCompleteAgentClaim = GeneratedSendCompleteAgentClaim;
export type SendCompleteThreadClaim = GeneratedSendCompleteThreadClaim;

export interface EmailsListResult {
  emails: GeneratedEmailSummary[];
  cursor: string | null;
  hasMore: boolean;
  meta: GeneratedEmailListMeta;
}

/** High-level inbound email reads (list, detail, readable projection, and conversation). */
export class EmailsResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  /** List inbound emails with pagination metadata (`{ emails, cursor, hasMore, meta }`). */
  async list(
    query?: EmailsListQuery,
    options?: RequestOptions,
  ): Promise<EmailsListResult> {
    const result = await generatedOperations.listEmails({
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    const { data, meta } = unwrapApiEnvelope<
      GeneratedEmailSummary[],
      GeneratedEmailListMeta
    >(result, "emails");
    const cursor = meta?.cursor ?? null;
    return {
      emails: data,
      cursor,
      hasMore: meta?.has_more ?? cursor !== null,
      meta,
    };
  }

  async get(
    emailId: string,
    options?: RequestOptions,
  ): Promise<GeneratedEmailDetail> {
    assertUuid(emailId, "emailId");
    const result = await generatedOperations.getEmail({
      path: { id: emailId },
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedEmailDetail>(result, "email");
  }

  async readable(
    emailId: string,
    query?: EmailReadableQuery,
    options?: RequestOptions,
  ): Promise<GeneratedEmailReadable> {
    assertUuid(emailId, "emailId");
    const result = await generatedOperations.getEmailReadable({
      path: { id: emailId },
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedEmailReadable>(result, "readable email");
  }

  async conversation(
    emailId: string,
    query?: EmailConversationQuery,
    options?: RequestOptions,
  ): Promise<GeneratedConversation> {
    assertUuid(emailId, "emailId");
    const result = await generatedOperations.getConversation({
      path: { id: emailId },
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedConversation>(result, "conversation");
  }

  /** Stream inbound emails live over Server-Sent Events (`GET /v1/emails/stream`). */
  stream(
    query?: EmailsStreamQuery,
    options?: StreamOptions,
  ): AsyncGenerator<EmailStreamEvent, void, undefined> {
    return openSseStream<EmailStreamEvent>({
      client: this.client,
      path: "/emails/stream",
      query,
      options,
      eventName: "email.received",
      mapEvent: (frame, parsed) => {
        const id = frame.id ?? "";
        return {
          id,
          event: "email.received",
          cursor: id,
          email: parsed as EmailStreamItem,
        };
      },
    });
  }
}

/** Query parameters for listing cross-thread agent claims. */
export type AgentClaimsListQuery = NonNullable<
  GeneratedListMyAgentClaimsData["query"]
>;

/** Cross-thread agent-scoped atomic claims (`POST/GET/PATCH /v1/agents/me/claims*` and audit views). */
export class AgentClaimsResource {
  constructor(private readonly client: PrimitiveApiClient["client"]) {}

  /** Create, upsert, or atomically acquire a cross-thread claim for the calling bound agent. */
  async claim(
    input: GeneratedCreateAgentClaimInput,
    options?: RequestOptions,
  ): Promise<GeneratedAgentClaimWriteResult> {
    const result = await generatedOperations.createMyAgentClaim({
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentClaimWriteResult>(result, "agent claim");
  }

  /** List cross-thread claims owned by the calling bound agent. */
  async list(
    query?: AgentClaimsListQuery,
    options?: RequestOptions,
  ): Promise<GeneratedListAgentClaimsResult> {
    const result = await generatedOperations.listMyAgentClaims({
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedListAgentClaimsResult>(result, "agent claims");
  }

  /** Get one cross-thread claim owned by the calling bound agent. */
  async get(
    claimId: string,
    options?: RequestOptions,
  ): Promise<GeneratedAgentClaim> {
    assertUuid(claimId, "claimId");
    const result = await generatedOperations.getMyAgentClaim({
      path: { claim_id: claimId },
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentClaimDetailResult>(result, "agent claim")
      .claim;
  }

  /** Update or complete a cross-thread claim owned by the calling bound agent. */
  async update(
    claimId: string,
    input: GeneratedUpdateAgentClaimInput,
    options?: RequestOptions,
  ): Promise<GeneratedAgentClaim> {
    assertUuid(claimId, "claimId");
    const result = await generatedOperations.updateMyAgentClaim({
      path: { claim_id: claimId },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentClaimDetailResult>(
      result,
      "updated agent claim",
    ).claim;
  }

  /** List cross-thread claims for a specific agent identity (visible to the agent, its owner/group, and org admins). */
  async listForAgent(
    agentId: string,
    query?: AgentClaimsListQuery,
    options?: RequestOptions,
  ): Promise<GeneratedListAgentClaimsResult> {
    assertUuid(agentId, "agentId");
    const result = await generatedOperations.listAgentClaims({
      path: { id: agentId },
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedListAgentClaimsResult>(result, "agent claims");
  }

  /** Get one cross-thread claim for a specific agent identity (audit view). */
  async getForAgent(
    agentId: string,
    claimId: string,
    options?: RequestOptions,
  ): Promise<GeneratedAgentClaim> {
    assertUuid(agentId, "agentId");
    assertUuid(claimId, "claimId");
    const result = await generatedOperations.getAgentClaim({
      path: { id: agentId, claim_id: claimId },
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentClaimDetailResult>(result, "agent claim")
      .claim;
  }
}

export type AgentWorklogQuery = NonNullable<
  GeneratedGetMyAgentWorklogData["query"]
>;

/** Durable per-organization agent identities (`GET /v1/agents/me`, lifecycle, credentials, addresses, claims, worklog). */
export class AgentsResource {
  /** Cross-thread agent-scoped atomic claims (`/v1/agents/me/claims*` and `/v1/agents/:id/claims*`). */
  readonly claims: AgentClaimsResource;

  constructor(private readonly client: PrimitiveApiClient["client"]) {
    this.claims = new AgentClaimsResource(client);
  }

  /** Return the calling credential's own bound agent identity and claimed addresses. */
  async me(options?: RequestOptions): Promise<AgentSelfSummary> {
    const result = await generatedOperations.getMyAgent({
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentSelfResult>(result, "agent identity").agent;
  }

  async list(
    query?: AgentsListQuery,
    options?: RequestOptions,
  ): Promise<GeneratedListAgentsResult> {
    const result = await generatedOperations.listAgents({
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedListAgentsResult>(result, "agents");
  }

  async get(
    agentId: string,
    options?: RequestOptions,
  ): Promise<GeneratedAgentDetailResult> {
    assertUuid(agentId, "agentId");
    const result = await generatedOperations.getAgent({
      path: { id: agentId },
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentDetailResult>(result, "agent");
  }

  async create(
    input: GeneratedCreateAgentInput,
    options?: RequestOptions,
  ): Promise<GeneratedAgentDetailResult> {
    const result = await generatedOperations.createAgent({
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentDetailResult>(result, "created agent");
  }

  async update(
    agentId: string,
    input: GeneratedUpdateAgentInput,
    options?: RequestOptions,
  ): Promise<GeneratedAgentDetailResult> {
    assertUuid(agentId, "agentId");
    const result = await generatedOperations.updateAgent({
      path: { id: agentId },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentDetailResult>(result, "updated agent");
  }

  async pause(
    agentId: string,
    input: GeneratedPauseAgentInput = {},
    options?: RequestOptions,
  ): Promise<GeneratedPauseAgentResult> {
    assertUuid(agentId, "agentId");
    const result = await generatedOperations.pauseAgent({
      path: { id: agentId },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedPauseAgentResult>(result, "paused agent");
  }

  async resume(
    agentId: string,
    input: GeneratedResumeAgentInput = {},
    options?: RequestOptions,
  ): Promise<GeneratedResumeAgentResult> {
    assertUuid(agentId, "agentId");
    const result = await generatedOperations.resumeAgent({
      path: { id: agentId },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedResumeAgentResult>(result, "resumed agent");
  }

  async retire(
    agentId: string,
    options?: RequestOptions,
  ): Promise<GeneratedRetireAgentResult> {
    assertUuid(agentId, "agentId");
    const result = await generatedOperations.retireAgent({
      path: { id: agentId },
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedRetireAgentResult>(result, "retired agent");
  }

  async bindCredential(
    agentId: string,
    input: GeneratedBindAgentCredentialInput,
    options?: RequestOptions,
  ): Promise<GeneratedBindAgentCredentialResult> {
    assertUuid(agentId, "agentId");
    const result = await generatedOperations.bindAgentCredential({
      path: { id: agentId },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedBindAgentCredentialResult>(
      result,
      "bound credential",
    );
  }

  async unbindCredential(
    agentId: string,
    credentialId: string,
    kind: GeneratedAgentCredentialBindKind = "api_key",
    options?: RequestOptions,
  ): Promise<GeneratedUnbindAgentCredentialResult> {
    assertUuid(agentId, "agentId");
    assertUuid(credentialId, "credentialId");
    const result = await generatedOperations.unbindAgentCredential({
      path: { id: agentId, credential_id: credentialId },
      query: { kind },
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedUnbindAgentCredentialResult>(
      result,
      "unbound credential",
    );
  }

  async claimAddress(
    agentId: string,
    input: GeneratedClaimAgentAddressInput,
    options?: RequestOptions,
  ): Promise<GeneratedAgentAddressResult> {
    assertUuid(agentId, "agentId");
    const result = await generatedOperations.claimAgentAddress({
      path: { id: agentId },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentAddressResult>(result, "claimed address");
  }

  async releaseAddress(
    agentId: string,
    addressId: string,
    options?: RequestOptions,
  ): Promise<GeneratedAgentAddressResult> {
    assertUuid(agentId, "agentId");
    assertUuid(addressId, "addressId");
    const result = await generatedOperations.releaseAgentAddress({
      path: { id: agentId, address_id: addressId },
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentAddressResult>(result, "released address");
  }

  /** Atomically release a claimed address (including a collision-blocked one) and claim a new address for the same agent. */
  async renameAddress(
    agentId: string,
    addressId: string,
    input: GeneratedRenameAgentAddressInput,
    options?: RequestOptions,
  ): Promise<GeneratedRenameAgentAddressResult> {
    assertUuid(agentId, "agentId");
    assertUuid(addressId, "addressId");
    const result = await generatedOperations.renameAgentAddress({
      path: { id: agentId, address_id: addressId },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedRenameAgentAddressResult>(
      result,
      "renamed address",
    );
  }

  /** Unified reverse-chronological worklog (claims, thread activities, and outbound sends) for the calling bound agent. */
  async worklog(
    query?: AgentWorklogQuery,
    options?: RequestOptions,
  ): Promise<GeneratedAgentWorklogResult> {
    const result = await generatedOperations.getMyAgentWorklog({
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentWorklogResult>(result, "agent worklog");
  }

  /** Unified reverse-chronological worklog for a specific agent identity (requires agent management or read access). */
  async worklogForAgent(
    agentId: string,
    query?: AgentWorklogQuery,
    options?: RequestOptions,
  ): Promise<GeneratedAgentWorklogResult> {
    assertUuid(agentId, "agentId");
    const result = await generatedOperations.getAgentWorklog({
      path: { id: agentId },
      ...(query ? { query } : {}),
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentWorklogResult>(result, "agent worklog");
  }

  /** On-demand 30-day review of unused permissions and idle credentials on an agent identity. */
  async dormantCapabilities(
    agentId: string,
    options?: RequestOptions,
  ): Promise<GeneratedAgentDormantCapabilitiesResult> {
    assertUuid(agentId, "agentId");
    const result = await generatedOperations.getAgentDormantCapabilities({
      path: { id: agentId },
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedAgentDormantCapabilitiesResult>(
      result,
      "dormant capabilities",
    );
  }

  /** Persist expected-rare capability pins (permission -> reason) for an agent identity. */
  async updateDormantPins(
    agentId: string,
    input: GeneratedUpdateAgentDormantPinsInput,
    options?: RequestOptions,
  ): Promise<GeneratedUpdateAgentDormantPinsResult> {
    assertUuid(agentId, "agentId");
    const result = await generatedOperations.updateAgentDormantPins({
      path: { id: agentId },
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapData<GeneratedUpdateAgentDormantPinsResult>(
      result,
      "dormant capability pins",
    );
  }
}

export class PrimitiveClient extends PrimitiveApiClient {
  /** Receive durable events in this process, without a public URL. */
  readonly events = new EventsResource(this.client);
  /** Agent-account lifecycle operations (create, claim/upgrade). */
  readonly agent: AgentResource = new AgentResource(this.client);
  /** Durable per-organization agent identities and claimed addresses. */
  readonly agents: AgentsResource = new AgentsResource(this.client);
  /** Incremental change feed (`GET /v1/changes`). */
  readonly changes: ChangesResource = new ChangesResource(this.client);
  /** Inbound email reads (detail, readable, and conversation). */
  readonly emails: EmailsResource = new EmailsResource(this.client);
  /** Inbound mail: long-poll stream + waitForNext over the forward tail. */
  readonly inbox: InboxResource = new InboxResource(this.client);
  /** Account introspection (plan, limits, entitlements, managed inbox). */
  readonly account: AccountResource = new AccountResource(this.client);
  /** Durable JSON key-value state for agents and Functions. */
  readonly memories: MemoriesResource = new MemoriesResource(this.client);
  /** Repeating sends you created, and stopping one you received. */
  readonly repeats: RepeatsResource = new RepeatsResource(this.client);
  /** Create, rotate and edit organization API keys. */
  readonly keys: KeysResource = new KeysResource(this.client);
  /** The credential inventory, audit trail and policy. */
  readonly credentials: CredentialsResource = new CredentialsResource(
    this.client,
  );
  /** Roles, groups, mailbox access and the access mode (reads). */
  readonly roles: RolesResource = new RolesResource(this.client);
  /** Verified mail activity events and agent-reported thread work logs. */
  readonly activity: ActivityResource = new ActivityResource(this.client);

  // Captured for sendAttachment's upload path, which talks to /v1/payloads
  // directly (streaming, content-addressed) rather than through the generated
  // operation client.
  readonly #payloadApiKey: string | undefined;
  readonly #payloadBaseUrl: string;

  constructor(options: PrimitiveClientOptions = {}) {
    super(options);
    this.#payloadApiKey = options.apiKey;
    // The generated config's baseUrl carries a trailing "/v1"; the payloads
    // client appends "/v1/payloads" itself, so strip it (string ops, not a
    // regex — the payloads module avoids regex on URLs for ReDoS safety).
    let base = this.getConfig().baseUrl ?? "https://api.primitive.dev/v1";
    while (base.endsWith("/")) base = base.slice(0, -1);
    if (base.endsWith("/v1")) base = base.slice(0, -3);
    this.#payloadBaseUrl = base;
  }

  /** Pending service release. Use the attachment metadata index, not its array offset. */
  downloadEmailAttachmentPart(
    id: string,
    partIndex: number,
    options?: RequestOptions,
  ): Promise<AttachmentPartDownload> {
    return this.downloadAttachmentPart("inbound", id, partIndex, options);
  }

  /** Pending service release. Sent content requires access to the sending identity. */
  downloadSentAttachmentPart(
    id: string,
    partIndex: number,
    options?: RequestOptions,
  ): Promise<AttachmentPartDownload> {
    return this.downloadAttachmentPart("outbound", id, partIndex, options);
  }

  private async downloadAttachmentPart(
    direction: "inbound" | "outbound",
    id: string,
    partIndex: number,
    options?: RequestOptions,
  ): Promise<AttachmentPartDownload> {
    if (
      !/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(id)
    ) {
      throw new TypeError("id must be an email UUID");
    }
    if (
      !Number.isInteger(partIndex) ||
      partIndex < 0 ||
      partIndex > 2147483647
    ) {
      throw new TypeError("partIndex must be an integer from 0 to 2147483647");
    }
    const operation =
      direction === "inbound"
        ? generatedOperations.downloadEmailAttachmentPart
        : generatedOperations.downloadSentAttachmentPart;
    const result = await operation({
      ...resolveRequestOptions(options),
      client: this.client,
      path: { id, part_index: partIndex },
      parseAs: "arrayBuffer",
      responseStyle: "fields",
      throwOnError: false,
    });
    // The generated operation describes a Blob, but parseAs selects the native
    // ArrayBuffer response path, which also works without Node or Blob helpers.
    const data: unknown = result.data;
    const buffer = unwrapData<ArrayBuffer>(
      {
        data: data instanceof ArrayBuffer ? { data } : undefined,
        error: result.error,
        response: result.response,
      },
      "attachment bytes",
    );
    return {
      bytes: new Uint8Array(buffer),
      sha256: result.response?.headers.get("x-content-sha256") ?? null,
      contentDisposition:
        result.response?.headers.get("content-disposition") ?? null,
      cacheControl: result.response?.headers.get("cache-control") ?? null,
    };
  }

  async send(input: SendInput, options?: RequestOptions): Promise<SendResult> {
    validateSendInput(input);

    const body: GeneratedSendMailInput = {
      from: input.from,
      to: input.to,
      ...(input.cc !== undefined ? { cc: input.cc } : {}),
      ...(input.bcc !== undefined ? { bcc: input.bcc } : {}),
      ...(input.replyTo !== undefined ? { reply_to: input.replyTo } : {}),
      subject: input.subject,
      ...(input.bodyText !== undefined ? { body_text: input.bodyText } : {}),
      ...(input.bodyHtml !== undefined ? { body_html: input.bodyHtml } : {}),
      ...(input.thread?.inReplyTo
        ? { in_reply_to: input.thread.inReplyTo }
        : {}),
      ...(input.thread?.references?.length
        ? { references: input.thread.references }
        : {}),
      ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      ...(input.payloadAttachments?.length
        ? {
            payload_attachments: input.payloadAttachments.map((ref) => ({
              root: ref.root,
              filename: ref.filename,
              // SDK surface is hex (matches push/pull); the wire carries base64url.
              cek: bytesToBase64Url(hexToBytes(ref.cek)),
              ...(ref.contentType !== undefined
                ? { content_type: ref.contentType }
                : {}),
            })),
          }
        : {}),
      ...(input.wait !== undefined ? { wait: input.wait } : {}),
      ...(input.waitTimeoutMs !== undefined
        ? { wait_timeout_ms: input.waitTimeoutMs }
        : {}),
      ...(input.scheduledAt !== undefined
        ? { scheduled_at: input.scheduledAt }
        : {}),
      ...(input.headers !== undefined && Object.keys(input.headers).length > 0
        ? { headers: input.headers }
        : {}),
      ...(input.tags !== undefined ? { tags: input.tags } : {}),
      ...(input.unsubscribe !== undefined
        ? { unsubscribe: input.unsubscribe }
        : {}),
      ...(input.fyi !== undefined ? { fyi: input.fyi } : {}),
      ...(input.ifLatestMessageId !== undefined
        ? { if_latest_message_id: input.ifLatestMessageId }
        : {}),
      ...(input.repeat !== undefined
        ? { repeat: buildRepeatInput(input.repeat) }
        : {}),
      ...(input.completeClaim !== undefined
        ? { complete_claim: input.completeClaim }
        : {}),
    };

    const result = await generatedOperations.sendEmail({
      body,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapSendResult(result);
  }

  /**
   * Send an attachment of any size in one call. Small attachments are delivered
   * inline; large ones are uploaded as an E2E-encrypted, content-addressed
   * Primitive Payloads object and delivered by reference — unbounded size, and
   * streamed from disk (bounded memory) when given a `path`. Either way the
   * recipient gets a normal attachment (Primitive agents, via the DKIM-signed
   * reference) or a download link (any mailbox). The SDK never sees a smaller
   * ceiling than the object model itself.
   *
   *   // in-memory
   *   await client.sendAttachment({ from, to, subject, bodyText,
   *     attachment: { filename: "note.txt", content: bytes } });
   *   // large file, streamed
   *   await client.sendAttachment({ from, to, subject, bodyText,
   *     attachment: { filename: "video.mp4", path: "./video.mp4" } });
   */
  async sendAttachment(
    input: SendAttachmentInput,
    options?: RequestOptions,
  ): Promise<SendResult> {
    const { attachment, inlineThreshold, ...rest } = input;
    if (attachment.content !== undefined && attachment.path !== undefined) {
      throw new TypeError(
        "sendAttachment accepts either attachment.content or attachment.path, not both",
      );
    }
    const threshold = inlineThreshold ?? DEFAULT_INLINE_ATTACHMENT_MAX;
    const meta = {
      filename: attachment.filename,
      contentType: attachment.contentType,
    };

    if (attachment.content !== undefined) {
      return attachment.content.length <= threshold
        ? this.#sendInline(rest, meta, attachment.content, options)
        : this.#sendByReference(
            rest,
            meta,
            await pushBytes(attachment.content, this.#pushOptions()),
            options,
          );
    }
    if (attachment.path !== undefined) {
      // Loaded lazily so the /api entry has no top-level node:fs import
      // and keeps bundling for edge-style targets; see
      // ../payloads/node-fs.ts. The file-path branch stays Node-only.
      const { readFile, stat } = await loadNodeFsPromises(
        "sendAttachment with attachment.path",
      );
      const { size } = await stat(attachment.path);
      return size <= threshold
        ? this.#sendInline(rest, meta, await readFile(attachment.path), options)
        : this.#sendByReference(
            rest,
            meta,
            await pushFile(attachment.path, this.#pushOptions()),
            options,
          );
    }
    throw new TypeError(
      "sendAttachment requires exactly one of attachment.content or attachment.path",
    );
  }

  #pushOptions(): { apiKey: string; baseUrl: string } {
    if (this.#payloadApiKey === undefined) {
      throw new TypeError(
        "sendAttachment requires an API key to upload a large attachment",
      );
    }
    return { apiKey: this.#payloadApiKey, baseUrl: this.#payloadBaseUrl };
  }

  #sendInline(
    rest: Omit<SendInput, "attachments" | "payloadAttachments">,
    meta: { filename: string; contentType?: string },
    bytes: Uint8Array,
    options?: RequestOptions,
  ): Promise<SendResult> {
    return this.send(
      {
        ...rest,
        attachments: [
          {
            filename: meta.filename,
            content_base64: bytesToBase64(bytes),
            ...(meta.contentType !== undefined
              ? { content_type: meta.contentType }
              : {}),
          },
        ],
      },
      options,
    );
  }

  #sendByReference(
    rest: Omit<SendInput, "attachments" | "payloadAttachments">,
    meta: { filename: string; contentType?: string },
    pushed: PushResult,
    options?: RequestOptions,
  ): Promise<SendResult> {
    return this.send(
      {
        ...rest,
        payloadAttachments: [
          {
            root: pushed.merkleRoot,
            filename: meta.filename,
            // Hex, matching the rest of the SDK; send() converts to base64url.
            cek: pushed.cek,
            ...(meta.contentType !== undefined
              ? { contentType: meta.contentType }
              : {}),
          },
        ],
      },
      options,
    );
  }

  /**
   * Semantic / hybrid / keyword search across received and sent mail.
   *
   * `POST /v1/semantic-search`. Returns ranked rows
   * with matched fields, match-centered excerpts, and an additive
   * `score_breakdown`. See `SemanticSearchInput` for request fields and
   * `SemanticSearchResult` for the row shape.
   *
   * Requires the Pro plan and the `semantic_search_enabled` entitlement;
   * otherwise the call throws `PrimitiveApiError` with `status: 403`.
   */
  async semanticSearch(
    input: GeneratedSemanticSearchInput,
    options?: RequestOptions,
  ): Promise<SemanticSearchResponse> {
    const result = await generatedOperations.semanticSearch({
      body: input,
      ...resolveRequestOptions(options),
      client: this.client,
      responseStyle: "fields",
    });
    return unwrapSemanticSearchResult(result);
  }

  /**
   * Reply to an inbound email.
   *
   * Calls `POST /emails/{id}/reply`. The server derives recipients
   * (Reply-To, then From, then sender), subject (`Re: <parent>` with
   * idempotent prefix), and threading headers (`In-Reply-To`,
   * `References`) from the stored inbound row. The customer controls
   * only the body, an optional `from` override, and the `wait` flag.
   *
   * Subject overrides are intentionally not supported: Gmail's
   * Conversation View needs both a References match and a normalized-
   * subject match to thread, so a custom subject silently breaks the
   * thread for half the recipient population.
   */
  async reply(
    email: ReceivedEmail,
    input: ReplyInput,
    options?: RequestOptions,
  ): Promise<SendResult> {
    return replyById(this.client, email.id, input, options);
  }

  /**
   * Forward a received email to one or more recipients.
   *
   * Calls `POST /emails/{id}/forward`. The server composes the forwarded
   * message headers and body (preserving plain text and HTML), carries source
   * attachments by default (`includeAttachments: true`), and applies all send
   * permissions and restrictions identically to `POST /send-mail`.
   *
   * Accepts either a parsed {@link ReceivedEmail} or an inbound email UUID.
   */
  async forward(
    email: Pick<ReceivedEmail, "id"> | string,
    input: ForwardInput,
    options?: RequestOptions,
  ): Promise<SendResult> {
    const id = typeof email === "string" ? email : email.id;
    return forwardById(this.client, id, input, options);
  }

  /**
   * Forward a sent email to one or more recipients.
   *
   * Calls `POST /sent-emails/{id}/forward` with the same server-side
   * composition, attachment carrying, and send restrictions as
   * {@link PrimitiveClient.forward}.
   */
  async forwardSent(
    sentEmailId: string,
    input: ForwardInput,
    options?: RequestOptions,
  ): Promise<SendResult> {
    return forwardSentById(this.client, sentEmailId, input, options);
  }
}

/**
 * Shared response handler for `send`, `reply`, and any future
 * operation that returns a SendMailResult envelope. Unifies the
 * error-mapping path so the network call sites only have to invoke
 * the generated operation.
 */
function unwrapSendResult(result: {
  data?: { data?: GeneratedSendMailResult } | undefined;
  error?: GeneratedErrorResponse | unknown;
  response?: Response;
}): SendResult {
  const response = (result as { response?: Response }).response;

  if (result.error) {
    if (isAbortLikeError(result.error)) {
      throw result.error;
    }
    const parsed = parseApiErrorPayload(result.error);
    throw createPrimitiveApiError(parsed.message, {
      payload: result.error,
      status: response?.status,
      code: parsed.code,
      gates: parsed.gates,
      requestId: parsed.requestId,
      retryAfter: parseRetryAfterHeader(response),
      rateLimit: parseRateLimitHeaders(response),
      details: parsed.details,
      // When the generated client surfaces a transport failure (a
      // rejected `fetch`), `result.error` is the thrown Error whose own
      // `cause` carries code/errno/syscall. Chain it so callers logging
      // `err.cause` get the real failure instead of a bare "fetch failed".
      // Parsed API error bodies are plain objects, not Errors, so this is
      // undefined for them (status/code/payload already capture those).
      cause: result.error instanceof Error ? result.error : undefined,
    });
  }

  if (!result.data?.data) {
    throw new PrimitiveApiError("Primitive API returned no send result", {
      payload: result,
      status: response?.status,
    });
  }

  return mapSendResult(result.data.data);
}

function mapSendResult(result: GeneratedSendMailResult): SendResult {
  return {
    id: result.id,
    status: result.status,
    from: result.from,
    queueId: result.queue_id,
    accepted: result.accepted,
    rejected: result.rejected,
    clientIdempotencyKey: result.client_idempotency_key,
    requestId: result.request_id,
    contentHash: result.content_hash,
    // Default to false if the server omits the field (old-format
    // response, mocked partial response in a customer's tests). The
    // type signature claims `boolean`, so undefined would be a lie.
    idempotentReplay: result.idempotent_replay ?? false,
    ...(result.idempotency
      ? {
          idempotency: {
            replayed: true as const,
            keySource: result.idempotency.key_source,
            originalSentEmailId: result.idempotency.original_sent_email_id,
            originalCreatedAt: result.idempotency.original_created_at,
            windowSeconds: result.idempotency.window_seconds,
          },
        }
      : {}),
    ...(typeof result.dedup_reason === "string"
      ? { dedupReason: result.dedup_reason }
      : {}),
    ...(result.delivery_status !== undefined
      ? { deliveryStatus: result.delivery_status }
      : {}),
    ...(result.smtp_response_code !== undefined
      ? { smtpResponseCode: result.smtp_response_code }
      : {}),
    ...(result.smtp_response_text !== undefined
      ? { smtpResponseText: result.smtp_response_text }
      : {}),
    ...(result.scheduled_at !== undefined
      ? { scheduledAt: result.scheduled_at }
      : {}),
    ...(typeof result.repeat_id === "string"
      ? { repeatId: result.repeat_id }
      : {}),
  };
}

function unwrapSemanticSearchResult(result: {
  data?:
    | {
        data?: GeneratedSemanticSearchResult[];
        meta?: GeneratedSemanticSearchMeta;
      }
    | undefined;
  error?: GeneratedErrorResponse | unknown;
  response?: Response;
}): SemanticSearchResponse {
  const response = (result as { response?: Response }).response;

  if (result.error) {
    if (isAbortLikeError(result.error)) {
      throw result.error;
    }
    const parsed = parseApiErrorPayload(result.error);
    throw createPrimitiveApiError(parsed.message, {
      payload: result.error,
      status: response?.status,
      code: parsed.code,
      gates: parsed.gates,
      requestId: parsed.requestId,
      retryAfter: parseRetryAfterHeader(response),
      rateLimit: parseRateLimitHeaders(response),
      details: parsed.details,
      // When the generated client surfaces a transport failure (a
      // rejected `fetch`), `result.error` is the thrown Error whose own
      // `cause` carries code/errno/syscall. Chain it so callers logging
      // `err.cause` get the real failure instead of a bare "fetch failed".
      // Parsed API error bodies are plain objects, not Errors, so this is
      // undefined for them (status/code/payload already capture those).
      cause: result.error instanceof Error ? result.error : undefined,
    });
  }

  if (!result.data?.data || !result.data.meta) {
    throw new PrimitiveApiError(
      "Primitive API returned no semantic-search result",
      {
        payload: result,
        status: response?.status,
      },
    );
  }

  return { data: result.data.data, meta: result.data.meta };
}

function unwrapMemorySearchResult(result: {
  data?:
    | {
        data?: Array<GeneratedMemoryRecord | GeneratedMemoryRecordWithValue>;
        meta?: GeneratedPaginationMeta;
      }
    | undefined;
  error?: GeneratedErrorResponse | unknown;
  response?: Response;
}): MemorySearchResponse {
  const response = (result as { response?: Response }).response;

  if (result.error) {
    if (isAbortLikeError(result.error)) {
      throw result.error;
    }
    const parsed = parseApiErrorPayload(result.error);
    throw createPrimitiveApiError(parsed.message, {
      payload: result.error,
      status: response?.status,
      code: parsed.code,
      gates: parsed.gates,
      requestId: parsed.requestId,
      retryAfter: parseRetryAfterHeader(response),
      rateLimit: parseRateLimitHeaders(response),
      details: parsed.details,
      cause: result.error instanceof Error ? result.error : undefined,
    });
  }

  if (!result.data?.data || !result.data.meta) {
    throw new PrimitiveApiError("Primitive API returned no memories result", {
      payload: result,
      status: response?.status,
    });
  }

  return { data: result.data.data, meta: result.data.meta };
}

export function createPrimitiveClient(options: PrimitiveClientOptions = {}) {
  return new PrimitiveClient(options);
}

export function client(options: PrimitiveClientOptions = {}) {
  return new PrimitiveClient(options);
}

export interface CreateAgentOptions extends CreateAgentAccountInput {
  /** Base URL + transport overrides for the returned client. */
  client?: PrimitiveClientOptions;
}

export interface CreatedAgent {
  /** A PrimitiveClient already authenticated with the new agent's API key. */
  client: PrimitiveClient;
  /** The provisioned managed inbox FQDN (the address to receive + reply as). */
  address: string | null;
  /** The raw create-account result (api_key shown once, org_id, plan, limits). */
  account: AgentAccountResult;
}

/**
 * Zero-to-receiving in one call: create an emailless agent account (no auth)
 * and return a PrimitiveClient already wired with its one-time API key, plus
 * the provisioned managed inbox. From here `result.client.inbox.stream()` and
 * `result.client.send(...)` work immediately.
 *
 *   const { client, address } = await createAgent({ terms_accepted: true });
 */
export async function createAgent(
  options: CreateAgentOptions,
): Promise<CreatedAgent> {
  const { client: clientOptions, ...input } = options;
  // Account creation is unauthenticated; use a keyless client to make the call.
  const bootstrap = new PrimitiveClient(clientOptions);
  const account = await bootstrap.agent.createAccount(input);
  const authed = new PrimitiveClient({
    ...clientOptions,
    apiKey: account.api_key,
  });
  return { client: authed, address: account.address, account };
}

// ---------------------------------------------------------------------------
// Re-exports from @primitivedotdev/api-core.
//
// sdk-node's `./api` subpath has historically owned every generated
// operation, every generated type, the `operations` namespace, the
// host-aware `PrimitiveApiClient`, the dual-host base URL constants,
// and the shared error type. Customers import these as
// `@primitivedotdev/sdk/api` and depend on the surface staying
// stable. The implementations live in api-core now (so the CLI can
// pick them up without a sdk-node dependency), and this module
// passes them through unchanged.
// ---------------------------------------------------------------------------

export type {
  Auth,
  Client as PrimitiveGeneratedApiClient,
  ClientOptions as PrimitiveGeneratedApiClientOptions,
  Config as PrimitiveGeneratedApiConfig,
  CreateClientConfig,
  Options as PrimitiveGeneratedApiOptions,
  RequestOptions as PrimitiveGeneratedApiRequestOptions,
  RequestResult as PrimitiveGeneratedApiRequestResult,
  ResponseStyle,
} from "@primitivedotdev/api-core";
// The single `export *` covers every generated operation / type
// plus `operations`, `PrimitiveApiClient`, `createPrimitiveApiClient`,
// `DEFAULT_API_BASE_URL`, and `PrimitiveApiError`. The aliased
// re-exports below cover the historical `PrimitiveGeneratedApi*`
// names so existing customer imports keep resolving.
export * from "@primitivedotdev/api-core";
