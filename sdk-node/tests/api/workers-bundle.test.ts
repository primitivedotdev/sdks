import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

// Regression guard for edge-style bundling of the edge-safe entries.
//
// The email-reply project scaffolded by `primitive functions init` bundles
// a handler that imports from "@primitivedotdev/sdk/api" with exactly these
// esbuild settings (see renderBuildMjs in the CLI's function-templates).
// Any top-level `import ... from "node:fs"` (or another Node builtin)
// anywhere in the entry's import graph fails that build with
// `Could not resolve "node:fs"`, which broke every scaffolded project
// out of the box. Bundling the source entries here catches the regression
// without needing a dist build or a scaffolded project.
function bundleForWorkers(entryPoint: string) {
  return build({
    bundle: true,
    conditions: ["worker", "browser"],
    entryPoints: [entryPoint],
    format: "esm",
    logLevel: "silent",
    platform: "browser",
    target: "es2022",
    write: false,
  });
}

function sourceEntry(relativePath: string): string {
  return fileURLToPath(new URL(relativePath, import.meta.url));
}

describe("edge-style bundling", () => {
  it("bundles the /api entry with zero errors", async () => {
    const result = await bundleForWorkers(
      sourceEntry("../../src/api/index.ts"),
    );
    expect(result.errors).toEqual([]);
    expect(result.outputFiles?.[0]?.text.length).toBeGreaterThan(0);
  });

  it("bundles the /payloads entry with zero errors", async () => {
    const result = await bundleForWorkers(
      sourceEntry("../../src/payloads/index.ts"),
    );
    expect(result.errors).toEqual([]);
    expect(result.outputFiles?.[0]?.text.length).toBeGreaterThan(0);
  });

  it("emits no static import of a node builtin in the /api bundle", async () => {
    const result = await bundleForWorkers(
      sourceEntry("../../src/api/index.ts"),
    );
    const text = result.outputFiles?.[0]?.text ?? "";
    // A static `import ... from "node:..."` would have failed the build
    // above already; this asserts the stronger property that the output
    // carries no top-level node: specifier at all.
    expect(text).not.toMatch(/^import .*"node:/m);
  });

  it("bundles /client without nodemailer or validator and runs forward() without Node Buffer", async () => {
    const result = await build({
      bundle: true,
      conditions: ["worker", "browser"],
      entryPoints: [sourceEntry("../../src/client/index.ts")],
      format: "cjs",
      logLevel: "silent",
      platform: "browser",
      target: "es2022",
      write: false,
    });
    expect(result.errors).toEqual([]);
    const code = result.outputFiles?.[0]?.text ?? "";
    expect(code).not.toContain("nodemailer");
    expect(code).not.toContain("addressparser");

    const mod = { exports: {} as Record<string, unknown> };
    const capturedPaths: string[] = [];
    const fakeFetch = async (input: RequestInfo | URL) => {
      const req = input as Request;
      capturedPaths.push(new URL(req.url).pathname);
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            id: "sent-worker-1",
            status: "queued",
            from: "support@example.com",
            queue_id: null,
            accepted: ["ops@example.com"],
            rejected: [],
            client_idempotency_key: "k",
            request_id: "r",
            content_hash: "h",
            idempotent_replay: false,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const sandbox = {
      AbortController,
      AbortSignal,
      Buffer: undefined,
      Headers,
      Request,
      Response,
      TextDecoder,
      TextEncoder,
      URL,
      URLSearchParams,
      clearTimeout,
      console,
      crypto: globalThis.crypto,
      exports: mod.exports,
      fetch: fakeFetch,
      module: mod,
      setTimeout,
    };
    vm.runInNewContext(code, sandbox);
    const PrimitiveClientCtor = mod.exports.PrimitiveClient as new (opts: {
      apiKey: string;
      apiBaseUrl: string;
      fetch: typeof fakeFetch;
    }) => {
      forward: (
        id: string,
        input: { to: string; text?: string },
      ) => Promise<{ id: string }>;
    };
    const client = new PrimitiveClientCtor({
      apiKey: "prim_worker",
      apiBaseUrl: "https://api.example.test/v1",
      fetch: fakeFetch,
    });
    const res = await client.forward("00000000-0000-0000-0000-000000000001", {
      to: '"Team <US>" <ops@example.com>',
      text: "From Worker",
    });
    expect(res.id).toBe("sent-worker-1");
    expect(capturedPaths).toEqual([
      "/v1/emails/00000000-0000-0000-0000-000000000001/forward",
    ]);
  });
});
