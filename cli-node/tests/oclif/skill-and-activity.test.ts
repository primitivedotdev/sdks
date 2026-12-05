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
  PRIMITIVE_REASON_ENV,
  PRIMITIVE_REASON_HEADER,
  PRIMITIVE_RUN_ID_ENV,
  PRIMITIVE_RUN_ID_HEADER,
  validateActivityReason,
} from "../../src/oclif/activity-context.js";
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

    // Server updates ETag -> --check exits 2 (stale) without overwriting
    currentEtag = "bbbbbbbbbbbbbbbbbbbbbbbb";
    const staleCheck = await runCli("skill", [
      "--check",
      "--out",
      outDir,
      "--json",
    ]);
    expect(staleCheck.exitCode).toBe(2);
    expect(JSON.parse(staleCheck.stdout)).toMatchObject({ state: "stale" });
    expect(readFileSync(join(outDir, "SKILL.md"), "utf8")).toContain(
      "aaaaaaaaaaaaaaaaaaaaaaaa",
    );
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
      activity: Array<{ action: string; status: string }>;
    };
    expect(parsed.id).toBe(EMAIL_ID);
    expect(parsed.activity).toHaveLength(1);
    expect(parsed.activity[0]?.action).toBe("brex.upload_invoice");

    // Missing mail.activity:read must fail loudly instead of silently returning []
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
  });
});
