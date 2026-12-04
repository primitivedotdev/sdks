import { readFileSync } from "node:fs";
import { Args, Command, Errors, Flags } from "@oclif/core";
import { createAuthenticatedCliApiClient } from "../api-client.js";
import { parseHeaderAssignment } from "../cli-config.js";

const ALLOWED_METHODS = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
]);

function normalizeApiPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new Errors.CLIError("API path must not be empty.", { exit: 1 });
  }
  if (/^https?:\/\//i.test(trimmed)) {
    throw new Errors.CLIError(
      "Pass a relative API path like /emails or /drafts, not a full URL.",
      { exit: 1 },
    );
  }
  const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  if (withSlash === "/v1") return "/";
  if (withSlash.startsWith("/v1/")) return withSlash.slice(3);
  return withSlash;
}

async function readDataPayload(raw: string): Promise<string> {
  if (raw === "@-") {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  if (raw.startsWith("@")) {
    const filePath = raw.slice(1);
    try {
      return readFileSync(filePath, "utf8");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Errors.CLIError(
        `Could not read request body from ${filePath}: ${detail}`,
        { exit: 1 },
      );
    }
  }
  return raw;
}

export default class ApiCommand extends Command {
  static summary = "Send an authenticated request to the Primitive REST API";

  static description =
    "Make an authenticated HTTP request against the Primitive v1 API using the active session Access Pass, PRIMITIVE_API_KEY, or saved OAuth login. Useful for exploring new or beta endpoints such as /drafts and /email-rules/:id/dry-run without manually passing bearer tokens.";

  static examples = [
    "<%= config.bin %> api GET /emails?limit=10",
    "<%= config.bin %> api GET /drafts",
    `<%= config.bin %> api POST /emails/11111111-1111-4111-8111-111111111111/drafts -d '{"body_text":"Thanks for sending this over."}'`,
  ];

  static args = {
    method: Args.string({
      description: "HTTP method (GET, POST, PUT, PATCH, DELETE, HEAD)",
      required: true,
    }),
    path: Args.string({
      description:
        "API path relative to /v1 (for example /emails, /drafts, or /v1/drafts)",
      required: true,
    }),
  };

  static flags = {
    data: Flags.string({
      char: "d",
      description:
        "Request body as a JSON string, @path/to/file.json, or @- to read from stdin",
    }),
    header: Flags.string({
      char: "H",
      description:
        "Additional request header as name=value (repeatable; Authorization is managed automatically)",
      multiple: true,
    }),
    "api-key": Flags.string({
      description: "Override the Primitive API key for this request",
      env: "PRIMITIVE_API_KEY",
    }),
    "api-base-url": Flags.string({
      description: "Override the API base URL",
      env: "PRIMITIVE_API_BASE_URL",
      hidden: true,
    }),
    include: Flags.boolean({
      char: "i",
      description: "Include HTTP status line before the response body",
    }),
    json: Flags.boolean({
      description:
        "Ensure stdout contains valid JSON (wraps non-JSON responses when needed)",
    }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ApiCommand);
    const method = args.method.trim().toUpperCase();
    if (!ALLOWED_METHODS.has(method)) {
      throw new Errors.CLIError(
        `Unsupported HTTP method "${args.method}". Use one of: ${[...ALLOWED_METHODS].join(", ")}.`,
        { exit: 1 },
      );
    }

    const path = normalizeApiPath(args.path);
    const authenticated = await createAuthenticatedCliApiClient({
      apiBaseUrl: flags["api-base-url"],
      apiKey: flags["api-key"],
      configDir: this.config.configDir,
    });
    if (!authenticated.auth.apiKey) {
      throw new Errors.CLIError(
        "No Primitive credential is active. Connect with `primitive connect <url>`, set PRIMITIVE_API_KEY, or run `primitive signin`.",
        { exit: 1 },
      );
    }

    const headers: Record<string, string> = {
      accept: "application/json",
      ...(authenticated.auth.agentPass || authenticated.auth.connectedAgent
        ? {}
        : (authenticated.requestConfig.headers ?? {})),
    };
    for (const rawHeader of flags.header ?? []) {
      const [name, value] = parseHeaderAssignment(rawHeader);
      headers[name] = value;
    }
    headers.authorization = `Bearer ${authenticated.auth.apiKey}`;

    let body: string | undefined;
    if (flags.data !== undefined) {
      body = await readDataPayload(flags.data);
      const hasContentType = Object.keys(headers).some(
        (key) => key.toLowerCase() === "content-type",
      );
      if (!hasContentType) {
        headers["content-type"] = "application/json";
      }
    }

    const url = `${authenticated.auth.apiBaseUrl.replace(/\/+$/, "")}${path}`;
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        ...(body !== undefined ? { body } : {}),
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Errors.CLIError(`API request failed: ${detail}`, { exit: 1 });
    }

    const rawBody = method === "HEAD" ? "" : await response.text();
    let parsedJson: unknown;
    let isJson = false;
    if (rawBody.trim().length > 0) {
      try {
        parsedJson = JSON.parse(rawBody);
        isJson = true;
      } catch {
        isJson = false;
      }
    }

    if (flags.include && !flags.json) {
      this.log(`HTTP ${response.status} ${response.statusText}`.trim());
    }

    if (isJson) {
      this.log(JSON.stringify(parsedJson, null, 2));
    } else if (flags.json) {
      this.log(
        JSON.stringify({
          status: response.status,
          body: rawBody,
        }),
      );
    } else if (rawBody.length > 0) {
      process.stdout.write(rawBody.endsWith("\n") ? rawBody : `${rawBody}\n`);
    }

    if (!response.ok) {
      process.exitCode = 1;
    }
  }
}
