import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createAuthenticatedCliApiClient: vi.fn(),
  listEmails: vi.fn(),
}));

vi.mock("@primitivedotdev/api-core", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@primitivedotdev/api-core")>();
  return {
    ...actual,
    listEmails: mocks.listEmails,
    operations: {
      ...actual.operations,
      listEmails: mocks.listEmails,
    },
  };
});

vi.mock("../../src/oclif/api-client.js", () => ({
  createAuthenticatedCliApiClient: mocks.createAuthenticatedCliApiClient,
}));

import { COMMANDS } from "../../src/oclif/index.js";

const CLI_ROOT = resolve(import.meta.dirname, "../..");

type Runnable = {
  run: (argv: string[], config: { root: string }) => Promise<unknown>;
};

async function runCommand(command: unknown, argv: string[]) {
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  const previousExitCode = process.exitCode;
  process.exitCode = undefined;
  const logSpy = vi.spyOn(console, "log").mockImplementation((...args) => {
    stdoutChunks.push(`${args.map(String).join(" ")}\n`);
  });
  const stdoutSpy = vi
    .spyOn(process.stdout, "write")
    .mockImplementation((chunk) => {
      stdoutChunks.push(String(chunk));
      return true;
    });
  const stderrSpy = vi
    .spyOn(process.stderr, "write")
    .mockImplementation((chunk) => {
      stderrChunks.push(String(chunk));
      return true;
    });
  try {
    await (command as Runnable).run(argv, { root: CLI_ROOT });
    return {
      exitCode: process.exitCode,
      stdout: stdoutChunks.join(""),
      stderr: stderrChunks.join(""),
    };
  } finally {
    logSpy.mockRestore();
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
    process.exitCode = previousExitCode;
  }
}

describe("emails list --spam flag", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createAuthenticatedCliApiClient.mockResolvedValue({
      apiClient: { client: {} },
      auth: { kind: "api-key", source: "flag" },
      baseUrlOverridden: false,
    });
  });

  it("exposes --spam flag with exclude/only/include options on emails:list-emails", () => {
    const flags = (
      COMMANDS["emails:list-emails"] as unknown as {
        flags: Record<string, { options?: readonly string[] }>;
      }
    ).flags;
    expect(flags.spam?.options).toEqual(["exclude", "only", "include"]);
  });

  it("passes query.spam='only' when --spam only is supplied", async () => {
    mocks.listEmails.mockResolvedValue({
      data: {
        success: true,
        data: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            sender: "spammer@example.com",
            recipient: "agent@example.com",
            subject: "Spam message",
            received_at: "2026-09-20T00:00:00.000Z",
            created_at: "2026-09-20T00:00:00.000Z",
            status: "completed",
            domain: "example.com",
            spam_state: "spam",
            spam_reason: "google",
            webhook_attempt_count: 0,
          },
        ],
        meta: { cursor: null },
      },
    });

    const result = await runCommand(COMMANDS["emails:list-emails"], [
      "--spam",
      "only",
    ]);

    expect(mocks.listEmails.mock.calls[0]?.[0].query.spam).toBe("only");
    expect(result.exitCode).toBeUndefined();
    expect(JSON.parse(result.stdout)[0].spam_state).toBe("spam");
  });

  it("rejects invalid --spam enum values", async () => {
    await expect(
      runCommand(COMMANDS["emails:list-emails"], ["--spam", "bogus"]),
    ).rejects.toThrow(
      /Expected --spam=bogus to be one of: exclude, only, include/,
    );
    expect(mocks.listEmails).not.toHaveBeenCalled();
  });
});
