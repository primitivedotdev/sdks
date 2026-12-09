// `--no-lease` on `agents claim`: create a cross-thread claim with
// `claim_ttl_seconds: null`, a protected no-lease claim.
//
//   primitive agents claim --idempotency-key digest:2026-12-06 \
//     --action digest.send --summary "Building digest" --if-absent --no-lease
//
// An `--if-absent` started claim without `--claim-ttl-seconds` gets the API's
// default 300 second lease, so a crashed worker cannot hold the key forever.
// A no-lease claim is never taken over by a later `--if-absent` caller; it
// ends only when its owner moves it to a finished status with
// `agents claim-update`.
//
// This module does not import api-command.ts, which imports it.

import { Errors, Flags } from "@oclif/core";
import type {
  ExtensionBodyField,
  OperationExtension,
} from "./operation-extension.js";

export const NO_LEASE_FLAG = "no-lease";
const CLAIM_TTL_FLAG = "claim-ttl-seconds";

const NO_LEASE_FLAG_DESCRIPTION =
  "Claim with no lease (claim_ttl_seconds: null). A later --if-absent caller never takes it over; finish it with agents claim-update. Not with --claim-ttl-seconds.";

/** The claim_ttl_seconds body field --no-lease sets, or none. */
export function noLeaseBodyFields(
  flags: Record<string, unknown>,
): ExtensionBodyField[] {
  if (flags[NO_LEASE_FLAG] !== true) return [];
  if (flags[CLAIM_TTL_FLAG] !== undefined)
    throw new Errors.CLIError(
      `--${NO_LEASE_FLAG} sets no lease, so it cannot go with --${CLAIM_TTL_FLAG}: give one of the two.`,
      { exit: 2 },
    );
  return [
    { flag: `--${NO_LEASE_FLAG}`, property: "claim_ttl_seconds", value: null },
  ];
}

export const AGENT_CLAIM_LEASE_EXTENSIONS: Record<string, OperationExtension> =
  {
    createMyAgentClaim: {
      flags: {
        [NO_LEASE_FLAG]: Flags.boolean({
          description: NO_LEASE_FLAG_DESCRIPTION,
        }),
      },
      bodyFields: noLeaseBodyFields,
    },
  };
