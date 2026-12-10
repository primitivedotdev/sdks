import {
  operationManifest,
  type PrimitiveOperationManifest,
} from "@primitivedotdev/api-core";

import { canonicalOperation } from "./cli-command-names.js";

// Operation ids (`tag:command`) the CLI offers no generated command for.
// Creating, rotating and changing an API key can need the person to approve
// the request in the browser, and revoking from the CLI covers API keys only,
// so these go through the hand-rolled `primitive keys` commands instead. They
// are left out of `list-operations`, `describe` and shell completion. The SDK
// clients keep these methods.
export const KEY_WRITE_OPERATION_IDS: ReadonlySet<string> = new Set([
  "credentials:create-key",
  "credentials:rotate-key",
  "credentials:update-key",
  "credentials:revoke-credential",
]);

// Operation ids (`tag:command`) the CLI offers no command for because they
// take a credential in a request header. They are left out of
// `list-operations`, `describe` and shell completion too. The SDK clients
// keep these methods.
export const CREDENTIAL_HEADER_OPERATION_IDS: ReadonlySet<string> = new Set([
  "emails:import-google-mail-message",
]);

// Operation ids (`tag:command`) the CLI does not offer as commands yet. They
// are left out of `list-operations`, `describe` and shell completion too, and
// their tag has no topic. The SDK clients keep these methods.
export const NOT_YET_OFFERED_OPERATION_IDS: ReadonlySet<string> = new Set([
  "email-notifications:get-email-notification-preferences",
  "email-notifications:update-email-notification-preferences",
  "email-notifications:get-email-notification-settings",
  "email-notifications:update-email-notification-settings",
]);

// Agent enrollment and worklog operations go through hand-rolled CLI commands
// (`primitive agents request`, `primitive agents worklog`, `primitive agents me worklog`)
// that handle X25519 keygen/unsealing, secret sinks, and unified worklog formatting.
export const AGENT_CUSTOM_COMMAND_OPERATION_IDS: ReadonlySet<string> = new Set([
  "agents:create-agent-request",
  "agents:poll-agent-request",
  "agents:get-my-agent-worklog",
  "agents:get-agent-worklog",
]);

// Server-Sent Events streams are handled via `primitive emails watch` and SDK
// stream methods rather than one-shot JSON commands. They are left out of
// `list-operations`, `describe` and shell completion. The SDK clients keep
// these methods.
export const SSE_STREAM_OPERATION_IDS: ReadonlySet<string> = new Set([
  "emails:stream-emails",
  "changes:stream-changes",
]);

/** Every operation id the CLI generates no command for. */
export const CLI_OMITTED_OPERATION_IDS: ReadonlySet<string> = new Set([
  ...KEY_WRITE_OPERATION_IDS,
  ...CREDENTIAL_HEADER_OPERATION_IDS,
  ...NOT_YET_OFFERED_OPERATION_IDS,
  ...AGENT_CUSTOM_COMMAND_OPERATION_IDS,
  ...SSE_STREAM_OPERATION_IDS,
]);

/** The operations the CLI generates commands for: the manifest without CLI_OMITTED_OPERATION_IDS. */
export const rawCliOperationManifest: PrimitiveOperationManifest[] =
  operationManifest.filter(
    (operation) =>
      !CLI_OMITTED_OPERATION_IDS.has(
        `${operation.tagCommand}:${operation.command}`,
      ),
  );

/** CLI presentation names; the SDK manifest above retains its API identity. */
export const cliOperationManifest: PrimitiveOperationManifest[] =
  rawCliOperationManifest.map(canonicalOperation);
