/**
 * Primitive API entry point (`@primitivedotdev/sdk/api`).
 *
 * Re-exports the validator-free REST client core (`./client-core.js`), wires
 * the full schema-validating webhook parser onto `EventsResource`, and
 * re-exports the edge-safe webhook verification and trust helpers for
 * Primitive Functions handlers.
 */

import { parseWebhookEvent } from "../webhook/parse-event.js";
import { registerEventPayloadParser } from "./events.js";

registerEventPayloadParser(parseWebhookEvent);

export type {
  EmailReceivedEvent,
  EmailUnderstanding,
  UnderstandingFact,
  UnderstandingRule,
  UnderstandingRuleQuestion,
  ValidateEmailAuthResult,
} from "../types.js";
export { AuthConfidence, AuthVerdict } from "../types.js";
export { validateEmailAuth } from "../webhook/auth.js";
export { normalizeReceivedEmail } from "../webhook/received-email.js";
export {
  isTrustedSender,
  type TrustedSenderOptions,
  type TrustedSenderResult,
  type TrustReason,
} from "../webhook/trust.js";
export { matchedRules } from "../webhook/understanding.js";
export * from "./client-core.js";
export type {
  VerifyOptions as VerifyWebhookSignatureOptions,
  WebhookVerificationErrorCode,
} from "./verify-signature.js";
export {
  PRIMITIVE_SIGNATURE_HEADER,
  verifyWebhookSignature,
  WebhookVerificationError,
} from "./verify-signature.js";
