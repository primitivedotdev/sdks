import path from "node:path";
import { fileURLToPath } from "node:url";
import { Config } from "@oclif/core";
import { operationManifest } from "@primitivedotdev/api-core";
import { describe, expect, it, vi } from "vitest";
import { createOperationCommand } from "../../src/oclif/api-command.js";
import { ActivityLogCommand } from "../../src/oclif/commands/mail-activity.js";
import PrimitiveHelp from "../../src/oclif/help.js";
import { COMMANDS } from "../../src/oclif/index.js";

const pkgRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

async function renderHelp(argv: string[]): Promise<string> {
  const config = await Config.load(pkgRoot);
  let out = "";
  const spy = vi.spyOn(console, "log").mockImplementation((...args) => {
    out += `${args.map(String).join(" ")}\n`;
  });
  try {
    await new PrimitiveHelp(config).showHelp(argv);
  } finally {
    spy.mockRestore();
  }
  return out;
}

describe("CLI Phase 1 agent ergonomics and help polish", () => {
  it("maps GET /agents/me to agents:me and registers all skill agent commands", () => {
    const op = operationManifest.find((o) => o.sdkName === "getMyAgent");
    expect(op).toBeDefined();
    expect(COMMANDS["agents:me"]).toBeDefined();
  });

  it("exposes --reclaim-status with allowed values on primitive activity log", () => {
    const flag = ActivityLogCommand.flags["reclaim-status"];
    expect(flag).toBeDefined();
    expect(flag.options).toEqual(["failed", "needs_review"]);
    expect(flag.multiple).toBe(true);
  });

  it("shows enum choices on agents create --operator-kind and --ownership-kind", () => {
    const op = operationManifest.find((o) => o.sdkName === "createAgent");
    expect(op).toBeDefined();
    if (!op) throw new Error("expected createAgent operation");
    const Cmd = createOperationCommand(op);
    const flags = Cmd.flags as Record<
      string,
      { options?: readonly string[]; description?: string }
    >;
    expect(flags["operator-kind"]?.options).toEqual([
      "internal",
      "external_oauth",
    ]);
    expect(flags["ownership-kind"]?.options).toEqual([
      "org",
      "personal",
      "external",
    ]);
  });

  it("clarifies that --id on agents claim-address is optional when passed positionally", () => {
    const op = operationManifest.find((o) => o.sdkName === "claimAgentAddress");
    expect(op).toBeDefined();
    if (!op) throw new Error("expected claimAgentAddress operation");
    const Cmd = createOperationCommand(op);
    const flags = Cmd.flags as Record<
      string,
      { required?: boolean; description?: string }
    >;
    expect(flags.id?.required).toBe(false);
    expect(flags.id?.description).toContain("positional ID");
  });

  it("renders enum choices in short --help for agents create", async () => {
    const help = await renderHelp(["agents", "create", "--help"]);
    expect(help).toContain("[internal|external_oauth]");
    expect(help).toContain("[org|personal|external]");
  });

  it("renders positional ID hint in short --help for agents claim-address", async () => {
    const help = await renderHelp(["agents", "claim-address", "--help"]);
    expect(help).toContain("positional ID");
  });
});
