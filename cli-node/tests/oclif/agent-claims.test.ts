import { operationManifest } from "@primitivedotdev/api-core";
import { describe, expect, it } from "vitest";
import { COMMANDS } from "../../src/oclif/index.js";

describe("CLI Phase 2 cross-thread agent claims commands", () => {
  it("registers canonical agent claims commands and expected flags", () => {
    const expectedCommands = [
      "agents:claims",
      "agents:claim",
      "agents:claim-get",
      "agents:claim-update",
      "agents:list-claims",
      "agents:get-claim",
    ] as const;

    for (const id of expectedCommands) {
      expect(COMMANDS[id], id).toBeDefined();
    }

    const claimFlags = Object.keys(COMMANDS["agents:claim"].flags ?? {});
    for (const flag of [
      "idempotency-key",
      "action",
      "status",
      "summary",
      "if-absent",
      "claim-ttl-seconds",
      "retain-seconds",
      "activity-id",
      "sent-email-id",
      "raw-body",
      "body-file",
    ]) {
      expect(claimFlags, `agents:claim --${flag}`).toContain(flag);
    }

    const updateFlags = Object.keys(
      COMMANDS["agents:claim-update"].flags ?? {},
    );
    for (const flag of [
      "claim-id",
      "if-revision",
      "status",
      "summary",
      "activity-id",
      "sent-email-id",
      "retain-seconds",
    ]) {
      expect(updateFlags, `agents:claim-update --${flag}`).toContain(flag);
    }

    const listFlags = Object.keys(COMMANDS["agents:claims"].flags ?? {});
    for (const flag of [
      "status",
      "action",
      "key-prefix",
      "include-expired",
      "limit",
      "cursor",
    ]) {
      expect(listFlags, `agents:claims --${flag}`).toContain(flag);
    }

    const op = operationManifest.find(
      (o) => o.sdkName === "createMyAgentClaim",
    );
    expect(op).toBeDefined();
  });
});
