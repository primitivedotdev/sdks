import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cliActivityHeadersFromEnv,
  extractActivityContextFlags,
  isActivityHeaderError,
  PRIMITIVE_REASON_ENV,
  PRIMITIVE_REASON_HEADER,
  PRIMITIVE_RUN_ID_ENV,
  PRIMITIVE_RUN_ID_HEADER,
  validateActivityReason,
} from "../../src/oclif/activity-context.js";
import { writeErrorWithHints } from "../../src/oclif/api-command.js";
import { COMMANDS } from "../../src/oclif/index.js";
import {
  installSkillToTarget,
  readInstalledSkillMeta,
  resolveSkillTargets,
  validateSkillName,
} from "../../src/oclif/skill-installer.js";

const CLI_ROOT = resolve(import.meta.dirname, "../..");
const API_BASE_URL = "https://api.skill-activity.test/v1";
const THREAD_ID = "11111111-1111-4111-8111-111111111111";
const EMAIL_ID = "22222222-2222-4222-8222-222222222222";
const ACTIVITY_ID = "33333333-3333-4333-8333-333333333333";
const ACTOR_ID = "44444444-4444-4444-8444-444444444444";

type Runnable = {
  run(argv: string[], options: { root: string }): Promise<unknown>;
};

type FetchCapture = {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
  redirect: RequestRedirect | undefined;
};

let tempHome = "";
let savedEnv: Record<string, string | undefined> = {};
let fetchCalls: FetchCapture[] = [];
let responder: (call: FetchCapture) => Response = () =>
  new Response(JSON.stringify({ success: true, data: {} }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function normalizeHeaders(
  input: HeadersInit | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input) return out;
  const h = new Headers(input);
  h.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

async function runCli(
  id: string,
  argv: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const command = COMMANDS[id] as unknown as Runnable;
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  const spies = [
    vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      stdoutChunks.push(String(chunk));
      return true;
    }),
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    }),
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      stdoutChunks.push(`${args.map(String).join(" ")}\n`);
    }),
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      stderrChunks.push(`${args.map(String).join(" ")}\n`);
    }),
  ];
  const prevExitCode = process.exitCode;
  process.exitCode = undefined;
  let exitCode = 0;
  try {
    await command.run(argv, { root: CLI_ROOT });
    exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  } catch (error) {
    const oclifExit = (error as { oclif?: { exit?: number } })?.oclif?.exit;
    exitCode = typeof oclifExit === "number" ? oclifExit : 1;
    if (error instanceof Error && error.message) {
      stderrChunks.push(`${error.message}\n`);
    }
  } finally {
    process.exitCode = prevExitCode;
    for (const spy of spies) spy.mockRestore();
  }
  return {
    stdout: stdoutChunks.join(""),
    stderr: stderrChunks.join(""),
    exitCode,
  };
}

beforeEach(() => {
  savedEnv = {};
  for (const name of Object.keys(process.env)) {
    if (
      name.startsWith("PRIMITIVE_") ||
      name.startsWith("CLAUDE") ||
      name.startsWith("CODEX") ||
      name === "HOME" ||
      name === "XDG_CONFIG_HOME"
    ) {
      savedEnv[name] = process.env[name];
      delete process.env[name];
    }
  }
  tempHome = mkdtempSync(join(tmpdir(), "primitive-skill-activity-"));
  process.env.HOME = tempHome;
  process.env.XDG_CONFIG_HOME = join(tempHome, "config");
  process.env.PRIMITIVE_CONFIG_DIR = join(tempHome, "config", "primitive");
  process.env.PRIMITIVE_API_KEY = `prim_${"a".repeat(64)}`;
  process.env.PRIMITIVE_API_BASE_URL = API_BASE_URL;
  process.env.PRIMITIVE_SKIP_NEW_VERSION_CHECK = "true";

  fetchCalls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : undefined;
      const url = new URL(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
      );
      const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
      const headers = normalizeHeaders(init?.headers ?? request?.headers);
      const body = request
        ? await request.clone().text()
        : typeof init?.body === "string"
          ? init.body
          : undefined;
      const call: FetchCapture = {
        url,
        method,
        headers,
        body,
        redirect: init?.redirect ?? request?.redirect,
      };
      fetchCalls.push(call);
      return responder(call);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const name of Object.keys(process.env)) {
    if (
      name.startsWith("PRIMITIVE_") ||
      name.startsWith("CLAUDE") ||
      name.startsWith("CODEX")
    ) {
      delete process.env[name];
    }
  }
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value !== undefined) process.env[name] = value;
  }
  rmSync(tempHome, { force: true, recursive: true });
});

describe("activity context headers and global flags", () => {
  it("reads and validates PRIMITIVE_REASON and PRIMITIVE_RUN_ID from env", () => {
    const headers = cliActivityHeadersFromEnv({
      [PRIMITIVE_REASON_ENV]: "  Checking   vendor invoices  ",
      [PRIMITIVE_RUN_ID_ENV]: "run_2026_12_04:01",
    });
    expect(headers).toEqual({
      [PRIMITIVE_REASON_HEADER]: "Checking vendor invoices",
      [PRIMITIVE_RUN_ID_HEADER]: "run_2026_12_04:01",
    });
  });

  it("extracts --reason and --run-id before -- and preserves trailing args", () => {
    const extracted = extractActivityContextFlags(
      [
        "--reason",
        "Check invoice",
        "--run-id=run_99",
        "--limit",
        "5",
        "--",
        "--reason",
        "literal",
      ],
      { extractReason: true, extractRunId: true },
    );
    expect(extracted.reason).toBe("Check invoice");
    expect(extracted.runId).toBe("run_99");
    expect(extracted.argv).toEqual([
      "--limit",
      "5",
      "--",
      "--reason",
      "literal",
    ]);
  });

  it("forwards global --reason and --run-id on mail commands and restores process.env afterward", async () => {
    responder = () =>
      jsonResponse(200, {
        success: true,
        data: {
          id: EMAIL_ID,
          thread_id: THREAD_ID,
          subject: "Invoice #412",
          sender: "billing@acme.test",
          recipient: "ashley@company.test",
          received_at: "2026-12-04T19:00:00.000Z",
        },
      });

    const result = await runCli("emails:get", [
      "--id",
      EMAIL_ID,
      "--reason",
      "Inspect vendor invoice",
      "--run-id",
      "run_ashley_01",
    ]);
    expect(result.exitCode).toBe(0);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0]?.headers["x-primitive-reason"]).toBe(
      "Inspect vendor invoice",
    );
    expect(fetchCalls[0]?.headers["x-primitive-run-id"]).toBe("run_ashley_01");
    expect(process.env[PRIMITIVE_REASON_ENV]).toBeUndefined();
    expect(process.env[PRIMITIVE_RUN_ID_ENV]).toBeUndefined();
  });
});

describe("activity reason minimum length and header error hints", () => {
  const ACTIVITY_HEADER_HINT =
    "X-Primitive-Reason (--reason or PRIMITIVE_REASON) must be 3 to 500";

  it("refuses a reason under 3 characters from every source", () => {
    expect(() => validateActivityReason("ok")).toThrow(
      "--reason must be at least 3 characters.",
    );
    expect(() => validateActivityReason("  a\t ")).toThrow(/at least 3/);
    expect(validateActivityReason(" abc ")).toBe("abc");
    expect(() =>
      extractActivityContextFlags(["--reason", "ok"], {
        extractReason: true,
        extractRunId: true,
      }),
    ).toThrow(/at least 3/);
    expect(() =>
      extractActivityContextFlags(["--reason=ok"], {
        extractReason: true,
        extractRunId: true,
      }),
    ).toThrow(/at least 3/);
    expect(() =>
      cliActivityHeadersFromEnv({ [PRIMITIVE_REASON_ENV]: "ok" }),
    ).toThrow(`${PRIMITIVE_REASON_ENV} must be at least 3 characters.`);
  });

  it("refuses a short global --reason before calling the API", async () => {
    const result = await runCli("emails:list", ["--reason", "ok"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--reason must be at least 3 characters");
    expect(fetchCalls).toEqual([]);
  });

  it("recognizes validation_error that names an activity header", () => {
    expect(
      isActivityHeaderError({
        error: {
          code: "validation_error",
          message: "Invalid request",
          details: { header: "X-Primitive-Reason" },
        },
      }),
    ).toBe(true);
    expect(
      isActivityHeaderError({
        code: "validation_error",
        message: "x-primitive-run-id is malformed",
      }),
    ).toBe(true);
    expect(
      isActivityHeaderError({ error: { code: "activity_header_invalid" } }),
    ).toBe(true);
    expect(
      isActivityHeaderError({
        error: {
          code: "validation_error",
          message: "subject is required",
          details: { field: "subject" },
        },
      }),
    ).toBe(false);
    expect(
      isActivityHeaderError({
        error: { code: "forbidden", message: "X-Primitive-Reason" },
      }),
    ).toBe(false);
    expect(isActivityHeaderError(new Error("X-Primitive-Reason"))).toBe(false);
    expect(isActivityHeaderError(null)).toBe(false);
  });

  it("prints the activity header hint for validation_error naming the header", () => {
    const stderr: string[] = [];
    const spy = vi
      .spyOn(process.stderr, "write")
      .mockImplementation((chunk: unknown) => {
        stderr.push(String(chunk));
        return true;
      });
    try {
      writeErrorWithHints({
        success: false,
        error: {
          code: "validation_error",
          message: "Invalid request header",
          details: { header: "X-Primitive-Reason" },
        },
      });
      writeErrorWithHints({
        success: false,
        error: { code: "activity_header_invalid", message: "Bad header" },
      });
      writeErrorWithHints({
        success: false,
        error: { code: "validation_error", message: "subject is required" },
      });
    } finally {
      spy.mockRestore();
    }
    const hints = stderr.filter((line) => line.includes(ACTIVITY_HEADER_HINT));
    expect(hints).toHaveLength(2);
  });

  it("adds the activity header hint on activity commands for validation_error", async () => {
    responder = () =>
      jsonResponse(400, {
        success: false,
        error: {
          code: "validation_error",
          message: "Invalid X-Primitive-Run-Id header",
        },
      });
    const result = await runCli("activity:log", [
      "--thread",
      THREAD_ID,
      "--summary",
      "Uploaded invoice",
    ]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(
      "Check --reason / PRIMITIVE_REASON (3-500 printable ASCII)",
    );

    responder = () =>
      jsonResponse(400, {
        success: false,
        error: { code: "validation_error", message: "summary is too long" },
      });
    const unrelated = await runCli("activity:log", [
      "--thread",
      THREAD_ID,
      "--summary",
      "Uploaded invoice",
    ]);
    expect(unrelated.exitCode).toBe(1);
    expect(unrelated.stderr).not.toContain("Check --reason");
  });

  it("sends the repeat stop note as X-Primitive-Reason unless PRIMITIVE_REASON is set", async () => {
    responder = () =>
      jsonResponse(200, {
        success: true,
        data: {
          repeat_id: THREAD_ID,
          status: "stopped_by_recipient",
          stopped_at: "2026-12-04T19:00:00.000Z",
          stop_reason: "Report is done",
          reply_sent_email_id: null,
        },
      });
    const fromNote = await runCli("repeat:stop", [
      "--id",
      EMAIL_ID,
      "--reason",
      "Report is done",
    ]);
    expect(fromNote.exitCode).toBe(0);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0]?.headers["x-primitive-reason"]).toBe("Report is done");
    expect(JSON.parse(fetchCalls[0]?.body ?? "{}")).toEqual({
      reason: "Report is done",
    });

    fetchCalls = [];
    process.env[PRIMITIVE_REASON_ENV] = "Nightly repeat cleanup";
    const fromEnv = await runCli("repeat:stop", [
      "--id",
      EMAIL_ID,
      "--reason",
      "Report is done",
    ]);
    expect(fromEnv.exitCode).toBe(0);
    expect(fetchCalls[0]?.headers["x-primitive-reason"]).toBe(
      "Nightly repeat cleanup",
    );
    expect(JSON.parse(fetchCalls[0]?.body ?? "{}")).toEqual({
      reason: "Report is done",
    });
  });
});

describe("primitive skill and skill install", () => {
  const sampleSkill = (etag: string, markdown = "# Primitive CLI Skill\n") => ({
    name: "primitive",
    version: "1",
    etag,
    generated_at: "2026-12-04T20:00:00.000Z",
    org_id: "55555555-5555-4555-8555-555555555555",
    auth_method: "api_key",
    credential_kind: "org_key",
    policy: { require_agent_access_reason: "off", applies_to_caller: true },
    capabilities: {
      can: ["Read mail"],
      cannot: ["Send mail"],
      mail_scope: "1 email rule",
    },
    modules: ["mail_activity", "core_mail_read"],
    markdown,
  });

  it("refuses primitive-connect as a live skill name and deduplicates resolved targets", () => {
    expect(() => validateSkillName("primitive-connect")).toThrow(
      /reserved for the bundled connection skill/,
    );
    const targets = resolveSkillTargets({
      targets: ["codex", "antigravity", "agents"],
      project: true,
      cwd: tempHome,
      env: { HOME: tempHome },
    });
    expect(targets).toHaveLength(1);
    expect(targets[0]?.filePath).toBe(
      join(tempHome, ".agents", "skills", "primitive", "SKILL.md"),
    );
  });

  it("prints markdown to stdout by default, supports --json, installs atomically, and hits 304 on --check", async () => {
    let currentEtag = "aaaaaaaaaaaaaaaaaaaaaaaa";
    responder = (call) => {
      expect(call.url.pathname).toBe("/v1/cli/skill");
      expect(call.redirect).toBe("manual");
      if (call.headers["if-none-match"] === `"${currentEtag}"`) {
        return new Response(null, {
          status: 304,
          headers: { etag: `"${currentEtag}"` },
        });
      }
      return jsonResponse(
        200,
        {
          success: true,
          data: sampleSkill(
            currentEtag,
            `---\nname: primitive\n---\n# Skill ${currentEtag}\n`,
          ),
        },
        { etag: `"${currentEtag}"` },
      );
    };

    const printed = await runCli("skill", []);
    expect(printed.exitCode).toBe(0);
    expect(printed.stdout).toContain(`# Skill ${currentEtag}`);

    const outDir = join(tempHome, "custom-skill");
    const installed = await runCli("skill:install", [
      "--out",
      outDir,
      "--json",
    ]);
    expect(installed.exitCode).toBe(0);
    const installJson = JSON.parse(installed.stdout) as {
      state: string;
      etag: string;
      targets: Array<{ path: string; state: string }>;
    };
    expect(installJson.state).toBe("installed");
    expect(installJson.etag).toBe(currentEtag);
    expect(existsSync(join(outDir, "SKILL.md"))).toBe(true);
    expect(readFileSync(join(outDir, "SKILL.md"), "utf8")).toContain(
      `# Skill ${currentEtag}`,
    );

    const [outTarget] = resolveSkillTargets({ out: outDir });
    expect(outTarget).toBeDefined();
    const meta = outTarget ? readInstalledSkillMeta(outTarget) : null;
    expect(meta?.etag).toBe(currentEtag);

    // Second install sends If-None-Match and receives 304 unchanged
    const unchanged = await runCli("skill:install", [
      "--out",
      outDir,
      "--json",
    ]);
    expect(unchanged.exitCode).toBe(0);
    expect(JSON.parse(unchanged.stdout)).toMatchObject({
      state: "unchanged",
      etag: currentEtag,
    });

    // Fresh --check exits 0
    const freshCheck = await runCli("skill", [
      "--check",
      "--out",
      outDir,
      "--json",
    ]);
    expect(freshCheck.exitCode).toBe(0);
    expect(JSON.parse(freshCheck.stdout)).toMatchObject({ state: "fresh" });

    // Server updates ETag -> --check exits 2 (stale) without overwriting,
    // and emits an explicit skill_stale error code instead of generic exit-2 text.
    currentEtag = "bbbbbbbbbbbbbbbbbbbbbbbb";
    const staleCheck = await runCli("skill", [
      "--check",
      "--out",
      outDir,
      "--json",
    ]);
    expect(staleCheck.exitCode).toBe(2);
    const stalePayload = JSON.parse(staleCheck.stdout) as {
      state: string;
      exit_code: number;
      error?: { code?: string; message?: string };
    };
    expect(stalePayload).toMatchObject({
      state: "stale",
      exit_code: 2,
      error: { code: "skill_stale" },
    });
    expect(stalePayload.error?.message).not.toContain(
      "The command failed with exit code 2.",
    );
    expect(readFileSync(join(outDir, "SKILL.md"), "utf8")).toContain(
      "aaaaaaaaaaaaaaaaaaaaaaaa",
    );

    // Missing target under --check --json reports skill_missing
    const missingDir = join(tempHome, "missing-skill-dir");
    const missingCheck = await runCli("skill", [
      "--check",
      "--out",
      missingDir,
      "--json",
    ]);
    expect(missingCheck.exitCode).toBe(2);
    expect(JSON.parse(missingCheck.stdout)).toMatchObject({
      state: "missing",
      exit_code: 2,
      error: { code: "skill_missing" },
    });

    // Explicit .md path writes that exact file with metadata beside it
    const customFile = join(tempHome, "custom-notes", "my-primitive.md");
    const customOut = await runCli("skill", [
      "--out",
      customFile,
      "--name",
      "primitive-acme",
      "--json",
    ]);
    expect(customOut.exitCode).toBe(0);
    expect(existsSync(customFile)).toBe(true);
    expect(readFileSync(customFile, "utf8")).toContain("name: primitive-acme");
    expect(
      existsSync(join(tempHome, "custom-notes", ".primitive-skill.json")),
    ).toBe(true);
    const customCheck = await runCli("skill", [
      "--check",
      "--out",
      customFile,
      "--json",
    ]);
    expect(customCheck.exitCode).toBe(0);
    expect(JSON.parse(customCheck.stdout)).toMatchObject({ state: "fresh" });
  });

  it("refuses to write SKILL.md through a symbolic link", async () => {
    const outDir = join(tempHome, "symlink-test");
    mkdirSync(outDir, { recursive: true });
    symlinkSync(join(tempHome, "outside.txt"), join(outDir, "SKILL.md"));
    responder = () =>
      jsonResponse(200, {
        success: true,
        data: sampleSkill("cccccccccccccccccccccccc"),
      });

    const result = await runCli("skill:install", ["--out", outDir]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("symbolic link");
  });

  it("refuses to overwrite unmanaged SKILL.md without --force, and allows it with --force", async () => {
    const outDir = join(tempHome, "unmanaged-skill");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(
      join(outDir, "SKILL.md"),
      "---\nname: custom\n---\n# User-authored skill\n",
      "utf8",
    );
    responder = () =>
      jsonResponse(200, {
        success: true,
        data: sampleSkill("dddddddddddddddddddddddd", "# Server skill\n"),
      });

    const refused = await runCli("skill:install", ["--out", outDir]);
    expect(refused.exitCode).toBe(2);
    expect(refused.stderr).toContain("--force");
    expect(refused.stderr).toContain("--name");
    expect(readFileSync(join(outDir, "SKILL.md"), "utf8")).toContain(
      "User-authored skill",
    );

    const forced = await runCli("skill:install", [
      "--out",
      outDir,
      "--force",
      "--json",
    ]);
    expect(forced.exitCode).toBe(0);
    expect(JSON.parse(forced.stdout)).toMatchObject({
      state: "updated",
      etag: "dddddddddddddddddddddddd",
    });
    expect(readFileSync(join(outDir, "SKILL.md"), "utf8")).toBe(
      "# Server skill\n",
    );
    expect(existsSync(join(outDir, ".primitive-skill.json"))).toBe(true);
  });

  it("overwrites locally edited managed SKILL.md and warns on stderr", async () => {
    const outDir = join(tempHome, "edited-managed-skill");
    responder = () =>
      jsonResponse(200, {
        success: true,
        data: sampleSkill("eeeeeeeeeeeeeeeeeeeeeeee", "# Canonical skill\n"),
      });

    const first = await runCli("skill:install", ["--out", outDir]);
    expect(first.exitCode).toBe(0);
    expect(first.stderr).toBe("");

    // Hand-edit SKILL.md so its hash diverges from .primitive-skill.json
    writeFileSync(join(outDir, "SKILL.md"), "# Hand-edited locally\n", "utf8");

    // Non-JSON mode emits the warning on stderr
    const updatedText = await runCli("skill:install", ["--out", outDir]);
    expect(updatedText.exitCode).toBe(0);
    expect(updatedText.stderr).toMatch(/Warning:.*locally modified/i);
    expect(readFileSync(join(outDir, "SKILL.md"), "utf8")).toBe(
      "# Canonical skill\n",
    );

    // Hand-edit again and verify --json reports the warning in JSON with empty stderr
    writeFileSync(
      join(outDir, "SKILL.md"),
      "# Hand-edited locally again\n",
      "utf8",
    );
    const updatedJson = await runCli("skill:install", [
      "--out",
      outDir,
      "--json",
    ]);
    expect(updatedJson.exitCode).toBe(0);
    expect(updatedJson.stderr).toBe("");
    expect(JSON.parse(updatedJson.stdout)).toMatchObject({
      state: "updated",
      targets: [
        {
          state: "updated",
          previous_etag: "eeeeeeeeeeeeeeeeeeeeeeee",
          warning: expect.stringMatching(/locally modified/i),
        },
      ],
    });
    expect(readFileSync(join(outDir, "SKILL.md"), "utf8")).toBe(
      "# Canonical skill\n",
    );
  });

  it("allows symlinked top-level agent config roots while rejecting symlinks below skillsDir", async () => {
    // Stow/Chezmoi/Nix dotfiles setup: ~/.claude -> <tempHome>/dotfiles/claude
    const dotfilesClaude = join(tempHome, "dotfiles", "claude");
    mkdirSync(dotfilesClaude, { recursive: true });
    symlinkSync(dotfilesClaude, join(tempHome, ".claude"));

    // Also test symlinked ~/.gemini/config
    const dotfilesGemini = join(tempHome, "dotfiles", "gemini-config");
    mkdirSync(dotfilesGemini, { recursive: true });
    mkdirSync(join(tempHome, ".gemini"), { recursive: true });
    symlinkSync(dotfilesGemini, join(tempHome, ".gemini", "config"));

    responder = (call) => {
      if (call.headers["if-none-match"] === '"ffffffffffffffffffffffff"') {
        return new Response(null, {
          status: 304,
          headers: { etag: '"ffffffffffffffffffffffff"' },
        });
      }
      return jsonResponse(
        200,
        {
          success: true,
          data: sampleSkill("ffffffffffffffffffffffff", "# Dotfiles skill\n"),
        },
        { etag: '"ffffffffffffffffffffffff"' },
      );
    };

    const installed = await runCli("skill:install", [
      "--target",
      "claude,antigravity",
      "--json",
    ]);
    expect(installed.exitCode).toBe(0);
    expect(
      readFileSync(
        join(dotfilesClaude, "skills", "primitive", "SKILL.md"),
        "utf8",
      ),
    ).toBe("# Dotfiles skill\n");
    expect(
      readFileSync(
        join(dotfilesGemini, "skills", "primitive", "SKILL.md"),
        "utf8",
      ),
    ).toBe("# Dotfiles skill\n");

    const checked = await runCli("skill", [
      "--check",
      "--target",
      "claude,antigravity",
      "--json",
    ]);
    expect(checked.exitCode).toBe(0);
    expect(JSON.parse(checked.stdout)).toMatchObject({ state: "fresh" });

    // Symlink at skills/<name> must still be rejected
    const outsideSkillDir = join(tempHome, "outside-skill-dir");
    mkdirSync(outsideSkillDir, { recursive: true });
    symlinkSync(outsideSkillDir, join(dotfilesClaude, "skills", "linked-name"));
    const linkedNameRes = await runCli("skill:install", [
      "--target",
      "claude",
      "--name",
      "linked-name",
    ]);
    expect(linkedNameRes.exitCode).toBe(1);
    expect(linkedNameRes.stderr).toContain("symbolic link");

    // Symlink at .primitive-skill.json must still be rejected
    const linkedMetaDir = join(dotfilesClaude, "skills", "linked-meta");
    mkdirSync(linkedMetaDir, { recursive: true });
    symlinkSync(
      join(tempHome, "outside-meta.json"),
      join(linkedMetaDir, ".primitive-skill.json"),
    );
    const linkedMetaRes = await runCli("skill:install", [
      "--target",
      "claude",
      "--name",
      "linked-meta",
    ]);
    expect(linkedMetaRes.exitCode).toBe(1);
    expect(linkedMetaRes.stderr).toContain("symbolic link");

    // Symlink at intermediate path below skillsDir must still be rejected
    const nestedOutside = join(tempHome, "outside-nested");
    mkdirSync(nestedOutside, { recursive: true });
    symlinkSync(nestedOutside, join(dotfilesClaude, "skills", "nested-link"));
    expect(() =>
      installSkillToTarget(
        {
          target: "claude",
          directory: join(
            tempHome,
            ".claude",
            "skills",
            "nested-link",
            "primitive",
          ),
          filePath: join(
            tempHome,
            ".claude",
            "skills",
            "nested-link",
            "primitive",
            "SKILL.md",
          ),
          metaPath: join(
            tempHome,
            ".claude",
            "skills",
            "nested-link",
            "primitive",
            ".primitive-skill.json",
          ),
          boundary: join(tempHome, ".claude", "skills"),
        },
        {
          name: "primitive",
          version: "1",
          etag: "etag_nested_link",
          apiBaseUrl: "https://api.example.test/v1",
          orgId: "org_1",
          authMethod: "api_key",
          markdown: "# Should not write\n",
        },
      ),
    ).toThrow(/symbolic link/i);
  });
});

describe("primitive api hardened headers and query params", () => {
  it("attaches --reason, --run-id, --idempotency-key, -q query params, manual redirect, and blocks Cookie/Host overrides", async () => {
    responder = () => jsonResponse(200, { success: true, data: { ok: true } });

    const ok = await runCli("api", [
      "GET",
      "/emails",
      "-q",
      "limit=5",
      "-q",
      "q=acme invoice",
      "--reason",
      "Audit recent invoices",
      "--run-id",
      "run_api_1",
      "--idempotency-key",
      "idem-1",
    ]);
    expect(ok.exitCode).toBe(0);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0]?.url.searchParams.get("limit")).toBe("5");
    expect(fetchCalls[0]?.url.searchParams.get("q")).toBe("acme invoice");
    expect(fetchCalls[0]?.headers["x-primitive-reason"]).toBe(
      "Audit recent invoices",
    );
    expect(fetchCalls[0]?.headers["x-primitive-run-id"]).toBe("run_api_1");
    expect(fetchCalls[0]?.headers["idempotency-key"]).toBe("idem-1");
    expect(fetchCalls[0]?.redirect).toBe("manual");

    const blockedCookie = await runCli("api", [
      "GET",
      "/emails",
      "-H",
      "Cookie=session=evil",
    ]);
    expect(blockedCookie.exitCode).toBe(1);
    expect(blockedCookie.stderr).toContain("cannot be overridden");
  });
});

describe("primitive activity commands and emails get --with-activity", () => {
  const sampleActor = {
    kind: "org_key",
    id: ACTOR_ID,
    label: "Ashley Invoice Bot",
    ownership: "personal_agent",
    owner_user_id: "66666666-6666-4666-8666-666666666666",
    owner_label: "Ashley",
    agent_connection_id: null,
    oauth_client_id: null,
  };

  const sampleActivity = {
    id: ACTIVITY_ID,
    source: "agent",
    thread_id: THREAD_ID,
    email_id: EMAIL_ID,
    sent_email_id: null,
    actor: sampleActor,
    kind: "action",
    action: "brex.upload_invoice",
    status: "succeeded",
    summary: "Uploaded Acme Corp invoice #412 to Brex",
    detail: null,
    external_ref: {
      system: "brex",
      id: "inv_412",
      url: "https://dashboard.brex.com/invoices/inv_412",
    },
    data: {},
    run_id: "run_ashley_01",
    trace_url: null,
    idempotency_key: "brex.upload_invoice:v1",
    visibility: "thread",
    revision: 1,
    status_history: [],
    started_at: "2026-12-04T19:01:00.000Z",
    completed_at: "2026-12-04T19:01:02.000Z",
    created_at: "2026-12-04T19:01:00.000Z",
    updated_at: "2026-12-04T19:01:02.000Z",
    occurred_at: "2026-12-04T19:01:00.000Z",
  };

  it("logs, updates, lists timelines, and lists active agent rollups", async () => {
    responder = (call) => {
      if (
        call.method === "POST" &&
        call.url.pathname === `/v1/emails/${EMAIL_ID}/activities`
      ) {
        return jsonResponse(201, {
          success: true,
          data: { activity: sampleActivity, updated: false },
        });
      }
      if (
        call.method === "PATCH" &&
        call.url.pathname ===
          `/v1/threads/${THREAD_ID}/activities/${ACTIVITY_ID}`
      ) {
        return jsonResponse(200, {
          success: true,
          data: {
            activity: {
              ...sampleActivity,
              revision: 2,
              summary: "Verified in Brex",
            },
          },
        });
      }
      if (
        call.method === "GET" &&
        call.url.pathname === `/v1/threads/${THREAD_ID}/timeline`
      ) {
        return jsonResponse(200, {
          success: true,
          data: {
            thread_id: THREAD_ID,
            items: [sampleActivity],
            next_cursor: null,
          },
        });
      }
      if (
        call.method === "GET" &&
        call.url.pathname === "/v1/activity/mail/actors"
      ) {
        return jsonResponse(200, {
          success: true,
          data: {
            actors: [
              {
                actor: sampleActor,
                threads_touched: 4,
                verified_events: 9,
                work_total: 4,
                work_succeeded: 3,
                work_failed: 1,
                work_needs_review: 0,
                work_started: 0,
                work_skipped: 0,
                recent_actions: ["brex.upload_invoice", "email.read"],
                first_active_at: "2026-12-04T18:00:00.000Z",
                last_active_at: "2026-12-04T19:01:00.000Z",
              },
            ],
          },
        });
      }
      return jsonResponse(404, {
        success: false,
        error: { code: "not_found", message: "Not found" },
      });
    };

    const logged = await runCli("activity:log", [
      "--email",
      EMAIL_ID,
      "--action",
      "brex.upload_invoice",
      "--status",
      "succeeded",
      "--summary",
      "Uploaded Acme Corp invoice #412 to Brex",
      "--ref-system",
      "brex",
      "--ref-id",
      "inv_412",
      "--ref-url",
      "https://dashboard.brex.com/invoices/inv_412",
      "--idempotency-key",
      "brex.upload_invoice:v1",
      "--json",
    ]);
    expect(logged.exitCode).toBe(0);
    expect(JSON.parse(logged.stdout)).toMatchObject({
      updated: false,
      activity: { id: ACTIVITY_ID, status: "succeeded" },
    });

    const updated = await runCli("activity:update", [
      ACTIVITY_ID,
      "--thread",
      THREAD_ID,
      "--summary",
      "Verified in Brex",
    ]);
    expect(updated.exitCode).toBe(0);
    expect(updated.stdout).toContain("rev 2");

    const timeline = await runCli("activity:timeline", [THREAD_ID]);
    expect(timeline.exitCode).toBe(0);
    expect(timeline.stdout).toContain("brex.upload_invoice");
    expect(timeline.stdout).toContain("Ashley Invoice Bot");

    const agents = await runCli("activity:agents", []);
    expect(agents.exitCode).toBe(0);
    expect(agents.stdout).toContain("Ashley Invoice Bot");
    expect(agents.stdout).toContain("threads=4");
    expect(agents.stdout).toContain("ok=3 fail=1");
  });

  it("includes thread activity on emails get --with-activity and fails loudly on 403 grant_forbidden", async () => {
    responder = (call) => {
      if (call.url.pathname === `/v1/emails/${EMAIL_ID}`) {
        return jsonResponse(200, {
          success: true,
          data: {
            id: EMAIL_ID,
            thread_id: THREAD_ID,
            subject: "Invoice #412",
            sender: "billing@acme.test",
            recipient: "ashley@company.test",
            received_at: "2026-12-04T19:00:00.000Z",
          },
        });
      }
      if (call.url.pathname === `/v1/threads/${THREAD_ID}/timeline`) {
        return jsonResponse(200, {
          success: true,
          data: {
            thread_id: THREAD_ID,
            items: [sampleActivity],
            next_cursor: null,
          },
        });
      }
      return jsonResponse(404, {
        success: false,
        error: { code: "not_found" },
      });
    };

    const withAct = await runCli("emails:get", [
      "--id",
      EMAIL_ID,
      "--with-activity",
    ]);
    expect(withAct.exitCode).toBe(0);
    const parsed = JSON.parse(withAct.stdout) as {
      id: string;
      activities: Array<{ action: string; status: string }>;
    };
    expect(parsed.id).toBe(EMAIL_ID);
    expect(parsed.activities).toHaveLength(1);
    expect(parsed.activities[0]?.action).toBe("brex.upload_invoice");

    // With --json, preserve the { success: true, data: { ...detail, activities } } envelope
    const withActJson = await runCli("emails:get", [
      "--id",
      EMAIL_ID,
      "--with-activity",
      "--json",
    ]);
    expect(withActJson.exitCode).toBe(0);
    const parsedJson = JSON.parse(withActJson.stdout) as {
      success: boolean;
      data: {
        id: string;
        activities: Array<{ action: string; status: string }>;
      };
    };
    expect(parsedJson.success).toBe(true);
    expect(parsedJson.data.id).toBe(EMAIL_ID);
    expect(parsedJson.data.activities).toHaveLength(1);
    expect(parsedJson.data.activities[0]?.action).toBe("brex.upload_invoice");

    // Missing mail.activity:read must fail loudly and preserve server error.code in --json
    responder = (call) => {
      if (call.url.pathname === `/v1/emails/${EMAIL_ID}`) {
        return jsonResponse(200, {
          success: true,
          data: {
            id: EMAIL_ID,
            thread_id: THREAD_ID,
            subject: "Invoice #412",
            sender: "billing@acme.test",
            recipient: "ashley@company.test",
            received_at: "2026-12-04T19:00:00.000Z",
          },
        });
      }
      return jsonResponse(403, {
        success: false,
        error: {
          code: "grant_forbidden",
          message: "Missing mail.activity:read.",
        },
      });
    };
    const forbidden = await runCli("emails:get", [
      "--id",
      EMAIL_ID,
      "--with-activity",
    ]);
    expect(forbidden.exitCode).toBe(1);
    expect(forbidden.stderr).toContain("mail.activity:read");

    const forbiddenJson = await runCli("emails:get", [
      "--id",
      EMAIL_ID,
      "--with-activity",
      "--json",
    ]);
    expect(forbiddenJson.exitCode).toBe(1);
    expect(JSON.parse(forbiddenJson.stdout)).toMatchObject({
      error: { code: "grant_forbidden" },
    });
  });

  it("rejects ancestor symlinks, primitive-connect --out overwrites, and keeps skill --out / --check consistent", async () => {
    const outsideDir = join(tempHome, "outside-target");
    mkdirSync(outsideDir, { recursive: true });
    const symlinkParent = join(tempHome, "linked-skills");
    symlinkSync(outsideDir, symlinkParent);

    expect(() =>
      installSkillToTarget(
        {
          target: "custom",
          directory: join(symlinkParent, "primitive"),
          filePath: join(symlinkParent, "primitive", "SKILL.md"),
          metaPath: join(symlinkParent, "primitive", ".primitive-skill.json"),
          boundary: tempHome,
        },
        {
          name: "primitive",
          version: "1",
          etag: "etag_symlink_test",
          apiBaseUrl: "https://api.example.test/v1",
          orgId: "org_1",
          authMethod: "api_key",
          markdown: "# Should not write\n",
        },
      ),
    ).toThrow(/symbolic link/i);

    expect(() =>
      resolveSkillTargets({
        out: join(tempHome, "primitive-connect"),
      }),
    ).toThrow(/primitive-connect/i);

    const outDir = join(tempHome, "skill-out-dir");
    responder = () =>
      jsonResponse(
        200,
        {
          success: true,
          data: {
            name: "primitive",
            version: "1",
            etag: "etag_out_v1",
            generated_at: "2026-12-04T20:00:00.000Z",
            org_id: "org_1",
            auth_method: "api_key",
            credential_kind: "org_key",
            policy: {
              require_agent_access_reason: "off",
              applies_to_caller: true,
            },
            capabilities: {
              can: ["Read mail"],
              cannot: [],
              mail_scope: "All mail",
            },
            modules: ["core_mail"],
            markdown: "# Tailored Skill\n",
          },
        },
        { etag: '"etag_out_v1"' },
      );

    const writeOut = await runCli("skill", ["--out", outDir, "--json"]);
    expect(writeOut.exitCode).toBe(0);

    const checkFresh = await runCli("skill", [
      "--check",
      "--out",
      outDir,
      "--json",
    ]);
    expect(checkFresh.exitCode).toBe(0);
    expect(JSON.parse(checkFresh.stdout)).toMatchObject({ state: "fresh" });

    // Locally edited file must report stale rather than missing
    writeFileSync(join(outDir, "SKILL.md"), "# Edited locally\n", "utf8");
    const checkDrifted = await runCli("skill", [
      "--check",
      "--out",
      outDir,
      "--json",
    ]);
    expect(checkDrifted.exitCode).toBe(2);
    expect(JSON.parse(checkDrifted.stdout)).toMatchObject({
      state: "stale",
      targets: [{ state: "stale" }],
    });

    // --target without --check on `primitive skill` fails with exit 2
    const badTarget = await runCli("skill", ["--target", "claude"]);
    expect(badTarget.exitCode).toBe(2);
  });

  it("hardens --reason extraction against option-value lookalikes, CRLF, non-ASCII, and conflicting update flags", async () => {
    // Declared option flag values must not be stolen as --reason
    const extracted = extractActivityContextFlags(
      ["--subject", "--reason=keep-me", "--reason", "Real reason"],
      {
        extractReason: true,
        extractRunId: true,
        declaredFlags: { subject: { type: "option" } },
      },
    );
    expect(extracted.reason).toBe("Real reason");
    expect(extracted.argv).toEqual(["--subject", "--reason=keep-me"]);

    // Missing value followed by --json or -- must fail with exit 2
    expect(() =>
      extractActivityContextFlags(["--reason", "--json"], {
        extractReason: true,
        extractRunId: true,
      }),
    ).toThrow(/expects a value/i);
    expect(() =>
      extractActivityContextFlags(["--reason", "--", "pos"], {
        extractReason: true,
        extractRunId: true,
      }),
    ).toThrow(/expects a value/i);

    // CRLF and non-ASCII Unicode must be rejected
    expect(() => validateActivityReason("line1\r\nX-Injected: 1")).toThrow(
      /newline/i,
    );
    expect(() => validateActivityReason("Invoice \u2019 check")).toThrow(
      /printable ASCII/i,
    );

    // Conflicting clear + set flags on activity update fail with exit 2
    const conflict = await runCli("activity:update", [
      ACTIVITY_ID,
      "--thread",
      THREAD_ID,
      "--clear-detail",
      "--detail",
      "conflict",
    ]);
    expect(conflict.exitCode).toBe(2);

    // Explicit empty strings on activity log flags fail validation with exit 2
    for (const badArgs of [
      ["--thread", THREAD_ID, "--summary", "ok", "--action", ""],
      ["--thread", THREAD_ID, "--summary", "ok", "--idempotency-key", ""],
      ["--thread", THREAD_ID, "--summary", "ok", "--run-id", ""],
      ["--thread", THREAD_ID, "--summary", "ok", "--trace-url", ""],
      ["--thread", THREAD_ID, "--summary", "ok", "--data", ""],
    ]) {
      const emptyRes = await runCli("activity:log", badArgs);
      expect(emptyRes.exitCode, badArgs.join(" ")).toBe(2);
    }

    // Raw generated mail-activity command names must not duplicate the hand-rolled activity topic
    for (const rawId of [
      "activity:create-email-activity",
      "activity:create-thread-activity",
      "activity:get-thread-timeline",
      "activity:list-mail-activity-actors",
      "activity:list-org-mail-activity",
      "activity:update-thread-activity",
    ]) {
      expect(COMMANDS[rawId], rawId).toBeUndefined();
    }
  });

  it("supports --if-absent, --claim-ttl, --clear-claim-ttl, --if-revision, and surfaces 409 conflict details", async () => {
    const missingKey = await runCli("activity:log", [
      "--thread",
      THREAD_ID,
      "--summary",
      "Claim without key",
      "--if-absent",
    ]);
    expect(missingKey.exitCode).toBe(2);

    const conflictingTtl = await runCli("activity:update", [
      ACTIVITY_ID,
      "--thread",
      THREAD_ID,
      "--claim-ttl",
      "300",
      "--clear-claim-ttl",
    ]);
    expect(conflictingTtl.exitCode).toBe(2);

    responder = (call) => {
      if (call.method === "POST") {
        return jsonResponse(409, {
          success: false,
          error: {
            code: "conflict",
            message:
              "An activity with this idempotency_key already exists on this thread.",
            details: {
              reason: "already_exists",
              activity: {
                id: ACTIVITY_ID,
                status: "started",
                revision: 2,
                started_at: "2026-12-05T10:00:00.000Z",
                claim_expires_at: "2026-12-05T10:05:00.000Z",
              },
            },
          },
        });
      }
      return jsonResponse(200, {
        success: true,
        data: {
          activity: {
            id: ACTIVITY_ID,
            thread_id: THREAD_ID,
            email_id: null,
            actor: {
              kind: "api_key",
              id: "key_1",
              label: "Worker",
              delegated_from_user_id: null,
            },
            kind: "action",
            action: "brex.upload_invoice",
            status: "succeeded",
            summary: "Done",
            detail: null,
            data: {},
            external_ref: null,
            trace_url: null,
            run_id: null,
            idempotency_key: "brex.upload_invoice:1",
            visibility: "thread",
            revision: 3,
            status_history: [],
            started_at: "2026-12-05T10:00:00.000Z",
            completed_at: "2026-12-05T10:01:00.000Z",
            claim_expires_at: null,
            created_at: "2026-12-05T10:00:00.000Z",
            updated_at: "2026-12-05T10:01:00.000Z",
            occurred_at: "2026-12-05T10:00:00.000Z",
          },
        },
      });
    };

    const claimConflict = await runCli("activity:log", [
      "--thread",
      THREAD_ID,
      "--status",
      "started",
      "--summary",
      "Claiming invoice",
      "--idempotency-key",
      "brex.upload_invoice:1",
      "--if-absent",
      "--claim-ttl",
      "300",
    ]);
    expect(claimConflict.exitCode).toBe(1);
    expect(claimConflict.stderr).toContain(`Existing activity ${ACTIVITY_ID}`);
    expect(claimConflict.stderr).toContain("[started] rev 2");
    expect(claimConflict.stderr).toContain(
      "claim expires 2026-12-05T10:05:00.000Z",
    );
    expect(JSON.parse(fetchCalls[0]?.body ?? "{}")).toMatchObject({
      idempotency_key: "brex.upload_invoice:1",
      if_absent: true,
      claim_ttl_seconds: 300,
    });

    const updated = await runCli("activity:update", [
      ACTIVITY_ID,
      "--thread",
      THREAD_ID,
      "--status",
      "succeeded",
      "--if-revision",
      "2",
      "--clear-claim-ttl",
      "--json",
    ]);
    expect(updated.exitCode).toBe(0);
    expect(JSON.parse(fetchCalls[1]?.body ?? "{}")).toMatchObject({
      status: "succeeded",
      if_revision: 2,
      claim_ttl_seconds: null,
    });
  });
});
