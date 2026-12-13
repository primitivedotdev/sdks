import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  runDetached: vi.fn(),
  readClaudeHookInput: vi.fn(),
  revokeStaleSessionAgents: vi.fn(),
}));
vi.mock("../../src/oclif/machine-session.js", async (original) => ({
  ...(await original<typeof import("../../src/oclif/machine-session.js")>()),
  runDetached: mocks.runDetached,
  readClaudeHookInput: mocks.readClaudeHookInput,
  revokeStaleSessionAgents: mocks.revokeStaleSessionAgents,
}));

import AgentSessionRegisterCommand from "../../src/oclif/commands/agent-session-register.js";

const session = "11111111-1111-4111-8111-111111111111";
const root = resolve(import.meta.dirname, "../..");

let configDir: string;
let output: string;

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "primitive-session-register-"));
  output = "";
  vi.spyOn(console, "log").mockImplementation((message = "") => {
    output += `${String(message)}\n`;
  });
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    output += String(chunk);
    return true;
  });
  vi.stubEnv("PRIMITIVE_CONFIG_DIR", configDir);
  vi.stubEnv("CLAUDE_CODE_ENTRYPOINT", "cli");
  vi.stubEnv("PRIMITIVE_AGENT_PROFILE", "worker-1");
  vi.stubEnv("PRIMITIVE_NO_SESSION_REGISTER", "1");
  mocks.readClaudeHookInput.mockResolvedValue({
    sessionId: session,
    cwd: null,
    reason: "startup",
  });
  mocks.runDetached.mockResolvedValue("finished");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  rmSync(configDir, { recursive: true, force: true });
});

describe("agent session-register with PRIMITIVE_NO_SESSION_REGISTER", () => {
  it.each(["claude", "codex"])(
    "a %s SessionStart hook reads its input and returns without registering",
    async (runtime) => {
      await AgentSessionRegisterCommand.run(
        ["--runtime", runtime, "--hook"],
        root,
      );
      expect(mocks.readClaudeHookInput).toHaveBeenCalledOnce();
      expect(mocks.runDetached).not.toHaveBeenCalled();
      expect(output).toBe("");
      expect(readdirSync(configDir)).toEqual([]);
    },
  );

  it("a direct run prints skipped_opt_out and sends nothing", async () => {
    await AgentSessionRegisterCommand.run(
      ["--runtime", "claude", "--session", session, "--json"],
      root,
    );
    expect(JSON.parse(output)).toMatchObject({
      status: "skipped_opt_out",
      session: null,
      profile: null,
      address: null,
    });
    expect(mocks.revokeStaleSessionAgents).not.toHaveBeenCalled();
    expect(readdirSync(configDir)).toEqual([]);

    output = "";
    await AgentSessionRegisterCommand.run(
      ["--runtime", "codex", "--session", session],
      root,
    );
    expect(output).toMatch(/^skipped_opt_out: PRIMITIVE_NO_SESSION_REGISTER/);
  });

  it("still starts registration from a hook when the variable is not set", async () => {
    vi.stubEnv("PRIMITIVE_NO_SESSION_REGISTER", "");
    await AgentSessionRegisterCommand.run(
      ["--runtime", "claude", "--hook"],
      root,
    );
    expect(mocks.runDetached).toHaveBeenCalledOnce();
  });
});
