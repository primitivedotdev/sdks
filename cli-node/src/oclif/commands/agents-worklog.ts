import { Args, Command, Flags } from "@oclif/core";
import {
  type AgentWorklogItem,
  type AgentWorklogResult,
  getAgentWorklog,
  getMyAgentWorklog,
  type ThreadActivityStatus,
} from "@primitivedotdev/api-core";
import { createAuthenticatedCliApiClient } from "../api-client.js";
import {
  API_BASE_URL_FLAG_DESCRIPTION,
  extractErrorPayload,
  surfaceUnauthorizedHint,
  writeErrorWithHints,
} from "../api-command.js";
import { shownLine } from "../terminal-text.js";

const WORKLOG_KINDS = ["all", "claim", "activity", "sent"] as const;
const WORKLOG_STATUSES = [
  "started",
  "succeeded",
  "failed",
  "skipped",
  "needs_review",
] as const;

const SHARED_WORKLOG_FLAGS = {
  "api-key": Flags.string({
    description:
      "Primitive API key override (defaults to PRIMITIVE_API_KEY or saved login credentials).",
    env: "PRIMITIVE_API_KEY",
    hidden: true,
  }),
  "api-base-url": Flags.string({
    description: API_BASE_URL_FLAG_DESCRIPTION,
    env: "PRIMITIVE_API_BASE_URL",
    hidden: true,
  }),
  kind: Flags.string({
    description: "Filter entries by kind.",
    options: [...WORKLOG_KINDS],
    default: "all",
  }),
  status: Flags.string({
    description: "Filter entries by status.",
    options: [...WORKLOG_STATUSES],
    exclusive: ["failed"],
  }),
  failed: Flags.boolean({
    description: "Shortcut for --status failed.",
    default: false,
    exclusive: ["status"],
  }),
  action: Flags.string({
    description:
      "Filter entries by action slug (for example alert.send or email.sent).",
  }),
  since: Flags.string({
    description: "Return entries created on or after this ISO 8601 timestamp.",
  }),
  limit: Flags.integer({
    description: "Maximum entries per page (1 to 100).",
    min: 1,
    max: 100,
    default: 50,
  }),
  cursor: Flags.string({
    description: "Opaque pagination cursor from a previous worklog page.",
  }),
  json: Flags.boolean({
    description: "Print the worklog response as JSON.",
    default: false,
  }),
};

export function formatWorklogItems(items: readonly AgentWorklogItem[]): string {
  if (items.length === 0) {
    return "No worklog entries found.";
  }
  return items
    .map((item) => {
      const refPart = item.external_ref
        ? ` [${shownLine(item.external_ref.system)}:${shownLine(item.external_ref.id)}]`
        : "";
      const recipientsPart =
        item.to_addresses && item.to_addresses.length > 0
          ? ` -> ${shownLine(item.to_addresses.join(", "))}`
          : "";
      return `${item.updated_at}  ${item.kind.padEnd(8)}  ${item.status.padEnd(12)}  ${shownLine(item.action)}  ${shownLine(item.summary)}${recipientsPart}${refPart}`;
    })
    .join("\n");
}

function unwrapData<T>(raw: unknown): T {
  return ((raw as { data?: T } | undefined)?.data ?? raw) as T;
}

async function runWorklog(options: {
  command: Command;
  agentId?: string;
  flags: {
    "api-key"?: string;
    "api-base-url"?: string;
    kind: string;
    status?: string;
    failed: boolean;
    action?: string;
    since?: string;
    limit: number;
    cursor?: string;
    json: boolean;
  };
}): Promise<void> {
  const { command, agentId, flags } = options;
  const auth = await createAuthenticatedCliApiClient({
    apiKey: flags["api-key"],
    apiBaseUrl: flags["api-base-url"],
    configDir: command.config.configDir,
  });

  const effectiveStatus = flags.failed
    ? ("failed" as ThreadActivityStatus)
    : (flags.status as ThreadActivityStatus | undefined);

  const query = {
    kind: flags.kind as (typeof WORKLOG_KINDS)[number],
    ...(effectiveStatus ? { status: effectiveStatus } : {}),
    ...(flags.action ? { action: flags.action } : {}),
    ...(flags.since ? { since: flags.since } : {}),
    limit: flags.limit,
    ...(flags.cursor ? { cursor: flags.cursor } : {}),
  };

  const response = agentId
    ? await getAgentWorklog({
        client: auth.apiClient.client,
        path: { id: agentId },
        query,
      })
    : await getMyAgentWorklog({
        client: auth.apiClient.client,
        query,
      });

  if (response.error !== undefined || !response.response?.ok) {
    const payload = extractErrorPayload(response.error);
    if (flags.json) {
      process.stderr.write(`${JSON.stringify(payload)}\n`);
    } else {
      writeErrorWithHints(payload);
    }
    surfaceUnauthorizedHint({
      auth: auth.auth,
      baseUrlOverridden: auth.baseUrlOverridden,
      configDir: command.config.configDir,
      payload,
    });
    process.exitCode = 1;
    return;
  }

  const data = unwrapData<AgentWorklogResult>(response.data);
  if (flags.json) {
    command.log(JSON.stringify(data, null, 2));
    return;
  }
  command.log(formatWorklogItems(data.items));
  if (data.next_cursor) {
    process.stderr.write(`next cursor: ${data.next_cursor}\n`);
  }
}

export class AgentsWorklogCommand extends Command {
  static summary = "List unified agent worklog (claims, activities, and sends)";

  static description =
    `List a reverse-chronological worklog merging claims, thread activities, and outbound sends.

With no agent-id argument, reads the calling bound agent's own worklog (/v1/agents/me/worklog). With an agent-id argument (or --agent-id), reads that specific agent's worklog (/v1/agents/{id}/worklog).`;

  static examples = [
    "<%= config.bin %> agents worklog",
    "<%= config.bin %> agents worklog --failed --since 2026-12-01T00:00:00Z",
    "<%= config.bin %> agents worklog 0f0e0d0c-0b0a-4908-8706-050403020100 --kind claim",
  ];

  static args = {
    agentId: Args.string({
      description:
        "Optional agent identity UUID (omit to inspect the calling bound agent's own worklog).",
      required: false,
    }),
  };

  static flags = {
    ...SHARED_WORKLOG_FLAGS,
    "agent-id": Flags.string({
      description:
        "Agent identity UUID (alternative to passing agentId as a positional argument).",
    }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(AgentsWorklogCommand);
    const argId = args.agentId?.trim();
    const flagId = flags["agent-id"]?.trim();
    if (argId && flagId && argId !== flagId) {
      this.error(
        "Pass an agent id either positionally or with --agent-id, not two different values.",
        { exit: 2 },
      );
    }
    const targetId = argId || flagId;
    if (
      targetId &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        targetId,
      )
    ) {
      this.error(
        "Agent id must be a valid UUID (or omit it to inspect the calling bound agent's own worklog).",
        { exit: 2 },
      );
    }
    await runWorklog({
      command: this,
      agentId: targetId || undefined,
      flags,
    });
  }
}

export class AgentsMeWorklogCommand extends Command {
  static summary = "List unified worklog for the calling bound agent";

  static description =
    "List a reverse-chronological worklog merging claims, thread activities, and outbound sends for the calling bound agent (/v1/agents/me/worklog).";

  static examples = [
    "<%= config.bin %> agents me worklog",
    "<%= config.bin %> agents me worklog --failed",
    "<%= config.bin %> agents me worklog --kind sent --since 2026-12-01T00:00:00Z",
  ];

  static flags = {
    ...SHARED_WORKLOG_FLAGS,
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(AgentsMeWorklogCommand);
    await runWorklog({ command: this, flags });
  }
}
