import { Errors } from "@oclif/core";
import { isActivityHeaderError } from "./activity-context.js";
import {
  createAuthenticatedCliApiClient,
  mergeHeadersCaseInsensitive,
} from "./api-client.js";

export const ACTIVITY_KINDS = ["action", "note", "handoff"] as const;
export const ACTIVITY_STATUSES = [
  "started",
  "succeeded",
  "failed",
  "skipped",
  "needs_review",
] as const;
export const ACTIVITY_VISIBILITIES = ["thread", "actor_only"] as const;
export const ACTIVITY_OWNERSHIPS = [
  "human",
  "personal_agent",
  "org_key",
  "function",
  "app",
  "system",
] as const;
// Coarse actor split on the mail activity feeds: human is a person acting as
// themselves (human ownership and no agent identity), agent is everyone else.
export const ACTIVITY_ACTOR_TYPES = ["agent", "human"] as const;
export const TIMELINE_SOURCES = ["all", "primitive", "agent"] as const;

export type ActivityActor = {
  kind: string;
  id: string | null;
  label: string | null;
  ownership: string;
  owner_user_id: string | null;
  owner_label: string | null;
  agent_connection_id: string | null;
  agent_id?: string | null;
  oauth_client_id: string | null;
};

export type ActivityExternalRef = {
  system: string;
  id?: string;
  url?: string;
  label?: string;
};

export type ThreadActivityItem = {
  id: string;
  source: "agent";
  thread_id: string;
  email_id: string | null;
  sent_email_id: string | null;
  actor: ActivityActor;
  kind: "action" | "note" | "handoff";
  action: string;
  status: "started" | "succeeded" | "failed" | "skipped" | "needs_review";
  summary: string;
  detail: string | null;
  external_ref: ActivityExternalRef | null;
  data: Record<string, unknown>;
  run_id: string | null;
  trace_url: string | null;
  idempotency_key: string | null;
  visibility: "thread" | "actor_only";
  revision: number;
  status_history: Array<{
    status: string;
    summary: string;
    changed_at: string;
    actor_kind: string;
    actor_id: string | null;
    actor_label: string | null;
  }>;
  updated_by: {
    kind: string;
    id: string | null;
    label: string | null;
  } | null;
  started_at: string;
  completed_at: string | null;
  claim_expires_at?: string | null;
  created_at: string;
  updated_at: string;
  occurred_at: string;
  internals_redacted?: boolean;
};

export type MailActivityEventItem = {
  id: string;
  source: "primitive";
  thread_id: string | null;
  email_id: string | null;
  sent_email_id: string | null;
  mailbox_address: string | null;
  action: string;
  actor: ActivityActor;
  request_id: string | null;
  reason: string | null;
  run_id: string | null;
  metadata: Record<string, unknown>;
  occurred_at: string;
  internals_redacted?: boolean;
};

export type TimelineItem = ThreadActivityItem | MailActivityEventItem;

export type MailActivityActorRollup = {
  actor: ActivityActor;
  threads_touched: number;
  verified_events: number;
  work_total: number;
  work_succeeded: number;
  work_failed: number;
  work_needs_review: number;
  work_started: number;
  work_skipped: number;
  recent_actions: string[];
  first_active_at: string;
  last_active_at: string;
};

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ACTION_SLUG_RE = /^[a-z0-9][a-z0-9._:-]{0,127}$/;
export const IDEMPOTENCY_KEY_RE = /^[\x21-\x7e]{1,255}$/;

export function assertUuid(value: string, label: string): string {
  const trimmed = value.trim();
  if (!UUID_RE.test(trimmed)) {
    throw new Errors.CLIError(`${label} must be a valid UUID.`, { exit: 2 });
  }
  return trimmed.toLowerCase();
}

export function assertHttpUrl(value: string, label: string): string {
  const trimmed = value.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Errors.CLIError(`${label} must be a valid http(s) URL.`, {
      exit: 2,
    });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Errors.CLIError(`${label} must use https:// or http://.`, {
      exit: 2,
    });
  }
  if (trimmed.length > 2048) {
    throw new Errors.CLIError(`${label} must be at most 2048 characters.`, {
      exit: 2,
    });
  }
  return parsed.toString();
}

export function formatActorLabel(actor: ActivityActor): string {
  const base = actor.label || actor.kind;
  if (actor.ownership !== "human" && actor.owner_label) {
    return `${base} (${actor.ownership}, owner: ${actor.owner_label})`;
  }
  return `${base} (${actor.ownership})`;
}

export function formatTimelineItemLine(item: TimelineItem): string {
  const actor = formatActorLabel(item.actor);
  if (item.source === "primitive") {
    const reasonPart = item.reason ? ` | reason: ${item.reason}` : "";
    const runPart = item.run_id ? ` | run: ${item.run_id}` : "";
    return `${item.occurred_at} [verified] ${item.action} by ${actor}${reasonPart}${runPart}`;
  }
  const refPart = item.external_ref?.url
    ? ` | ${item.external_ref.label || item.external_ref.system}: ${item.external_ref.url}`
    : item.external_ref
      ? ` | ${item.external_ref.system}${item.external_ref.id ? `:${item.external_ref.id}` : ""}`
      : "";
  const privateTag = item.visibility === "actor_only" ? " [private]" : "";
  return `${item.occurred_at} [${item.status}]${privateTag} ${item.action} by ${actor} | ${item.summary}${refPart}`;
}

function sanitizeErrorText(text: string): string {
  // Strip ANSI CSI escape sequences and non-printable control characters.
  let clean = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 0x1b && text.charCodeAt(i + 1) === 0x5b) {
      i += 2;
      while (i < text.length) {
        const seqCode = text.charCodeAt(i);
        if (seqCode >= 0x40 && seqCode <= 0x7e) break;
        i += 1;
      }
      continue;
    }
    if (code === 0x0a || code === 0x0d || code === 0x09) {
      clean += " ";
    } else if (code >= 0x20 && code !== 0x7f && (code < 0x80 || code > 0x9f)) {
      clean += text[i];
    }
  }
  return clean.replace(/\s+/g, " ").trim().slice(0, 400);
}

export async function callActivityApi<T>(options: {
  configDir: string;
  apiKey?: string;
  apiBaseUrl?: string;
  authenticated?: Awaited<ReturnType<typeof createAuthenticatedCliApiClient>>;
  method: "GET" | "POST" | "PATCH";
  path: string;
  query?: Record<string, string | number | undefined>;
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
  rawText?: boolean;
}): Promise<{
  data: T;
  text?: string;
  headers: Headers;
  status: number;
}> {
  const authenticated =
    options.authenticated ??
    (await createAuthenticatedCliApiClient({
      configDir: options.configDir,
      apiKey: options.apiKey,
      apiBaseUrl: options.apiBaseUrl,
    }));
  if (!authenticated.auth.apiKey) {
    throw new Errors.CLIError(
      "No Primitive credential is active. Connect with `primitive connect <url>`, set PRIMITIVE_API_KEY, or run `primitive signin`.",
      { exit: 1 },
    );
  }

  const baseUrl = authenticated.auth.apiBaseUrl.replace(/\/+$/, "");
  const url = new URL(`${baseUrl}${options.path}`);
  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined && String(value).length > 0) {
        url.searchParams.set(key, String(value));
      }
    }
  }

  let serializedBody: string | undefined;
  if (options.body !== undefined) {
    serializedBody = JSON.stringify(options.body);
  }
  const headers: Record<string, string> =
    mergeHeadersCaseInsensitive(
      {
        accept: options.rawText
          ? "text/csv, application/json"
          : "application/json",
      },
      options.headers,
      serializedBody !== undefined
        ? { "content-type": "application/json" }
        : undefined,
    ) ?? {};

  let response: Response;
  try {
    response = await authenticated.fetch(url.toString(), {
      method: options.method,
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
      ...(serializedBody !== undefined ? { body: serializedBody } : {}),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Errors.CLIError(`Primitive API request failed: ${detail}`, {
      exit: 1,
    });
  }

  const rawText = await response.text();
  if (!response.ok) {
    let message = `Primitive API returned HTTP ${response.status}.`;
    let code: string | undefined;
    let details: Record<string, unknown> | undefined;
    try {
      const parsed = JSON.parse(rawText) as {
        error?: {
          code?: string;
          message?: string;
          details?: Record<string, unknown>;
        };
      };
      code = parsed.error?.code;
      if (parsed.error?.message) {
        message = parsed.error.message;
      }
      if (parsed.error?.details && typeof parsed.error.details === "object") {
        details = parsed.error.details;
      }
    } catch {
      const sanitized = sanitizeErrorText(rawText);
      if (sanitized) message = sanitized;
    }
    const existingActivity =
      details?.activity && typeof details.activity === "object"
        ? (details.activity as Partial<ThreadActivityItem>)
        : null;
    const conflictMetaParts: string[] = [];
    if (existingActivity?.started_at) {
      conflictMetaParts.push(`started ${existingActivity.started_at}`);
    }
    if (existingActivity?.claim_expires_at) {
      conflictMetaParts.push(
        `claim expires ${existingActivity.claim_expires_at}`,
      );
    }
    const conflictSummary =
      response.status === 409 && existingActivity
        ? ` Existing activity ${existingActivity.id ?? "unknown"} [${existingActivity.status ?? "unknown"}] rev ${existingActivity.revision ?? "?"}${conflictMetaParts.length > 0 ? ` (${conflictMetaParts.join(", ")})` : ""}.`
        : "";
    const hint =
      code === "grant_forbidden"
        ? " Check whether this credential holds mail.activity:read / mail.activity:write."
        : code === "access_reason_required"
          ? ' Pass --reason "..." or set PRIMITIVE_REASON.'
          : code === "feature_not_enabled"
            ? " Mail activity tracking is not enabled for this organization."
            : isActivityHeaderError({ error: { code, message, details } })
              ? " Check --reason / PRIMITIVE_REASON (3-500 printable ASCII) and --run-id / PRIMITIVE_RUN_ID ([A-Za-z0-9._:/-], 1-128 chars)."
              : "";
    const cliErr = new Errors.CLIError(`${message}${conflictSummary}${hint}`, {
      exit: 1,
      ...(code ? { code } : {}),
    }) as Errors.CLIError & { details?: Record<string, unknown> };
    if (details) cliErr.details = details;
    throw cliErr;
  }

  if (options.rawText) {
    return {
      data: undefined as T,
      text: rawText,
      headers: response.headers,
      status: response.status,
    };
  }

  let parsed: unknown;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    throw new Errors.CLIError("Primitive API returned invalid JSON.", {
      exit: 1,
    });
  }

  const data =
    parsed && typeof parsed === "object" && "data" in parsed
      ? (parsed as { data: T }).data
      : (parsed as T);
  return {
    data,
    headers: response.headers,
    status: response.status,
  };
}
