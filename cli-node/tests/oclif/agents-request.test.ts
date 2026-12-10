import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "@oclif/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  AgentsRequestCommand,
  expandRequestedCapabilities,
  extractSecretCmdArgv,
  stateFilePath,
} from "../../src/oclif/commands/agents-request.js";
import {
  generateEnrollmentKeyPair,
  openEnrollmentSecret,
  sealEnrollmentSecret,
} from "../../src/oclif/enrollment-crypto.js";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeFakeConfig(configDir: string): Config {
  return {
    bin: "primitive",
    configDir,
    version: "3.0.0-test",
    runHook: async () => ({ successes: [], failures: [] }),
  } as unknown as Config;
}

afterEach(() => {
  process.exitCode = undefined;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("enrollment-crypto", () => {
  it("seals and opens a secret with X25519 + HKDF-SHA256 + AES-256-GCM", () => {
    const kp = generateEnrollmentKeyPair();
    const requestId = "11111111-1111-4111-8111-111111111111";
    const sealed = sealEnrollmentSecret(
      kp.publicKey,
      "prim_test_secret_abc123",
      requestId,
    );
    expect(sealed.algorithm).toBe("x25519-hkdf-sha256-aes256gcm");
    const opened = openEnrollmentSecret(
      kp.privateKey,
      kp.publicKey,
      sealed,
      requestId,
    );
    expect(opened).toBe("prim_test_secret_abc123");
  });

  it("rejects mismatched requestId AAD or wrong private key", () => {
    const kp1 = generateEnrollmentKeyPair();
    const kp2 = generateEnrollmentKeyPair();
    const requestId = "11111111-1111-4111-8111-111111111111";
    const sealed = sealEnrollmentSecret(
      kp1.publicKey,
      "prim_secret",
      requestId,
    );

    expect(() =>
      openEnrollmentSecret(
        kp1.privateKey,
        kp1.publicKey,
        sealed,
        "22222222-2222-4222-8222-222222222222",
      ),
    ).toThrow();

    expect(() =>
      openEnrollmentSecret(kp2.privateKey, kp2.publicKey, sealed, requestId),
    ).toThrow();
  });
});

describe("agents request helpers", () => {
  it("expands alert alias into triage,send and deduplicates", () => {
    const res = expandRequestedCapabilities(["triage", "alert", "reply"]);
    expect(res).toEqual({
      ok: true,
      capabilities: ["triage", "send", "reply"],
    });
  });

  it("rejects unknown capabilities", () => {
    const res = expandRequestedCapabilities(["admin"]);
    expect(res.ok).toBe(false);
  });

  it("extracts argv after -- for --secret-cmd", () => {
    expect(
      extractSecretCmdArgv([
        "--name",
        "Bot",
        "--secret-cmd",
        "--",
        "security",
        "add-generic-password",
        "-a",
        "bot",
      ]),
    ).toEqual(["security", "add-generic-password", "-a", "bot"]);
    expect(extractSecretCmdArgv(["--name", "Bot"])).toEqual([]);
  });
});

describe("AgentsRequestCommand end-to-end", () => {
  it("supports --no-wait followed by --resume --out with 0600 file and zero secret leak on stdout", async () => {
    const requestId = "33333333-3333-4333-8333-333333333333";
    const pollToken = "poll_token_1234567890abcdef";
    const mintedSecret = "prim_live_super_secret_token_999";
    let capturedPubkey = "";
    let capturedBody: Record<string, unknown> | null = null;
    let pollCount = 0;

    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = JSON.parse(
          Buffer.concat(chunks).toString("utf8") || "{}",
        ) as Record<string, unknown>;
        res.setHeader("content-type", "application/json");
        if (req.method === "POST" && req.url === "/v1/agent-requests") {
          capturedBody = body;
          capturedPubkey = String(body.requester_pubkey ?? "");
          res.statusCode = 201;
          res.end(
            JSON.stringify({
              success: true,
              data: {
                request_id: requestId,
                verification_code: "ABCD-EFGH",
                approval_url: `https://on.primitive.dev/approve/agent?request=${requestId}`,
                poll_token: pollToken,
                expires_at: "2026-12-07T00:00:00Z",
                poll_interval_seconds: 1,
              },
            }),
          );
          return;
        }
        if (req.method === "POST" && req.url === "/v1/agent-requests/poll") {
          pollCount += 1;
          res.statusCode = 200;
          if (pollCount === 1) {
            res.end(
              JSON.stringify({
                success: true,
                data: { status: "pending" },
              }),
            );
            return;
          }
          const sealed = sealEnrollmentSecret(
            capturedPubkey,
            mintedSecret,
            requestId,
          );
          res.end(
            JSON.stringify({
              success: true,
              data: {
                status: "approved",
                agent_id: "44444444-4444-4444-8444-444444444444",
                key_id: "55555555-5555-4555-8555-555555555555",
                key_prefix: "prim_liv",
                rule_id: "66666666-6666-4666-8666-666666666666",
                sealed_secret: sealed,
              },
            }),
          );
          return;
        }
        res.statusCode = 404;
        res.end(JSON.stringify({ success: false }));
      });
    });

    await new Promise<void>((resolvePromise) => {
      server.listen(0, "127.0.0.1", () => resolvePromise());
    });
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}/v1`;

    try {
      const configDir = makeTempDir("prim-req-cfg-");
      const outDir = makeTempDir("prim-req-out-");
      const outFile = join(outDir, "dd_watcher.key");

      // Step 1: --no-wait
      const createLogs: string[] = [];
      const createCmd = new AgentsRequestCommand(
        [
          "--api-base-url",
          baseUrl,
          "--name",
          "Datadawg Watcher",
          "--address",
          "dd_watcher@example.com",
          "--read-rule",
          "Datadog On-Call page emails",
          "--send-to",
          "alice@example.com,bob@example.com",
          "--can",
          "triage,alert,reply",
          "--why",
          "Triage Datadog pages",
          "--no-wait",
          "--json",
        ],
        makeFakeConfig(configDir),
      );
      createCmd.log = (msg?: string) => {
        if (msg !== undefined) createLogs.push(msg);
      };
      await createCmd.run();

      expect(capturedBody).toMatchObject({
        name: "Datadawg Watcher",
        address: "dd_watcher@example.com",
        read_rule_description: "Datadog On-Call page emails",
        allowed_recipients: ["alice@example.com", "bob@example.com"],
        capabilities: ["triage", "send", "reply"],
        why: "Triage Datadog pages",
      });
      const savedPath = stateFilePath(configDir, requestId);
      expect(existsSync(savedPath)).toBe(true);
      expect(statSync(savedPath).mode & 0o777).toBe(0o600);

      const createdJson = JSON.parse(createLogs.join("\n")) as Record<
        string,
        unknown
      >;
      expect(createdJson.request_id).toBe(requestId);
      expect(createdJson.verification_code).toBe("ABCD-EFGH");

      // Step 2: --resume with --out
      const resumeLogs: string[] = [];
      const resumeCmd = new AgentsRequestCommand(
        ["--resume", requestId, "--out", outFile, "--json"],
        makeFakeConfig(configDir),
      );
      resumeCmd.log = (msg?: string) => {
        if (msg !== undefined) resumeLogs.push(msg);
      };
      await resumeCmd.run();

      expect(pollCount).toBe(2);
      expect(readFileSync(outFile, "utf8")).toBe(`${mintedSecret}\n`);
      expect(statSync(outFile).mode & 0o777).toBe(0o600);
      // Saved ephemeral private key must be deleted after pickup.
      expect(existsSync(savedPath)).toBe(false);
      // Plaintext secret must never appear in stdout JSON when --out is used.
      expect(resumeLogs.join("\n")).not.toContain(mintedSecret);
      const resumedJson = JSON.parse(resumeLogs.join("\n")) as Record<
        string,
        unknown
      >;
      expect(resumedJson.status).toBe("approved");
      expect(resumedJson.secret_delivery).toBe("file");
    } finally {
      server.close();
    }
  });

  it("delivers secret on stdin to --secret-cmd -- <argv...>", async () => {
    const requestId = "77777777-7777-4777-8777-777777777777";
    const mintedSecret = "prim_live_piped_secret_456";
    let capturedPubkey = "";

    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = JSON.parse(
          Buffer.concat(chunks).toString("utf8") || "{}",
        ) as Record<string, unknown>;
        res.setHeader("content-type", "application/json");
        if (req.url === "/v1/agent-requests") {
          capturedPubkey = String(body.requester_pubkey ?? "");
          res.statusCode = 201;
          res.end(
            JSON.stringify({
              success: true,
              data: {
                request_id: requestId,
                verification_code: "WXYZ-1234",
                approval_url: `https://on.primitive.dev/approve/agent?request=${requestId}`,
                poll_token: "poll_token_secret_cmd_123456",
                expires_at: "2026-12-07T00:00:00Z",
                poll_interval_seconds: 1,
              },
            }),
          );
          return;
        }
        if (req.url === "/v1/agent-requests/poll") {
          const sealed = sealEnrollmentSecret(
            capturedPubkey,
            mintedSecret,
            requestId,
          );
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              success: true,
              data: {
                status: "approved",
                agent_id: "88888888-8888-4888-8888-888888888888",
                key_id: "99999999-9999-4999-8999-999999999999",
                key_prefix: "prim_liv",
                sealed_secret: sealed,
              },
            }),
          );
          return;
        }
        res.statusCode = 404;
        res.end();
      });
    });

    await new Promise<void>((resolvePromise) => {
      server.listen(0, "127.0.0.1", () => resolvePromise());
    });
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}/v1`;

    try {
      const configDir = makeTempDir("prim-cmd-cfg-");
      const outDir = makeTempDir("prim-cmd-out-");
      const capturedFile = join(outDir, "captured.txt");
      // Ensure tmp dir exists and is clean
      chmodSync(outDir, 0o700);

      // Step 1: --no-wait --json
      const createCmd = new AgentsRequestCommand(
        [
          "--api-base-url",
          baseUrl,
          "--name",
          "Secret Cmd Bot",
          "--can",
          "triage",
          "--why",
          "Test stdin delivery",
          "--no-wait",
          "--json",
        ],
        makeFakeConfig(configDir),
      );
      createCmd.log = () => {};
      await createCmd.run();

      // Step 2: --resume --secret-cmd --json -- <cmd...>
      // Child also prints noise to stdout to verify JSON output stays valid.
      const logs: string[] = [];
      const cmd = new AgentsRequestCommand(
        [
          "--resume",
          requestId,
          "--secret-cmd",
          "--json",
          "--",
          process.execPath,
          "-e",
          `const fs = require("node:fs"); fs.writeFileSync(process.argv[1], fs.readFileSync(0, "utf8")); process.stdout.write("child stdout noise\\n");`,
          capturedFile,
        ],
        makeFakeConfig(configDir),
      );
      cmd.log = (msg?: string) => {
        if (msg !== undefined) logs.push(msg);
      };
      await cmd.run();

      expect(readFileSync(capturedFile, "utf8")).toBe(mintedSecret);
      expect(logs.join("\n")).not.toContain(mintedSecret);
      expect(logs.join("\n")).not.toContain("child stdout noise");
      const out = JSON.parse(logs.join("\n")) as Record<string, unknown>;
      expect(out.secret_delivery).toBe("secret_cmd");
    } finally {
      server.close();
    }
  });

  it("refuses blocking --json wait without --no-wait or --resume, and refuses --resume without a sink", async () => {
    const configDir = makeTempDir("prim-err-cfg-");

    const blockingJson = new AgentsRequestCommand(
      [
        "--name",
        "Bot",
        "--can",
        "triage",
        "--why",
        "Test",
        "--print-secret",
        "--json",
      ],
      makeFakeConfig(configDir),
    );
    await expect(blockingJson.run()).rejects.toThrow(
      /--json cannot be combined with blocking approval wait/,
    );

    const resumeNoSink = new AgentsRequestCommand(
      ["--resume", "11111111-1111-4111-8111-111111111111"],
      makeFakeConfig(configDir),
    );
    await expect(resumeNoSink.run()).rejects.toThrow(
      /Choose where to store the approved API key/,
    );
  });
});
