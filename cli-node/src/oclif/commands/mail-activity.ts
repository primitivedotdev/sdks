import { readFileSync } from "node:fs";
import { Args, Command, Errors, Flags } from "@oclif/core";
import {
  ACTION_SLUG_RE,
  ACTIVITY_ACTOR_TYPES,
  ACTIVITY_KINDS,
  ACTIVITY_OWNERSHIPS,
  ACTIVITY_STATUSES,
  ACTIVITY_VISIBILITIES,
  type ActivityExternalRef,
  assertHttpUrl,
  assertUuid,
  callActivityApi,
  formatActorLabel,
  formatTimelineItemLine,
  IDEMPOTENCY_KEY_RE,
  type MailActivityActorRollup,
  type ThreadActivityItem,
  TIMELINE_SOURCES,
  type TimelineItem,
} from "../activity-api.js";
import { validateActivityRunId } from "../activity-context.js";
import { runWithTiming } from "../api-command.js";

const MAX_DATA_BYTES = 16_384;

function readUtf8File(filePath: string, label: string): string {
  try {
    return readFileSync(filePath, "utf8");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Errors.CLIError(
      `Could not read ${label} from ${filePath}: ${detail}`,
      {
        exit: 2,
      },
    );
  }
}

function parseJsonObjectFlag(
  raw: string,
  label: string,
): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Errors.CLIError(`${label} must be valid JSON: ${detail}`, {
      exit: 2,
    });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Errors.CLIError(`${label} must be a JSON object.`, { exit: 2 });
  }
  const bytes = Buffer.byteLength(JSON.stringify(parsed), "utf8");
  if (bytes > MAX_DATA_BYTES) {
    throw new Errors.CLIError(
      `${label} exceeds the ${MAX_DATA_BYTES}-byte limit (${bytes} bytes).`,
      { exit: 2 },
    );
  }
  return parsed as Record<string, unknown>;
}

function buildExternalRef(flags: {
  "ref-system"?: string;
  "ref-id"?: string;
  "ref-url"?: string;
  "ref-label"?: string;
  "external-ref"?: string;
}): ActivityExternalRef | undefined {
  const hasRefFlags =
    flags["ref-system"] !== undefined ||
    flags["ref-id"] !== undefined ||
    flags["ref-url"] !== undefined ||
    flags["ref-label"] !== undefined;
  if (flags["external-ref"] !== undefined && hasRefFlags) {
    throw new Errors.CLIError(
      "Use either --external-ref or --ref-system/--ref-id/--ref-url/--ref-label, not both.",
      { exit: 2 },
    );
  }
  if (flags["external-ref"] !== undefined) {
    const obj = parseJsonObjectFlag(flags["external-ref"], "--external-ref");
    if (typeof obj.system !== "string" || !obj.system.trim()) {
      throw new Errors.CLIError(
        "--external-ref must include a non-empty string `system`.",
        { exit: 2 },
      );
    }
    const ref: ActivityExternalRef = { system: obj.system.trim() };
    if (typeof obj.id === "string" && obj.id.trim()) ref.id = obj.id.trim();
    if (typeof obj.url === "string" && obj.url.trim()) {
      ref.url = assertHttpUrl(obj.url, "--external-ref.url");
    }
    if (typeof obj.label === "string" && obj.label.trim()) {
      ref.label = obj.label.trim();
    }
    return ref;
  }
  if (!hasRefFlags) return undefined;
  if (!flags["ref-system"]?.trim()) {
    throw new Errors.CLIError(
      "--ref-system is required when setting --ref-id, --ref-url, or --ref-label.",
      { exit: 2 },
    );
  }
  const ref: ActivityExternalRef = { system: flags["ref-system"].trim() };
  if (flags["ref-id"]?.trim()) ref.id = flags["ref-id"].trim();
  if (flags["ref-url"]?.trim()) {
    ref.url = assertHttpUrl(flags["ref-url"], "--ref-url");
  }
  if (flags["ref-label"]?.trim()) ref.label = flags["ref-label"].trim();
  return ref;
}

function validateStatusCsv(raw: string): string {
  const allowed = new Set<string>(ACTIVITY_STATUSES);
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0 || !parts.every((p) => allowed.has(p))) {
    throw new Errors.CLIError(
      `--status must be a comma-separated list of: ${ACTIVITY_STATUSES.join(", ")}.`,
      { exit: 2 },
    );
  }
  return parts.join(",");
}

const COMMON_API_FLAGS = {
  json: Flags.boolean({
    description: "Output single-document JSON to stdout",
  }),
  time: Flags.boolean({
    description: "Print request timing to stderr",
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
};

export class ActivityLogCommand extends Command {
  static summary =
    "Log an agent work note, external action outcome, or handoff";

  static description =
    "Record structured work on a Primitive email or thread so humans and other agents see what already happened. Without --idempotency-key every call appends a new row. With --idempotency-key (scoped per thread and actor), retries update in place; add --if-absent and --claim-ttl to atomically claim work across replicas.";

  static examples = [
    `<%= config.bin %> activity log --email <email-id> --action brex.upload_invoice --status started --summary "Uploading Acme invoice #412 to Brex" --idempotency-key brex.upload_invoice:<email-id> --if-absent --claim-ttl 300`,
    `<%= config.bin %> activity log --thread <thread-id> --kind handoff --action brex.review_receipt --status needs_review --summary "Personal invoice detected; needs confirmation"`,
  ];

  static args = {
    summary: Args.string({
      description: "Optional positional summary (alternative to --summary)",
      required: false,
    }),
  };

  static flags = {
    thread: Flags.string({
      description: "Thread UUID to attach the activity to",
    }),
    email: Flags.string({
      description:
        "Inbound email UUID to anchor the activity to (resolves its thread automatically when --thread is omitted)",
    }),
    "sent-email": Flags.string({
      description: "Optional outbound sent email UUID related to this work",
    }),
    summary: Flags.string({
      char: "s",
      description: "One-line human-readable summary (1 to 1000 chars)",
    }),
    kind: Flags.string({
      description: "Entry kind: action, note, or handoff",
      options: [...ACTIVITY_KINDS],
    }),
    action: Flags.string({
      char: "a",
      description:
        "Dot-namespaced action verb (for example brex.upload_invoice)",
    }),
    status: Flags.string({
      description:
        "Outcome status: started, succeeded, failed, skipped, or needs_review",
      options: [...ACTIVITY_STATUSES],
    }),
    detail: Flags.string({
      description: "Optional extended detail (up to 8000 chars)",
    }),
    "detail-file": Flags.string({
      description: "Read extended detail text from a file",
    }),
    "ref-system": Flags.string({
      description:
        "External system name (for example brex, salesforce, linear)",
    }),
    "ref-id": Flags.string({
      description: "External record ID (requires --ref-system)",
    }),
    "ref-url": Flags.string({
      description: "External record https:// URL (requires --ref-system)",
    }),
    "ref-label": Flags.string({
      description:
        "Display label for the external link (requires --ref-system)",
    }),
    "external-ref": Flags.string({
      description:
        "External reference as a JSON object (alternative to --ref-*)",
    }),
    data: Flags.string({
      description: "Structured metadata JSON object (up to 16 KB)",
    }),
    "data-file": Flags.string({
      description: "Read structured metadata JSON object from a file",
    }),
    "run-id": Flags.string({
      description: "Agent run correlation ID (defaults to PRIMITIVE_RUN_ID)",
      env: "PRIMITIVE_RUN_ID",
    }),
    "trace-url": Flags.string({
      description: "Optional https:// URL to the agent execution trace",
    }),
    "idempotency-key": Flags.string({
      description:
        "Optional dedupe key (scoped per agent_id when bound, else per actor_id, on this thread). Reusing it updates in place; omit to append a new row",
    }),
    "if-absent": Flags.boolean({
      description:
        "With --idempotency-key: atomically create only if no active or non-reclaimable activity exists (takes over expired started claims and --reclaim-status entries; otherwise exits with 409 conflict)",
    }),
    "claim-ttl": Flags.integer({
      description:
        "Claim lease TTL in seconds (1 to 86400) for status=started entries; after expiry, another replica can take over via --if-absent",
    }),
    "reclaim-status": Flags.string({
      description:
        "With --if-absent: allow atomically reclaiming an existing activity in this status (repeatable: failed, needs_review)",
      options: ["failed", "needs_review"],
      multiple: true,
    }),
    visibility: Flags.string({
      description:
        "Visibility: thread (default, shared) or actor_only (private)",
      options: [...ACTIVITY_VISIBILITIES],
    }),
    ...COMMON_API_FLAGS,
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ActivityLogCommand);
    const summary = (flags.summary ?? args.summary ?? "").trim();
    if (!summary) {
      throw new Errors.CLIError(
        'Provide --summary "..." (or a positional summary argument).',
        { exit: 2 },
      );
    }
    if (summary.length > 1000) {
      throw new Errors.CLIError("--summary must be at most 1000 characters.", {
        exit: 2,
      });
    }
    if (!flags.thread && !flags.email) {
      throw new Errors.CLIError("Provide --thread <uuid> or --email <uuid>.", {
        exit: 2,
      });
    }
    if (flags.detail !== undefined && flags["detail-file"] !== undefined) {
      throw new Errors.CLIError(
        "Use either --detail or --detail-file, not both.",
        {
          exit: 2,
        },
      );
    }
    if (flags.data !== undefined && flags["data-file"] !== undefined) {
      throw new Errors.CLIError("Use either --data or --data-file, not both.", {
        exit: 2,
      });
    }

    const threadId =
      flags.thread !== undefined ? assertUuid(flags.thread, "--thread") : null;
    const emailId =
      flags.email !== undefined ? assertUuid(flags.email, "--email") : null;
    const sentEmailId =
      flags["sent-email"] !== undefined
        ? assertUuid(flags["sent-email"], "--sent-email")
        : undefined;

    if (
      flags.action !== undefined &&
      !ACTION_SLUG_RE.test(flags.action.trim())
    ) {
      throw new Errors.CLIError(
        "--action must start with a lowercase letter or digit and use only a-z, 0-9, ., _, :, - (max 128 chars).",
        { exit: 2 },
      );
    }
    if (
      flags["idempotency-key"] !== undefined &&
      !IDEMPOTENCY_KEY_RE.test(flags["idempotency-key"].trim())
    ) {
      throw new Errors.CLIError(
        "--idempotency-key must be 1 to 255 printable ASCII characters without spaces.",
        { exit: 2 },
      );
    }
    if (flags["if-absent"] && !flags["idempotency-key"]?.trim()) {
      throw new Errors.CLIError(
        "--if-absent requires --idempotency-key <key>.",
        { exit: 2 },
      );
    }
    if (flags["reclaim-status"]?.length && !flags["if-absent"]) {
      throw new Errors.CLIError("--reclaim-status requires --if-absent.", {
        exit: 2,
      });
    }
    if (
      flags["claim-ttl"] !== undefined &&
      (flags["claim-ttl"] < 1 || flags["claim-ttl"] > 86_400)
    ) {
      throw new Errors.CLIError(
        "--claim-ttl must be an integer between 1 and 86400 seconds.",
        { exit: 2 },
      );
    }

    const detail =
      flags["detail-file"] !== undefined
        ? readUtf8File(flags["detail-file"], "--detail-file")
        : flags.detail;
    if (detail !== undefined && detail.length > 8000) {
      throw new Errors.CLIError("Detail must be at most 8000 characters.", {
        exit: 2,
      });
    }

    const data =
      flags["data-file"] !== undefined
        ? parseJsonObjectFlag(
            readUtf8File(flags["data-file"], "--data-file"),
            "--data-file",
          )
        : flags.data !== undefined
          ? parseJsonObjectFlag(flags.data, "--data")
          : undefined;

    const externalRef = buildExternalRef(flags);
    const runId =
      flags["run-id"] !== undefined
        ? validateActivityRunId(flags["run-id"], "--run-id")
        : undefined;
    const traceUrl =
      flags["trace-url"] !== undefined
        ? assertHttpUrl(flags["trace-url"], "--trace-url")
        : undefined;

    const body: Record<string, unknown> = {
      summary,
      ...(flags.kind ? { kind: flags.kind } : {}),
      ...(flags.action ? { action: flags.action.trim() } : {}),
      ...(flags.status ? { status: flags.status } : {}),
      ...(detail !== undefined ? { detail } : {}),
      ...(sentEmailId ? { sent_email_id: sentEmailId } : {}),
      ...(externalRef ? { external_ref: externalRef } : {}),
      ...(data ? { data } : {}),
      ...(runId ? { run_id: runId } : {}),
      ...(traceUrl ? { trace_url: traceUrl } : {}),
      ...(flags["idempotency-key"]
        ? { idempotency_key: flags["idempotency-key"].trim() }
        : {}),
      ...(flags["if-absent"] ? { if_absent: true } : {}),
      ...(flags["claim-ttl"] !== undefined
        ? { claim_ttl_seconds: flags["claim-ttl"] }
        : {}),
      ...(flags["reclaim-status"]?.length
        ? { reclaim_statuses: [...new Set(flags["reclaim-status"])] }
        : {}),
      ...(flags.visibility ? { visibility: flags.visibility } : {}),
    };

    const path = threadId
      ? `/threads/${threadId}/activities`
      : `/emails/${emailId}/activities`;
    if (threadId && emailId) {
      body.email_id = emailId;
    }

    await runWithTiming(flags.time === true, async () => {
      const result = await callActivityApi<{
        activity: ThreadActivityItem;
        updated: boolean;
      }>({
        configDir: this.config.configDir,
        apiKey: flags["api-key"],
        apiBaseUrl: flags["api-base-url"],
        method: "POST",
        path,
        body,
      });

      if (flags.json) {
        this.log(JSON.stringify(result.data, null, 2));
        return;
      }

      const a = result.data.activity;
      const verb = result.data.updated ? "Updated" : "Logged";
      this.log(
        `${verb} activity ${a.id} (rev ${a.revision}) [${a.status}] ${a.action} on thread ${a.thread_id}`,
      );
      this.log(`Summary: ${a.summary}`);
    });
  }
}

export class ActivityUpdateCommand extends Command {
  static summary =
    "Update an existing thread activity (preserves status history)";

  static examples = [
    `<%= config.bin %> activity update <activity-id> --thread <thread-id> --status succeeded --summary "Verified invoice in Brex"`,
  ];

  static args = {
    activity_id: Args.string({
      description: "Activity UUID to update",
      required: true,
    }),
  };

  static flags = {
    thread: Flags.string({
      description: "Thread UUID owning this activity",
      required: true,
    }),
    status: Flags.string({
      description:
        "New status: started, succeeded, failed, skipped, or needs_review",
      options: [...ACTIVITY_STATUSES],
    }),
    summary: Flags.string({
      char: "s",
      description: "Updated summary (1 to 1000 chars)",
    }),
    detail: Flags.string({
      description: "Updated detail text (up to 8000 chars)",
    }),
    "detail-file": Flags.string({
      description: "Read updated detail text from a file",
    }),
    "clear-detail": Flags.boolean({
      description: "Clear stored detail text (sets null)",
    }),
    "ref-system": Flags.string({
      description: "External system name",
    }),
    "ref-id": Flags.string({
      description: "External record ID",
    }),
    "ref-url": Flags.string({
      description: "External record https:// URL",
    }),
    "ref-label": Flags.string({
      description: "External record label",
    }),
    "external-ref": Flags.string({
      description: "External reference JSON object",
    }),
    "clear-external-ref": Flags.boolean({
      description: "Clear external_ref (sets null)",
    }),
    data: Flags.string({
      description: "Replacement structured metadata JSON object",
    }),
    "data-file": Flags.string({
      description: "Read replacement metadata JSON object from a file",
    }),
    "run-id": Flags.string({
      description: "Updated run correlation ID",
    }),
    "clear-run-id": Flags.boolean({
      description: "Clear run_id (sets null)",
    }),
    "trace-url": Flags.string({
      description: "Updated https:// trace URL",
    }),
    "clear-trace-url": Flags.boolean({
      description: "Clear trace_url (sets null)",
    }),
    visibility: Flags.string({
      description: "Updated visibility: thread or actor_only",
      options: [...ACTIVITY_VISIBILITIES],
    }),
    "claim-ttl": Flags.integer({
      description:
        "Updated claim lease TTL in seconds (1 to 86400) when status is started",
    }),
    "clear-claim-ttl": Flags.boolean({
      description: "Clear claim_expires_at (sets null)",
    }),
    "if-revision": Flags.integer({
      description:
        "Expected current revision for compare-and-set updates (exits with 409 conflict if modified since)",
    }),
    ...COMMON_API_FLAGS,
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ActivityUpdateCommand);
    const activityId = assertUuid(args.activity_id, "activity_id");
    const threadId = assertUuid(flags.thread, "--thread");

    const body: Record<string, unknown> = {};
    if (flags.status) body.status = flags.status;
    if (flags.summary !== undefined) {
      const trimmed = flags.summary.trim();
      if (!trimmed || trimmed.length > 1000) {
        throw new Errors.CLIError("--summary must be 1 to 1000 characters.", {
          exit: 2,
        });
      }
      body.summary = trimmed;
    }
    if (flags["detail-file"] !== undefined && flags.detail !== undefined) {
      throw new Errors.CLIError(
        "Use either --detail or --detail-file, not both.",
        {
          exit: 2,
        },
      );
    }
    if (
      flags["clear-detail"] &&
      (flags.detail !== undefined || flags["detail-file"] !== undefined)
    ) {
      throw new Errors.CLIError(
        "--clear-detail cannot be combined with --detail or --detail-file.",
        { exit: 2 },
      );
    }
    if (flags["clear-detail"]) {
      body.detail = null;
    } else if (
      flags["detail-file"] !== undefined ||
      flags.detail !== undefined
    ) {
      const detailText =
        flags["detail-file"] !== undefined
          ? readUtf8File(flags["detail-file"], "--detail-file")
          : (flags.detail ?? "");
      if (detailText.length > 8000) {
        throw new Errors.CLIError("Detail must be at most 8000 characters.", {
          exit: 2,
        });
      }
      body.detail = detailText;
    }

    const hasExternalRefFlag =
      flags["external-ref"] !== undefined ||
      flags["ref-system"] !== undefined ||
      flags["ref-id"] !== undefined ||
      flags["ref-url"] !== undefined ||
      flags["ref-label"] !== undefined;
    if (flags["clear-external-ref"] && hasExternalRefFlag) {
      throw new Errors.CLIError(
        "--clear-external-ref cannot be combined with --external-ref or --ref-* flags.",
        { exit: 2 },
      );
    }
    if (flags["clear-external-ref"]) {
      body.external_ref = null;
    } else {
      const ref = buildExternalRef(flags);
      if (ref) body.external_ref = ref;
    }

    if (flags["data-file"] !== undefined && flags.data !== undefined) {
      throw new Errors.CLIError("Use either --data or --data-file, not both.", {
        exit: 2,
      });
    }
    if (flags["data-file"] !== undefined) {
      body.data = parseJsonObjectFlag(
        readUtf8File(flags["data-file"], "--data-file"),
        "--data-file",
      );
    } else if (flags.data !== undefined) {
      body.data = parseJsonObjectFlag(flags.data, "--data");
    }

    if (flags["clear-run-id"] && flags["run-id"] !== undefined) {
      throw new Errors.CLIError(
        "--clear-run-id cannot be combined with --run-id.",
        { exit: 2 },
      );
    }
    if (flags["clear-run-id"]) {
      body.run_id = null;
    } else if (flags["run-id"] !== undefined) {
      body.run_id = validateActivityRunId(flags["run-id"], "--run-id");
    }

    if (flags["clear-trace-url"] && flags["trace-url"] !== undefined) {
      throw new Errors.CLIError(
        "--clear-trace-url cannot be combined with --trace-url.",
        { exit: 2 },
      );
    }
    if (flags["clear-trace-url"]) {
      body.trace_url = null;
    } else if (flags["trace-url"] !== undefined) {
      body.trace_url = assertHttpUrl(flags["trace-url"], "--trace-url");
    }

    if (flags.visibility) body.visibility = flags.visibility;

    if (flags["clear-claim-ttl"] && flags["claim-ttl"] !== undefined) {
      throw new Errors.CLIError(
        "--clear-claim-ttl cannot be combined with --claim-ttl.",
        { exit: 2 },
      );
    }
    if (flags["clear-claim-ttl"]) {
      body.claim_ttl_seconds = null;
    } else if (flags["claim-ttl"] !== undefined) {
      if (flags["claim-ttl"] < 1 || flags["claim-ttl"] > 86_400) {
        throw new Errors.CLIError(
          "--claim-ttl must be an integer between 1 and 86400 seconds.",
          { exit: 2 },
        );
      }
      body.claim_ttl_seconds = flags["claim-ttl"];
    }

    if (Object.keys(body).length === 0) {
      throw new Errors.CLIError("Provide at least one field to update.", {
        exit: 2,
      });
    }

    if (flags["if-revision"] !== undefined) {
      if (flags["if-revision"] < 1) {
        throw new Errors.CLIError("--if-revision must be at least 1.", {
          exit: 2,
        });
      }
      body.if_revision = flags["if-revision"];
    }

    await runWithTiming(flags.time === true, async () => {
      const result = await callActivityApi<{ activity: ThreadActivityItem }>({
        configDir: this.config.configDir,
        apiKey: flags["api-key"],
        apiBaseUrl: flags["api-base-url"],
        method: "PATCH",
        path: `/threads/${threadId}/activities/${activityId}`,
        body,
      });
      if (flags.json) {
        this.log(JSON.stringify(result.data, null, 2));
        return;
      }
      const a = result.data.activity;
      this.log(
        `Updated activity ${a.id} (rev ${a.revision}) [${a.status}] ${a.action}: ${a.summary}`,
      );
    });
  }
}

export class ActivityTimelineCommand extends Command {
  static summary =
    "Show the merged timeline of verified Primitive actions and agent work for a thread";

  static examples = [
    "<%= config.bin %> activity timeline <thread-id>",
    "<%= config.bin %> activity timeline <thread-id> --source agent --json",
  ];

  static args = {
    thread_id: Args.string({
      description: "Thread UUID to inspect",
      required: true,
    }),
  };

  static flags = {
    source: Flags.string({
      description: "Filter by source: all (default), primitive, or agent",
      options: [...TIMELINE_SOURCES],
      default: "all",
    }),
    kind: Flags.string({
      description: "Filter agent entries by kind: action, note, or handoff",
      options: [...ACTIVITY_KINDS],
    }),
    status: Flags.string({
      description:
        "Comma-separated status filter (for example failed,needs_review)",
    }),
    attention: Flags.boolean({
      description: "Limit to failed and needs_review agent activities",
    }),
    action: Flags.string({
      description: "Exact action name filter",
    }),
    "actor-ownership": Flags.string({
      description: "Filter by actor ownership class",
      options: [...ACTIVITY_OWNERSHIPS],
    }),
    "actor-id": Flags.string({
      description: "Filter by specific actor UUID",
    }),
    "agent-id": Flags.string({
      description: "Filter by durable Agent identity UUID",
    }),
    "run-id": Flags.string({
      description: "Filter by run_id",
    }),
    "ref-system": Flags.string({
      description:
        "Filter agent activities by external_ref.system (excludes verified Primitive events)",
    }),
    "ref-id": Flags.string({
      description:
        "Filter agent activities by external_ref.id (requires --ref-system)",
    }),
    "include-private": Flags.boolean({
      description:
        "Include other actors' actor_only rows (requires activity:read)",
    }),
    order: Flags.string({
      description: "Sort order: desc (default) or asc",
      options: ["desc", "asc"],
      default: "desc",
    }),
    limit: Flags.integer({
      description: "Items per page (1 to 200)",
      min: 1,
      max: 200,
      default: 50,
    }),
    cursor: Flags.string({
      description: "Pagination cursor from a previous response",
    }),
    ...COMMON_API_FLAGS,
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ActivityTimelineCommand);
    const threadId = assertUuid(args.thread_id, "thread_id");
    const status =
      flags.status !== undefined ? validateStatusCsv(flags.status) : undefined;
    const actorId =
      flags["actor-id"] !== undefined
        ? assertUuid(flags["actor-id"], "--actor-id")
        : undefined;
    const agentId =
      flags["agent-id"] !== undefined
        ? assertUuid(flags["agent-id"], "--agent-id")
        : undefined;
    if (flags["ref-id"] !== undefined && !flags["ref-system"]) {
      throw new Errors.CLIError(
        "--ref-system is required when filtering by --ref-id.",
        { exit: 2 },
      );
    }

    await runWithTiming(flags.time === true, async () => {
      const result = await callActivityApi<{
        thread_id: string;
        items: TimelineItem[];
        next_cursor: string | null;
      }>({
        configDir: this.config.configDir,
        apiKey: flags["api-key"],
        apiBaseUrl: flags["api-base-url"],
        method: "GET",
        path: `/threads/${threadId}/timeline`,
        query: {
          source: flags.source,
          kind: flags.kind,
          status,
          attention: flags.attention ? "true" : undefined,
          action: flags.action,
          actor_ownership: flags["actor-ownership"],
          actor_id: actorId,
          agent_id: agentId,
          run_id: flags["run-id"],
          ref_system: flags["ref-system"],
          ref_id: flags["ref-id"],
          include_private: flags["include-private"] ? "true" : undefined,
          order: flags.order,
          limit: flags.limit,
          cursor: flags.cursor,
        },
      });

      if (flags.json) {
        this.log(JSON.stringify(result.data, null, 2));
        return;
      }

      if (result.data.items.length === 0) {
        this.log(`No activity recorded for thread ${threadId}.`);
        return;
      }
      for (const item of result.data.items) {
        this.log(formatTimelineItemLine(item));
      }
      if (result.data.next_cursor) {
        process.stderr.write(
          `Next page: --cursor ${result.data.next_cursor}\n`,
        );
      }
    });
  }
}

export class ActivityListCommand extends Command {
  static summary =
    "Search verified mail actions and agent work across threads in your scope";

  static examples = [
    "<%= config.bin %> activity list --attention",
    "<%= config.bin %> activity list --actor-ownership personal_agent --limit 25",
    "<%= config.bin %> activity list --run-id run_123 --json",
    "<%= config.bin %> activity list --format csv > mail-activity.csv",
  ];

  static flags = {
    source: Flags.string({
      description: "Filter by source: all (default), primitive, or agent",
      options: [...TIMELINE_SOURCES],
      default: "all",
    }),
    thread: Flags.string({ description: "Filter to a thread UUID" }),
    email: Flags.string({ description: "Filter to an inbound email UUID" }),
    "sent-email": Flags.string({
      description: "Filter to an outbound email UUID",
    }),
    kind: Flags.string({
      description: "Filter agent entries by kind: action, note, or handoff",
      options: [...ACTIVITY_KINDS],
    }),
    status: Flags.string({
      description: "Comma-separated status filter",
    }),
    attention: Flags.boolean({
      description: "Limit to failed and needs_review agent activities",
    }),
    action: Flags.string({ description: "Exact action name filter" }),
    "actor-kind": Flags.string({ description: "Filter by actor kind" }),
    "actor-type": Flags.string({
      description: "Filter by actor type: agent, or human acting as themselves",
      options: [...ACTIVITY_ACTOR_TYPES],
    }),
    "actor-ownership": Flags.string({
      description: "Filter by actor ownership class",
      options: [...ACTIVITY_OWNERSHIPS],
    }),
    "actor-id": Flags.string({ description: "Filter by actor UUID" }),
    "agent-id": Flags.string({
      description: "Filter by durable Agent identity UUID",
    }),
    "owner-user-id": Flags.string({
      description: "Filter by human owner user UUID",
    }),
    "oauth-client-id": Flags.string({
      description: "Filter by OAuth client ID",
    }),
    "run-id": Flags.string({ description: "Filter by run_id" }),
    "ref-system": Flags.string({
      description:
        "Filter agent activities by external_ref.system (excludes verified Primitive events)",
    }),
    "ref-id": Flags.string({
      description:
        "Filter agent activities by external_ref.id (requires --ref-system)",
    }),
    "include-private": Flags.boolean({
      description:
        "Include other actors' actor_only rows (requires activity:read)",
    }),
    since: Flags.string({ description: "ISO-8601 lower bound timestamp" }),
    until: Flags.string({ description: "ISO-8601 upper bound timestamp" }),
    format: Flags.string({
      description: "Output format: json (default) or csv",
      options: ["json", "csv"],
      default: "json",
    }),
    limit: Flags.integer({
      description: "Items per page (1 to 200)",
      min: 1,
      max: 200,
      default: 50,
    }),
    cursor: Flags.string({ description: "Pagination cursor" }),
    ...COMMON_API_FLAGS,
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(ActivityListCommand);
    if (flags.format === "csv" && flags.json) {
      throw new Errors.CLIError("Cannot combine --format csv with --json.", {
        exit: 2,
      });
    }
    if (flags["ref-id"] !== undefined && !flags["ref-system"]) {
      throw new Errors.CLIError(
        "--ref-system is required when filtering by --ref-id.",
        { exit: 2 },
      );
    }
    const status =
      flags.status !== undefined ? validateStatusCsv(flags.status) : undefined;
    const query: Record<string, string | number | undefined> = {
      source: flags.source,
      thread_id:
        flags.thread !== undefined
          ? assertUuid(flags.thread, "--thread")
          : undefined,
      email_id:
        flags.email !== undefined
          ? assertUuid(flags.email, "--email")
          : undefined,
      sent_email_id:
        flags["sent-email"] !== undefined
          ? assertUuid(flags["sent-email"], "--sent-email")
          : undefined,
      kind: flags.kind,
      status,
      attention: flags.attention ? "true" : undefined,
      action: flags.action,
      actor_kind: flags["actor-kind"],
      actor_type: flags["actor-type"],
      actor_ownership: flags["actor-ownership"],
      actor_id:
        flags["actor-id"] !== undefined
          ? assertUuid(flags["actor-id"], "--actor-id")
          : undefined,
      agent_id:
        flags["agent-id"] !== undefined
          ? assertUuid(flags["agent-id"], "--agent-id")
          : undefined,
      owner_user_id:
        flags["owner-user-id"] !== undefined
          ? assertUuid(flags["owner-user-id"], "--owner-user-id")
          : undefined,
      oauth_client_id: flags["oauth-client-id"],
      run_id: flags["run-id"],
      ref_system: flags["ref-system"],
      ref_id: flags["ref-id"],
      include_private: flags["include-private"] ? "true" : undefined,
      since: flags.since,
      until: flags.until,
      format: flags.format,
      limit: flags.limit,
      cursor: flags.cursor,
    };

    await runWithTiming(flags.time === true, async () => {
      if (flags.format === "csv") {
        const result = await callActivityApi<never>({
          configDir: this.config.configDir,
          apiKey: flags["api-key"],
          apiBaseUrl: flags["api-base-url"],
          method: "GET",
          path: "/activity/mail",
          query,
          rawText: true,
        });
        process.stdout.write(result.text ?? "");
        const nextCursor = result.headers.get("x-next-cursor");
        if (nextCursor) {
          process.stderr.write(`Next page: --cursor ${nextCursor}\n`);
        }
        return;
      }

      const result = await callActivityApi<{
        items: TimelineItem[];
        next_cursor: string | null;
      }>({
        configDir: this.config.configDir,
        apiKey: flags["api-key"],
        apiBaseUrl: flags["api-base-url"],
        method: "GET",
        path: "/activity/mail",
        query,
      });

      if (flags.json) {
        this.log(JSON.stringify(result.data, null, 2));
        return;
      }

      if (result.data.items.length === 0) {
        this.log("No mail activity matched these filters within your scope.");
        return;
      }
      for (const item of result.data.items) {
        this.log(formatTimelineItemLine(item));
      }
      if (result.data.next_cursor) {
        process.stderr.write(
          `Next page: --cursor ${result.data.next_cursor}\n`,
        );
      }
    });
  }
}

export class ActivityAgentsCommand extends Command {
  static summary =
    "List deployed agents, keys, Functions, and apps with mail activity rollups";

  static examples = [
    "<%= config.bin %> activity agents",
    "<%= config.bin %> activity agents --actor-ownership personal_agent --json",
    "<%= config.bin %> activity agents --actor-type human",
  ];

  static flags = {
    "actor-type": Flags.string({
      description: "Filter by actor type: agent, or human acting as themselves",
      options: [...ACTIVITY_ACTOR_TYPES],
    }),
    "actor-ownership": Flags.string({
      description: "Filter by actor ownership class",
      options: [...ACTIVITY_OWNERSHIPS],
    }),
    "owner-user-id": Flags.string({
      description: "Filter by human owner user UUID",
    }),
    "include-private": Flags.boolean({
      description:
        "Include other actors' actor_only work (requires activity:read)",
    }),
    since: Flags.string({ description: "ISO-8601 lower bound timestamp" }),
    until: Flags.string({ description: "ISO-8601 upper bound timestamp" }),
    limit: Flags.integer({
      description: "Maximum actors to return (1 to 100)",
      min: 1,
      max: 100,
      default: 50,
    }),
    ...COMMON_API_FLAGS,
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(ActivityAgentsCommand);
    const ownerUserId =
      flags["owner-user-id"] !== undefined
        ? assertUuid(flags["owner-user-id"], "--owner-user-id")
        : undefined;

    await runWithTiming(flags.time === true, async () => {
      const result = await callActivityApi<{
        actors: MailActivityActorRollup[];
      }>({
        configDir: this.config.configDir,
        apiKey: flags["api-key"],
        apiBaseUrl: flags["api-base-url"],
        method: "GET",
        path: "/activity/mail/actors",
        query: {
          actor_type: flags["actor-type"],
          actor_ownership: flags["actor-ownership"],
          owner_user_id: ownerUserId,
          include_private: flags["include-private"] ? "true" : undefined,
          since: flags.since,
          until: flags.until,
          limit: flags.limit,
        },
      });

      if (flags.json) {
        this.log(JSON.stringify(result.data, null, 2));
        return;
      }

      if (result.data.actors.length === 0) {
        this.log(
          "No agents or keys have recorded mail activity in your scope.",
        );
        return;
      }
      for (const entry of result.data.actors) {
        const who = formatActorLabel(entry.actor);
        const rollup = `threads=${entry.threads_touched} verified=${entry.verified_events} work=${entry.work_total} (ok=${entry.work_succeeded} fail=${entry.work_failed} review=${entry.work_needs_review})`;
        const actions =
          entry.recent_actions.length > 0
            ? ` | actions: ${entry.recent_actions.join(", ")}`
            : "";
        this.log(`${who} | ${rollup} | last=${entry.last_active_at}${actions}`);
      }
    });
  }
}
