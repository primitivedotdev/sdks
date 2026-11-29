import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  agentProfileDirectory,
  loadConnectedAgentProfile,
} from "../../src/oclif/connected-agent-profile.js";
import { sharedProfileWarning } from "../../src/oclif/profile-session-check.js";
import { writeMailJson } from "../../src/oclif/shared-mail-files.js";

const invitation = `https://api.primitive.dev/v1/agent-connections/setup#token=${["invitation", "d".repeat(48)].join("_")}`;
const bound = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const agentAddress = "clerk@example.test";
const mocks = vi.hoisted(() => ({ readAgentInvitation: vi.fn() }));

vi.mock("../../src/oclif/agent-connect.js", async (original) => ({
  ...(await original<typeof import("../../src/oclif/agent-connect.js")>()),
  readAgentInvitation: mocks.readAgentInvitation,
}));

import AgentConnectCommand from "../../src/oclif/commands/agent-connect.js";

const root = resolve(import.meta.dirname, "../..");
let configDir: string;
let outputs: string[];

async function connectClaimOnly(argv: string[]) {
  outputs = [];
  await AgentConnectCommand.run(["--profile", "clerk", ...argv, "--json"], {
    root,
  });
  return JSON.parse(outputs[0] ?? "null");
}

function warningFromAnotherSession() {
  writeMailJson(join(agentProfileDirectory(configDir, "clerk"), "setup.json"), {
    session: bound,
  });
  return sharedProfileWarning({
    configDir,
    connectedAgent: { profileName: "clerk", agentAddress },
    env: { CLAUDE_CODE_SESSION_ID: other },
  });
}

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "agent-connect-shared-"));
  vi.stubEnv("PRIMITIVE_CONFIG_DIR", configDir);
  vi.stubEnv("PRIMITIVE_AGENT_PROFILE", "");
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", "");
  vi.stubEnv("CODEX_THREAD_ID", "");
  vi.stubEnv("CODEX_SESSION_ID", "");
  mocks.readAgentInvitation.mockResolvedValue(invitation);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (url) =>
      String(url).endsWith("/agent-connections/claim")
        ? new Response(
            JSON.stringify({
              success: true,
              data: {
                org_id: "33333333-3333-4333-8333-333333333333",
                api_base_url: "https://api.primitive.dev/v1",
                api_key: ["pconn", "e".repeat(48)].join("_"),
                owner_address: "owner@example.test",
                connection: {
                  address: agentAddress,
                  owner_address: "owner@example.test",
                  status: "claimed",
                },
              },
            }),
            { status: 200 },
          )
        : new Response("{}", { status: 503 }),
    ),
  );
  vi.spyOn(AgentConnectCommand.prototype, "log").mockImplementation((line) => {
    outputs.push(String(line));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(configDir, { recursive: true, force: true });
  process.exitCode = undefined;
});

describe("agent connect --shared", () => {
  it("saves the profile as shared, so another session's send does not warn", async () => {
    const output = await connectClaimOnly(["--shared"]);
    expect(output).toMatchObject({ status: "claimed", shared: true });
    expect(loadConnectedAgentProfile(configDir, "clerk")?.shared).toBe(true);
    expect(warningFromAnotherSession()).toBeNull();
  });

  it("leaves a profile connected without it owned by its session", async () => {
    const output = await connectClaimOnly([]);
    expect(output.status).toBe("claimed");
    expect(output).not.toHaveProperty("shared");
    expect(
      loadConnectedAgentProfile(configDir, "clerk")?.shared,
    ).toBeUndefined();
    expect(warningFromAnotherSession()).toBe(
      `This profile belongs to another session (11111111); sending as ${agentAddress}.`,
    );
  });

  it("marks an already connected profile on a rerun with the same invitation", async () => {
    await connectClaimOnly([]);
    const output = await connectClaimOnly(["--shared"]);
    expect(output).toMatchObject({
      status: "already_configured",
      shared: true,
    });
    expect(warningFromAnotherSession()).toBeNull();
  });
});
