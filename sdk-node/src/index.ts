/**
 * @primitivedotdev/sdk
 *
 * Official Primitive Node.js SDK.
 *
 * The default export provides the small, high-level platform surface:
 * receive inbound email locally and send/reply/forward outbound email
 * synchronously through the Primitive API.
 *
 * Lower-level webhook helpers, generated API operations, and Node-only extras
 * are still exported as named exports and subpath imports for advanced use.
 *
 * @packageDocumentation
 */

export {
  AccessPassAuthError,
  type AccessPassBinding,
  type AccessPassMetadata,
  AGENT_PASS_PROFILE_ENV,
  AGENT_PROFILE_ENV,
  type ClaimAccessPassOptions,
  type ClaimedAccessPassResult,
  CONFIG_DIR_ENV,
  claimAccessPass,
  createClientFromSession,
  defaultPrimitiveConfigDir,
  parseAccessPassTokenOrUrl,
  type ResolveAccessPassOptions,
  type ResolvedAccessPassAuth,
  resolveAccessPassAuth,
} from "./access-pass.js";
// Agent-account surface: the `client.agent` methods are reachable from the
// root client, so their request/response types belong at the root too (the
// `AgentResource` itself lives behind the `/api` subpath via the generated
// re-export). Keeps `import type { AgentAccountResult } from "@primitivedotdev/sdk"`
// consistent with the root-level SendResult / SendInput types.
export type {
  ActivityActor,
  ActivityActorOwnership,
  ActivityExternalRef,
  ActivityStatusHistoryEntry,
  AgentAccountResult,
  AgentAccountUpgradeHint,
  AgentClaimLinkResult,
  AgentClaimResult,
  AgentClaimStartResult,
  CreateAgentAccountInput,
  CreateAgentClaimLinkInput,
  CreateEmailActivityInput,
  CreateThreadActivityInput,
  CreateThreadActivityResult,
  MailActivityAction,
  MailActivityActorSummary,
  MailActivityActorsResult,
  MailActivityEvent,
  OrgMailActivityResult,
  PlanLimits,
  PrimitiveRequestOptions,
  RequestOptions,
  StartAgentClaimInput,
  ThreadActivity,
  ThreadActivityKind,
  ThreadActivityStatus,
  ThreadActivityUpdatedBy,
  ThreadActivityVisibility,
  ThreadTimelineItem,
  ThreadTimelineResult,
  TimelineSource,
  UpdateThreadActivityInput,
  UpdateThreadActivityResult,
  VerifyAgentClaimInput,
} from "./api/index.js";
export {
  type Account,
  AccountResource,
  ActivityResource,
  type AgentClaim,
  type AgentClaimActorRef,
  type AgentClaimDetailResult,
  type AgentClaimsListQuery,
  AgentClaimsResource,
  type AgentClaimWriteResult,
  type AgentSelfAddress,
  type AgentSelfSummary,
  type AgentsListQuery,
  AgentsResource,
  type AttachmentPartDownload,
  BUILTIN_ROLE_KEYS,
  type BuiltinRoleKey,
  type ChangesPollQuery,
  ChangesResource,
  type ClaimConflict,
  type ClaimConflictReason,
  type CreateAgentClaimInput,
  type CreateAgentOptions,
  type CreatedAgent,
  CredentialsResource,
  claimConflict,
  client,
  createAgent,
  createPrimitiveClient,
  type EmailConversationQuery,
  type EmailReadableQuery,
  type EmailRowSummary,
  type EmailsListQuery,
  type EmailsListResult,
  EmailsResource,
  type ForwardInput,
  type GrantForbiddenDetailsShape,
  GrantForbiddenError,
  GrantSpec,
  type InboundEmail,
  InboxResource,
  type InboxStreamOptions,
  isGrantForbiddenError,
  type KeyStepUpOptions,
  KeysResource,
  type ListAgentClaimsResult,
  type MailActivityActorsQuery,
  MemoriesResource,
  type MemoryDeleteInput,
  type MemoryGetInput,
  type MemoryJsonValue,
  type MemoryRecord,
  type MemoryRecordWithValue,
  type MemorySearchInput,
  type MemorySearchResponse,
  type MemorySetInput,
  OPERATION_PERMISSIONS,
  type OrgMailActivityQuery,
  PERMISSIONS,
  type Permission,
  PRIMITIVE_REASON_HEADER,
  PRIMITIVE_RUN_ID_HEADER,
  PrimitiveApiError,
  PrimitiveClient,
  type PrimitiveClientOptions,
  type PrimitiveRateLimit,
  type RepeatingSendListInput,
  type RepeatingSendUpdateInput,
  type RepeatOptions,
  type RepeatStopInput,
  RepeatsResource,
  type ReplyInput,
  RolesResource,
  type SendAttachment,
  type SendCompleteAgentClaim,
  type SendCompleteClaim,
  type SendCompleteThreadClaim,
  type SendIdempotency,
  type SendIdempotencyKeySource,
  type SendInput,
  type SendResult,
  type SendThreadInput,
  type ThreadTimelineQuery,
  toEmailRowSummary,
  type UpdateAgentClaimInput,
  unwrapApiEnvelope,
  unwrapApiResult,
  validateActivityReason,
  validateActivityRunId,
  type WaitForNextOptions,
} from "./api/index.js";
export * from "./webhook/index.js";

import { claimAccessPass, createClientFromSession } from "./access-pass.js";
import { client } from "./api/index.js";
import { receive } from "./webhook/index.js";

const primitive = {
  claim: claimAccessPass,
  client,
  fromSession: createClientFromSession,
  receive,
};

export default primitive;
