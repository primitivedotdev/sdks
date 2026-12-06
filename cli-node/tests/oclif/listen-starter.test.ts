import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  listenStarterFiles,
  writeListenStarter,
} from "../../src/oclif/listen-starter.js";

const dirs: string[] = [];
function scaffold() {
  const parent = mkdtempSync(join(tmpdir(), "primitive-starter-"));
  dirs.push(parent);
  const outDir = join(parent, "receiver");
  writeListenStarter({ outDir });
  return outDir;
}
function accept(
  dir: string,
  body: string,
  eventId: string = randomUUID(),
  eventType = "email.received",
) {
  return spawnSync("python3", [join(dir, "accept_event.py")], {
    input: body,
    encoding: "utf8",
    timeout: 10_000,
    env: {
      ...process.env,
      PRIMITIVE_EVENT_ID: eventId,
      PRIMITIVE_EVENT_TYPE: eventType,
      PRIMITIVE_DELIVERY_ID: randomUUID(),
      PYTHONDONTWRITEBYTECODE: "1",
    },
  });
}
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe("Python local receiver starter", () => {
  it("commits full email and related bodies, deduplicates stable IDs across restarts, and keeps state private", () => {
    const dir = scaffold();
    const id = randomUUID();
    const body = '{ "event": "email.received", "email": {"text":"héllo"} }\n';
    expect(accept(dir, body, id).status).toBe(0);
    expect(accept(dir, '{"later_attempt":true}', id).status).toBe(0);
    expect(
      accept(
        dir,
        '{"interaction":{"id":"abc"}}',
        randomUUID(),
        "interaction.ack.received",
      ).status,
    ).toBe(0);
    const inspected = spawnSync(
      "python3",
      [
        "-c",
        "import sqlite3,json,sys; d=sqlite3.connect(sys.argv[1]); print(json.dumps([(r[0],r[1],r[2].decode(),r[3]) for r in d.execute('SELECT event_id,event_type,body,processed_at FROM events ORDER BY rowid')]))",
        join(dir, ".primitive-inbox/events.sqlite3"),
      ],
      { encoding: "utf8" },
    );
    expect(inspected.status).toBe(0);
    const rows = JSON.parse(inspected.stdout) as unknown[][];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual([id, "email.received", body, null]);
    expect(rows[1]?.[1]).toBe("interaction.ack.received");
    expect(statSync(join(dir, ".primitive-inbox")).mode & 0o777).toBe(0o700);
    expect(
      statSync(join(dir, ".primitive-inbox/events.sqlite3")).mode & 0o777,
    ).toBe(0o600);
  });
  it("returns nonzero on persistence failure without leaking input", () => {
    const dir = scaffold();
    writeFileSync(join(dir, ".primitive-inbox"), "blocked");
    const result = accept(dir, '{"secret":"do-not-print"}');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("not durably accepted");
    expect(result.stderr).not.toContain("do-not-print");
  });
  it("rejects malformed input and does not overwrite existing directories", () => {
    const dir = scaffold();
    const original = readFileSync(join(dir, "accept_event.py"), "utf8");
    expect(() => writeListenStarter({ outDir: dir })).toThrow();
    expect(readFileSync(join(dir, "accept_event.py"), "utf8")).toBe(original);
    expect(accept(dir, "not json").status).toBe(1);
    expect(accept(dir, "{}", "invalid-uuid").status).toBe(1);
  });
  it("emits syntactically valid standalone Python and documents the exact command", () => {
    const dir = scaffold();
    const result = spawnSync(
      "python3",
      [
        "-c",
        "import ast,pathlib,sys; [ast.parse(p.read_text()) for p in pathlib.Path(sys.argv[1]).glob('*.py')]",
        dir,
      ],
      { encoding: "utf8" },
    );
    expect(result.status).toBe(0);
    expect(listenStarterFiles()["README.md"]).toContain(
      "primitive listen --subscription my-agent --exec 'python3 accept_event.py'",
    );
    expect(listenStarterFiles()[".gitignore"]).toContain(".primitive-inbox/");
  });

  it("keeps failed processing pending and resumes it in a new worker process", () => {
    const dir = scaffold();
    const eventId = randomUUID();
    expect(
      accept(
        dir,
        '{"interaction":{"id":"example"}}',
        eventId,
        "interaction.ack.received",
      ).status,
    ).toBe(0);
    // Exercise the actual generated processor's transaction/lock boundary with an
    // application handler (no external Python packages required).
    const program = `import sys
sys.path.insert(0,sys.argv[1])
import process_events
phase=sys.argv[2]
def handle(*args):
    if phase=='fail': raise RuntimeError('application unavailable')
process_events.process_event=handle
sys.argv=['process_events.py','--once']
process_events.main()
`;
    const failed = spawnSync("python3", ["-c", program, dir, "fail"], {
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(failed.status).toBe(1);
    const state = () =>
      spawnSync(
        "python3",
        [
          "-c",
          "import sqlite3,sys; d=sqlite3.connect(sys.argv[1]); print(d.execute('SELECT processed_at IS NOT NULL FROM events').fetchone()[0])",
          join(dir, ".primitive-inbox/events.sqlite3"),
        ],
        { encoding: "utf8" },
      ).stdout.trim();
    expect(state()).toBe("0");
    const resumed = spawnSync("python3", ["-c", program, dir, "succeed"], {
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(resumed.status).toBe(0);
    expect(state()).toBe("1");
  });

  it("uses the default API origin or an explicit custom origin and rejects invalid overrides and keys", () => {
    const dir = scaffold();
    const program = `import sys,os
sys.path.insert(0,sys.argv[1])
import process_events
os.environ.pop('PRIMITIVE_API_BASE_URL',None)
assert process_events.api_base_url()=='https://api.primitive.dev/v1'
os.environ['PRIMITIVE_API_BASE_URL']='  https://custom.example.test/v1/  '
assert process_events.api_base_url()=='https://custom.example.test/v1'
for bad in [
    '   ',
    'file:///etc/passwd',
    'ftp://example.test/v1',
    'https://:8080/v1',
    'https://api.primitive.dev/v1?foo=bar',
    'https://api.primitive.dev/v1#frag',
]:
    os.environ['PRIMITIVE_API_BASE_URL']=bad
    try: process_events.api_base_url()
    except ValueError: pass
    else: raise AssertionError(f'expected ValueError for {bad!r}')

os.environ.pop('PRIMITIVE_API_KEY',None)
for bad_key in [None, '', '   ', 'prim_secret\\nX-Injected: 1', 'prim_secret\\r\\n']:
    if bad_key is None:
        os.environ.pop('PRIMITIVE_API_KEY',None)
    else:
        os.environ['PRIMITIVE_API_KEY']=bad_key
    try: process_events.api_key()
    except ValueError as err:
        assert 'prim_secret' not in str(err)
    else:
        raise AssertionError(f'expected ValueError for key {bad_key!r}')
os.environ['PRIMITIVE_API_KEY']='  prim_valid_key  '
assert process_events.api_key()=='prim_valid_key'
`;
    const result = spawnSync("python3", ["-c", program, dir], {
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(result.status, result.stderr).toBe(0);
  });

  it("loads conversation, sends opt-in reply, skips non-email events, rejects redirects and bad payloads", async () => {
    const dir = scaffold();
    const seen: Array<{
      method: string;
      url: string;
      auth: string | undefined;
      accept: string | undefined;
      contentType: string | undefined;
      idempotencyKey: string | undefined;
      userAgent: string | undefined;
      body: string;
    }> = [];
    let nextMode: "ok" | "error_json" | "redirect" | "non_object" = "ok";

    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        seen.push({
          method: req.method ?? "",
          url: req.url ?? "",
          auth: req.headers.authorization,
          accept: req.headers.accept,
          contentType: req.headers["content-type"],
          idempotencyKey: req.headers["idempotency-key"] as string | undefined,
          userAgent: req.headers["user-agent"],
          body,
        });
        const mode = nextMode;
        nextMode = "ok";
        if (mode === "error_json") {
          res.writeHead(503, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              success: false,
              error: { code: "service_unavailable", message: "try again" },
            }),
          );
          return;
        }
        if (mode === "redirect") {
          res.writeHead(302, { location: "/v1/should-not-be-followed" });
          res.end();
          return;
        }
        if (mode === "non_object") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify(["unexpected", "array"]));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ success: true, data: { messages: [] } }));
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });

    try {
      const { port } = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${port}/v1`;
      const runProcessor = (extraArgs: string[]) =>
        new Promise<{ status: number | null; stdout: string; stderr: string }>(
          (resolve, reject) => {
            const child = spawn(
              "python3",
              [join(dir, "process_events.py"), "--once", ...extraArgs],
              {
                env: {
                  ...process.env,
                  PRIMITIVE_API_KEY: "prim_test_key",
                  PRIMITIVE_API_BASE_URL: baseUrl,
                  PYTHONDONTWRITEBYTECODE: "1",
                },
              },
            );
            let stdout = "";
            let stderr = "";
            child.stdout.on("data", (chunk) => {
              stdout += String(chunk);
            });
            child.stderr.on("data", (chunk) => {
              stderr += String(chunk);
            });
            const timer = setTimeout(() => {
              child.kill("SIGKILL");
              reject(new Error("process_events.py timed out"));
            }, 10_000);
            child.on("error", (err) => {
              clearTimeout(timer);
              reject(err);
            });
            child.on("close", (status) => {
              clearTimeout(timer);
              resolve({ status, stdout, stderr });
            });
          },
        );
      const isProcessed = (eventId: string) =>
        spawnSync(
          "python3",
          [
            "-c",
            "import sqlite3,sys; d=sqlite3.connect(sys.argv[1]); print(d.execute('SELECT processed_at IS NOT NULL FROM events WHERE event_id=?',(sys.argv[2],)).fetchone()[0])",
            join(dir, ".primitive-inbox/events.sqlite3"),
            eventId,
          ],
          { encoding: "utf8" },
        ).stdout.trim();

      // 1. Default email.received (no --reply-text) makes 1 GET, 0 POST, marks processed
      const readOnlyEmailId = randomUUID();
      const readOnlyEventId = randomUUID();
      expect(
        accept(
          dir,
          JSON.stringify({
            event: "email.received",
            email: { id: readOnlyEmailId },
          }),
          readOnlyEventId,
          "email.received",
        ).status,
      ).toBe(0);
      const readOnly = await runProcessor([]);
      expect(readOnly.status, readOnly.stderr).toBe(0);
      expect(isProcessed(readOnlyEventId)).toBe("1");
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({
        method: "GET",
        url: `/v1/emails/${readOnlyEmailId}/conversation`,
        auth: "Bearer prim_test_key",
      });

      // 2. Real email.received with opt-in reply hits conversation GET + reply POST
      const emailId = randomUUID();
      const eventId = randomUUID();
      expect(
        accept(
          dir,
          JSON.stringify({
            event: "email.received",
            email: { id: emailId },
          }),
          eventId,
          "email.received",
        ).status,
      ).toBe(0);

      const ok = await runProcessor(["--reply-text", "Thanks"]);
      expect(ok.status, ok.stderr).toBe(0);
      expect(isProcessed(eventId)).toBe("1");
      expect(seen).toHaveLength(3);
      expect(seen[1]).toMatchObject({
        method: "GET",
        url: `/v1/emails/${emailId}/conversation`,
        auth: "Bearer prim_test_key",
        accept: "application/json",
        userAgent: "primitive-listener-starter",
      });
      expect(seen[2]).toMatchObject({
        method: "POST",
        url: `/v1/emails/${emailId}/reply`,
        auth: "Bearer prim_test_key",
        contentType: "application/json",
        idempotencyKey: `listener-reply-${eventId}`,
        userAgent: "primitive-listener-starter",
      });
      expect(JSON.parse(seen[2]?.body ?? "{}")).toEqual({
        body_text: "Thanks",
      });

      // 3. Non-email event makes zero HTTP calls and marks processed
      const otherEventId = randomUUID();
      expect(
        accept(
          dir,
          JSON.stringify({ interaction: { id: "abc" } }),
          otherEventId,
          "interaction.ack.received",
        ).status,
      ).toBe(0);
      const nonEmail = await runProcessor([]);
      expect(nonEmail.status, nonEmail.stderr).toBe(0);
      expect(isProcessed(otherEventId)).toBe("1");
      expect(seen).toHaveLength(3);

      // 4. Non-2xx JSON error surfaces code/message and leaves row pending
      const failEmailId = randomUUID();
      const failEventId = randomUUID();
      expect(
        accept(
          dir,
          JSON.stringify({
            event: "email.received",
            email: { id: failEmailId },
          }),
          failEventId,
          "email.received",
        ).status,
      ).toBe(0);
      nextMode = "error_json";
      const failed = await runProcessor([]);
      expect(failed.status).not.toBe(0);
      expect(failed.stderr).toContain("HTTP 503");
      expect(failed.stderr).toContain("service_unavailable");
      expect(failed.stderr).toContain("try again");
      expect(isProcessed(failEventId)).toBe("0");

      // 5. 3xx redirect is rejected without following and leaves row pending
      const countBeforeRedirect = seen.length;
      nextMode = "redirect";
      const redirected = await runProcessor([]);
      expect(redirected.status).not.toBe(0);
      expect(redirected.stderr).toContain("HTTP 302");
      expect(seen).toHaveLength(countBeforeRedirect + 1);
      expect(seen.some((r) => r.url.includes("should-not-be-followed"))).toBe(
        false,
      );
      expect(isProcessed(failEventId)).toBe("0");

      // 6. Non-object 200 JSON payload exits nonzero and leaves row pending
      nextMode = "non_object";
      const badJson = await runProcessor([]);
      expect(badJson.status).not.toBe(0);
      expect(badJson.stderr).toContain("Expected JSON object");
      expect(isProcessed(failEventId)).toBe("0");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
