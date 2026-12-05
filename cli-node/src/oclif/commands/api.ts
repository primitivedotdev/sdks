import { readFileSync } from "node:fs";
import { Args, Command, Errors, Flags } from "@oclif/core";
import {
  cliActivityHeadersFromEnv,
  PRIMITIVE_REASON_HEADER,
  PRIMITIVE_RUN_ID_HEADER,
  validateActivityReason,
  validateActivityRunId,
} from "../activity-context.js";
import {
  createAuthenticatedCliApiClient,
  mergeHeadersCaseInsensitive,
} from "../api-client.js";
import {
  agentPassErrorHint,
  extractErrorCode,
  extractErrorPayload,
} from "../api-command.js";
import { parseHeaderAssignment } from "../cli-config.js";

export function parseApiHeaderFlag(raw: string): [string, string] {
  const colonIdx = raw.indexOf(":");
  const eqIdx = raw.indexOf("=");
  if (colonIdx > 0 && (eqIdx === -1 || colonIdx < eqIdx)) {
    const name = raw.slice(0, colonIdx).trim();
    const value = raw.slice(colonIdx + 1).trim();
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) {
      throw new Errors.CLIError(
        `Invalid header name "${name}" in -H "${raw}".`,
        { exit: 2 },
      );
    }
    return [name, value];
  }
  return parseHeaderAssignment(raw);
}

const BLOCKED_CUSTOM_HEADERS = new Set([
  "authorization",
  "cookie",
  "host",
  "proxy-authorization",
]);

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
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("//")) {
    throw new Errors.CLIError(
      "Pass a relative API path like /emails or /drafts, not a full URL.",
      { exit: 1 },
    );
  }
  const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  let relative = withSlash;
  if (/^\/v1(?:$|[/?#])/.test(withSlash)) {
    const rest = withSlash.slice(3);
    relative =
      rest === "" || rest.startsWith("?") || rest.startsWith("#")
        ? `/${rest}`
        : rest;
  }
  // Reject dot-segment traversal (raw or percent-encoded) so requests cannot escape /v1.
  const pathOnly = relative.split(/[?#]/, 1)[0] ?? "";
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathOnly);
  } catch {
    throw new Errors.CLIError("API path contains invalid percent-encoding.", {
      exit: 1,
    });
  }
  const segments = decodedPath.split("/");
  if (segments.includes("..") || segments.includes(".")) {
    throw new Errors.CLIError(
      "API path must not contain relative dot segments (. or ..).",
      { exit: 1 },
    );
  }
  const resolved = new URL(`/v1${relative}`, "https://primitive.invalid");
  if (
    resolved.origin !== "https://primitive.invalid" ||
    (resolved.pathname !== "/v1" && !resolved.pathname.startsWith("/v1/"))
  ) {
    throw new Errors.CLIError("API path must stay within /v1.", { exit: 1 });
  }
  return relative;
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
    query: Flags.string({
      char: "q",
      description:
        "Query parameter as key=value (repeatable; safely URL-encoded)",
      multiple: true,
    }),
    reason: Flags.string({
      description:
        "Short explanation sent as X-Primitive-Reason (also reads PRIMITIVE_REASON)",
    }),
    "run-id": Flags.string({
      description:
        "Correlation ID sent as X-Primitive-Run-Id (also reads PRIMITIVE_RUN_ID)",
    }),
    "idempotency-key": Flags.string({
      description: "Idempotency-Key header for safe retries",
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

    if (flags.data !== undefined && (method === "GET" || method === "HEAD")) {
      throw new Errors.CLIError(
        `Request body (-d/--data) cannot be used with HTTP ${method}.`,
        { exit: 1 },
      );
    }

    const envActivityHeaders = cliActivityHeadersFromEnv();
    const explicitFlagsHeaders: Record<string, string> = {};
    if (flags.reason !== undefined) {
      explicitFlagsHeaders[PRIMITIVE_REASON_HEADER] = validateActivityReason(
        flags.reason,
        "--reason",
      );
    }
    if (flags["run-id"] !== undefined) {
      explicitFlagsHeaders[PRIMITIVE_RUN_ID_HEADER] = validateActivityRunId(
        flags["run-id"],
        "--run-id",
      );
    }
    if (flags["idempotency-key"] !== undefined) {
      const key = flags["idempotency-key"].trim();
      if (!key || key.length > 255 || !/^[\x21-\x7e]+$/.test(key)) {
        throw new Errors.CLIError(
          "--idempotency-key must be 1 to 255 printable ASCII characters without spaces.",
          { exit: 2 },
        );
      }
      explicitFlagsHeaders["Idempotency-Key"] = key;
    }
    const headers: Record<string, string> =
      mergeHeadersCaseInsensitive(
        { accept: "application/json" },
        authenticated.auth.agentPass || authenticated.auth.connectedAgent
          ? undefined
          : authenticated.requestConfig.headers,
        envActivityHeaders,
        explicitFlagsHeaders,
      ) ?? {};
    for (const rawHeader of flags.header ?? []) {
      const [name, value] = parseApiHeaderFlag(rawHeader);
      const lower = name.toLowerCase();
      if (BLOCKED_CUSTOM_HEADERS.has(lower)) {
        throw new Errors.CLIError(
          `${name} header is managed automatically and cannot be overridden with -H.`,
          { exit: 1 },
        );
      }
      for (const existingKey of Object.keys(headers)) {
        if (existingKey.toLowerCase() === lower) {
          delete headers[existingKey];
        }
      }
      headers[name] = value;
    }
    for (const existingKey of Object.keys(headers)) {
      if (existingKey.toLowerCase() === "authorization") {
        delete headers[existingKey];
      }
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

    const requestUrl = new URL(
      `${authenticated.auth.apiBaseUrl.replace(/\/+$/, "")}${path}`,
    );
    for (const rawQuery of flags.query ?? []) {
      const eqIdx = rawQuery.indexOf("=");
      if (eqIdx <= 0) {
        throw new Errors.CLIError(
          `Invalid --query value "${rawQuery}". Expected key=value.`,
          { exit: 2 },
        );
      }
      requestUrl.searchParams.append(
        rawQuery.slice(0, eqIdx),
        rawQuery.slice(eqIdx + 1),
      );
    }

    let response: Response;
    try {
      response = await authenticated.fetch(requestUrl.toString(), {
        method,
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(30_000),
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
    } else if (!response.ok && !flags.include) {
      this.log(`HTTP ${response.status} ${response.statusText}`.trim());
    }

    if (!response.ok) {
      if (
        !flags.json &&
        authenticated.auth.source === "agent-pass" &&
        authenticated.auth.agentPass &&
        (response.status === 401 || response.status === 403)
      ) {
        const errPayload = extractErrorPayload(
          parsedJson ?? { message: `HTTP ${response.status}` },
        );
        const code =
          extractErrorCode(errPayload) ??
          (response.status === 401 ? "unauthorized" : "grant_forbidden");
        const hint = agentPassErrorHint(authenticated.auth.agentPass, code);
        if (hint) process.stderr.write(`${hint}\n`);
      }
      process.exitCode = 1;
    }
  }
}
