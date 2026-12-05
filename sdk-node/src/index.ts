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
  AgentAccountResult,
  AgentAccountUpgradeHint,
  AgentClaimLinkResult,
  AgentClaimResult,
  AgentClaimStartResult,
  CreateAgentAccountInput,
  CreateAgentClaimLinkInput,
  PlanLimits,
  StartAgentClaimInput,
  VerifyAgentClaimInput,
} from "./api/index.js";
export {
  type Account,
  AccountResource,
  ActivityResource,
  type AttachmentPartDownload,
  type CreateAgentOptions,
  type CreatedAgent,
  client,
  createAgent,
  createPrimitiveClient,
  type ForwardInput,
  type InboundEmail,
  InboxResource,
  type InboxStreamOptions,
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
  type OrgMailActivityQuery,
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
  type SendAttachment,
  type SendIdempotency,
  type SendIdempotencyKeySource,
  type SendInput,
  type SendResult,
  type SendThreadInput,
  type ThreadTimelineQuery,
  validateActivityReason,
  validateActivityRunId,
  type WaitForNextOptions,
} from "./api/index.js";
export * from "./webhook/index.js";
export {
  buildPayoutRegistrationMessage,
  createX402Client,
  deriveEip3009Nonce,
  type NonceBinding,
  type PayoutRegistrationMessageInput,
  parseEmailChallengeFromPart,
  type TokenDomain,
  type TransferAuthorization,
  type X402Challenge,
  type X402ChargeInput,
  X402Client,
  type X402ClientOptions,
  type X402DeclinedPayment,
  X402Error,
  type X402PaymentPayload,
  type X402PaymentRequirements,
  type X402PayoutAddress,
  type X402Receipt,
  type X402Signer,
  type X402SpendPolicy,
} from "./x402/index.js";

import { claimAccessPass, createClientFromSession } from "./access-pass.js";
import { client } from "./api/index.js";
import { receive } from "./webhook/index.js";
import { createX402Client } from "./x402/index.js";

const primitive = {
  claim: claimAccessPass,
  client,
  fromSession: createClientFromSession,
  receive,
  /** Construct an x402 payments client. See `X402Client`. */
  x402: createX402Client,
};

export default primitive;
