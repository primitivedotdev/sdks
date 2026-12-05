import { Command, Errors, Flags } from "@oclif/core";
import { createAuthenticatedCliApiClient } from "../api-client.js";
import { runWithTiming } from "../api-command.js";
import {
  DEFAULT_LIVE_SKILL_NAME,
  type InstalledSkillMeta,
  installSkillToTarget,
  isSkillFilePresent,
  type ResolvedSkillTarget,
  readInstalledSkillMeta,
  resolveSkillTargets,
  SKILL_ETAG_RE,
  validateSkillName,
} from "../skill-installer.js";

export type CliSkillPayload = {
  name: string;
  version: string;
  etag: string;
  generated_at: string;
  org_id: string;
  auth_method: string | null;
  credential_kind: string;
  policy: {
    require_agent_access_reason: "off" | "mail_reads" | "all_mail";
    applies_to_caller: boolean;
  };
  capabilities: {
    can: string[];
    cannot: string[];
    mail_scope: string;
  };
  modules: string[];
  markdown: string;
};

type FetchSkillResult =
  | { status: "not_modified"; etag: string | null; apiBaseUrl: string }
  | { status: "ok"; data: CliSkillPayload; apiBaseUrl: string };

async function fetchCliSkill(options: {
  configDir: string;
  apiKey?: string;
  apiBaseUrl?: string;
  ifNoneMatch?: string | null;
}): Promise<FetchSkillResult> {
  const authenticated = await createAuthenticatedCliApiClient({
    configDir: options.configDir,
    apiKey: options.apiKey,
    apiBaseUrl: options.apiBaseUrl,
  });
  if (!authenticated.auth.apiKey) {
    throw new Errors.CLIError(
      "No Primitive credential is active. Connect with `primitive connect <url>`, set PRIMITIVE_API_KEY, or run `primitive signin`.",
      { exit: 1 },
    );
  }

  const headers: Record<string, string> = {
    accept: "application/json",
    ...(options.ifNoneMatch && SKILL_ETAG_RE.test(options.ifNoneMatch)
      ? { "if-none-match": `"${options.ifNoneMatch}"` }
      : {}),
  };

  const baseUrl = authenticated.auth.apiBaseUrl.replace(/\/+$/, "");
  let response: Response;
  try {
    response = await authenticated.fetch(`${baseUrl}/cli/skill`, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Errors.CLIError(`Could not fetch Primitive skill: ${detail}`, {
      exit: 1,
    });
  }

  if (response.status === 304) {
    const rawEtag = response.headers.get("etag");
    const etag = rawEtag
      ? rawEtag.replace(/^W\//i, "").replace(/^"(.*)"$/, "$1")
      : (options.ifNoneMatch ?? null);
    return { status: "not_modified", etag, apiBaseUrl: baseUrl };
  }

  const rawBody = await response.text();
  let parsed: unknown;
  try {
    parsed = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const errObj =
      parsed && typeof parsed === "object" && "error" in parsed
        ? (parsed as { error?: { code?: string; message?: string } }).error
        : undefined;
    const code = errObj?.code;
    const message =
      errObj?.message ||
      `Primitive API returned HTTP ${response.status} for GET /v1/cli/skill.`;
    throw new Errors.CLIError(message, {
      exit: 1,
      ...(code ? { code } : {}),
    });
  }

  const data =
    parsed && typeof parsed === "object" && "data" in parsed
      ? (parsed as { data?: CliSkillPayload }).data
      : undefined;
  if (!data || typeof data.markdown !== "string" || !data.etag) {
    throw new Errors.CLIError(
      "Unexpected response shape from GET /v1/cli/skill.",
      { exit: 1 },
    );
  }
  return { status: "ok", data, apiBaseUrl: baseUrl };
}

function commonInstalledEtag(etags: Array<string | null>): string | null {
  if (etags.length === 0) return null;
  const first = etags[0];
  if (!first) return null;
  return etags.every((value) => value === first) ? first : null;
}

function reportSkillCheckResult(
  command: Command,
  params: {
    targets: readonly ResolvedSkillTarget[];
    metas: ReadonlyArray<InstalledSkillMeta | null>;
    serverEtag: string | null;
    json: boolean;
  },
): void {
  const statuses = params.targets.map((t, index) => {
    const meta = params.metas[index];
    const state =
      meta && params.serverEtag && meta.etag === params.serverEtag
        ? ("fresh" as const)
        : meta || isSkillFilePresent(t)
          ? ("stale" as const)
          : ("missing" as const);
    return {
      target: t.target,
      path: t.filePath,
      state,
      installed_etag: meta?.etag ?? null,
    };
  });
  const allFresh = statuses.every((s) => s.state === "fresh");
  const overall = allFresh
    ? "fresh"
    : statuses.every((s) => s.state === "missing")
      ? "missing"
      : "stale";

  if (params.json) {
    command.log(
      JSON.stringify({
        state: overall,
        etag: params.serverEtag,
        targets: statuses,
        ...(!allFresh
          ? {
              error: {
                code: overall === "missing" ? "skill_missing" : "skill_stale",
                message:
                  overall === "missing"
                    ? "Installed Primitive skill is missing. Run `primitive skill install` to install."
                    : "Installed Primitive skill is out of date. Run `primitive skill install` to update.",
              },
            }
          : {}),
      }),
    );
  } else {
    for (const item of statuses) {
      command.log(`${item.state}\t${item.target}\t${item.path}`);
    }
    if (!allFresh) {
      process.stderr.write(
        "Skill is out of date or missing. Run `primitive skill install` to update.\n",
      );
    }
  }
  if (!allFresh) {
    process.exitCode = 2;
  }
}

export class SkillCommand extends Command {
  static summary =
    "Print or verify the live Primitive skill tailored to your credential";

  static description =
    "Fetch the authenticated, permission- and entitlement-scoped Primitive skill document from the server. Prints SKILL.md to stdout by default so agents and scripts can load it directly without MCP. Use `primitive skill install` to write it into local agent skill directories.";

  static examples = [
    "<%= config.bin %> skill",
    "<%= config.bin %> skill --json",
    "<%= config.bin %> skill --check",
    "<%= config.bin %> skill --out ./SKILL.md",
    "<%= config.bin %> skill install",
  ];

  static flags = {
    check: Flags.boolean({
      description:
        "Check whether the installed local skill matches the server ETag (exits 0 if fresh, 2 if stale or missing)",
    }),
    out: Flags.string({
      description:
        "Write SKILL.md to this file path (or check freshness against this path with --check)",
    }),
    target: Flags.string({
      description:
        "Target agent runtime for --check (auto, all, claude, codex, antigravity, cursor, openclaw, agents)",
      multiple: true,
    }),
    project: Flags.boolean({
      description: "With --check, check project-local skill directories",
    }),
    name: Flags.string({
      description: "Skill directory name when checking installed copies",
      default: DEFAULT_LIVE_SKILL_NAME,
    }),
    json: Flags.boolean({
      description: "Output structured skill metadata and markdown as JSON",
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

  async run(): Promise<void> {
    const { flags } = await this.parse(SkillCommand);
    if (
      flags.out &&
      (flags.project || (flags.target && flags.target.length > 0))
    ) {
      throw new Errors.CLIError(
        "--out cannot be combined with --target or --project.",
        { exit: 2 },
      );
    }
    if (
      !flags.check &&
      (flags.project || (flags.target && flags.target.length > 0))
    ) {
      throw new Errors.CLIError(
        "--target and --project require --check on `primitive skill`, or use `primitive skill install`.",
        { exit: 2 },
      );
    }

    await runWithTiming(flags.time === true, async () => {
      if (flags.check) {
        const targets = resolveSkillTargets({
          targets: flags.target,
          project: flags.project,
          out: flags.out,
          name: flags.name,
        });
        const metas = targets.map((t) => readInstalledSkillMeta(t));
        const sharedEtag = commonInstalledEtag(
          metas.map((m) => m?.etag ?? null),
        );
        const result = await fetchCliSkill({
          configDir: this.config.configDir,
          apiKey: flags["api-key"],
          apiBaseUrl: flags["api-base-url"],
          ifNoneMatch: sharedEtag,
        });

        const serverEtag =
          result.status === "not_modified" ? result.etag : result.data.etag;
        reportSkillCheckResult(this, {
          targets,
          metas,
          serverEtag,
          json: flags.json === true,
        });
        return;
      }

      if (flags.out !== undefined) {
        const normalizedName = validateSkillName(flags.name);
        const [target] = resolveSkillTargets({
          out: flags.out,
          name: normalizedName,
        });
        if (!target) {
          throw new Errors.CLIError("Could not resolve --out target.", {
            exit: 2,
          });
        }
        const result = await fetchCliSkill({
          configDir: this.config.configDir,
          apiKey: flags["api-key"],
          apiBaseUrl: flags["api-base-url"],
        });
        if (result.status !== "ok") {
          throw new Errors.CLIError(
            "Unexpected 304 response without If-None-Match.",
            { exit: 1 },
          );
        }
        const outcome = installSkillToTarget(
          target,
          {
            name: normalizedName,
            version: result.data.version,
            etag: result.data.etag,
            apiBaseUrl: result.apiBaseUrl,
            orgId: result.data.org_id,
            authMethod: result.data.auth_method,
            markdown: result.data.markdown,
          },
          { force: true },
        );
        if (outcome.warning) {
          process.stderr.write(`Warning: ${outcome.warning}\n`);
        }
        if (flags.json) {
          this.log(
            JSON.stringify({
              state: outcome.state,
              path: target.filePath,
              etag: result.data.etag,
              modules: result.data.modules,
              ...(outcome.warning ? { warning: outcome.warning } : {}),
            }),
          );
        } else {
          this.log(
            `Wrote Primitive skill (${result.data.etag}) to ${target.filePath}`,
          );
        }
        return;
      }

      const result = await fetchCliSkill({
        configDir: this.config.configDir,
        apiKey: flags["api-key"],
        apiBaseUrl: flags["api-base-url"],
      });
      if (result.status !== "ok") {
        throw new Errors.CLIError(
          "Unexpected 304 response without If-None-Match.",
          {
            exit: 1,
          },
        );
      }

      if (flags.json) {
        this.log(JSON.stringify(result.data, null, 2));
        return;
      }

      process.stdout.write(
        result.data.markdown.endsWith("\n")
          ? result.data.markdown
          : `${result.data.markdown}\n`,
      );
    });
  }
}

export class SkillInstallCommand extends Command {
  static summary =
    "Install or update the live Primitive skill into local agent directories";

  static description =
    "Fetch your credential's tailored Primitive skill from the server and atomically write SKILL.md into detected or selected coding-agent skill directories (Claude Code, Codex, Antigravity, Cursor, OpenClaw, or universal ~/.agents/skills).";

  static examples = [
    "<%= config.bin %> skill install",
    "<%= config.bin %> skill install --target claude,codex",
    "<%= config.bin %> skill install --project",
    "<%= config.bin %> skill install --check",
    "<%= config.bin %> skill install --out ./my-agent/SKILL.md",
  ];

  static flags = {
    target: Flags.string({
      description:
        "Target agent runtime(s): auto (default), all, claude, codex, antigravity, cursor, openclaw, agents",
      multiple: true,
    }),
    project: Flags.boolean({
      description:
        "Install into workspace-local skill directories instead of user home",
    }),
    out: Flags.string({
      description:
        "Install into an explicit directory or SKILL.md path (cannot combine with --target or --project)",
    }),
    name: Flags.string({
      description: "Skill folder name (default: primitive)",
      default: DEFAULT_LIVE_SKILL_NAME,
    }),
    check: Flags.boolean({
      description:
        "Dry-run freshness check against server ETag without writing files (exits 0 fresh, 2 stale/missing)",
    }),
    force: Flags.boolean({
      description:
        "Rewrite SKILL.md even if the installed ETag matches or an unmanaged file exists",
    }),
    json: Flags.boolean({
      description: "Output installation summary as JSON",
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

  async run(): Promise<void> {
    const { flags } = await this.parse(SkillInstallCommand);
    if (
      flags.out &&
      (flags.project || (flags.target && flags.target.length > 0))
    ) {
      throw new Errors.CLIError(
        "--out cannot be combined with --target or --project.",
        { exit: 2 },
      );
    }

    await runWithTiming(flags.time === true, async () => {
      const targets = resolveSkillTargets({
        targets: flags.target,
        project: flags.project,
        out: flags.out,
        name: flags.name,
      });
      const metas = targets.map((t) => readInstalledSkillMeta(t));
      const sharedEtag = flags.force
        ? null
        : commonInstalledEtag(metas.map((m) => m?.etag ?? null));

      const result = await fetchCliSkill({
        configDir: this.config.configDir,
        apiKey: flags["api-key"],
        apiBaseUrl: flags["api-base-url"],
        ifNoneMatch: sharedEtag,
      });

      if (flags.check) {
        const serverEtag =
          result.status === "not_modified" ? result.etag : result.data.etag;
        reportSkillCheckResult(this, {
          targets,
          metas,
          serverEtag,
          json: flags.json === true,
        });
        return;
      }

      if (result.status === "not_modified") {
        const items = targets.map((t, idx) => ({
          target: t.target,
          path: t.filePath,
          state: "unchanged" as const,
          previous_etag: metas[idx]?.etag ?? null,
        }));
        if (flags.json) {
          this.log(
            JSON.stringify({
              state: "unchanged",
              etag: result.etag,
              targets: items,
            }),
          );
        } else {
          for (const item of items) {
            this.log(`unchanged\t${item.target}\t${item.path}`);
          }
        }
        return;
      }

      const normalizedName = validateSkillName(flags.name);
      const installed = targets.map((t) => {
        const outcome = installSkillToTarget(
          t,
          {
            name: normalizedName,
            version: result.data.version,
            etag: result.data.etag,
            apiBaseUrl: result.apiBaseUrl,
            orgId: result.data.org_id,
            authMethod: result.data.auth_method,
            markdown: result.data.markdown,
          },
          { force: flags.force },
        );
        if (outcome.warning) {
          process.stderr.write(`Warning: ${outcome.warning}\n`);
        }
        return {
          target: t.target,
          path: t.filePath,
          state: outcome.state,
          previous_etag: outcome.previousEtag,
          ...(outcome.warning ? { warning: outcome.warning } : {}),
        };
      });

      const overall = installed.every((i) => i.state === "unchanged")
        ? "unchanged"
        : installed.some((i) => i.state === "updated")
          ? "updated"
          : "installed";

      if (flags.json) {
        this.log(
          JSON.stringify({
            state: overall,
            etag: result.data.etag,
            modules: result.data.modules,
            policy: result.data.policy,
            targets: installed,
          }),
        );
      } else {
        for (const item of installed) {
          this.log(`${item.state}\t${item.target}\t${item.path}`);
        }
      }
    });
  }
}

export default SkillCommand;
