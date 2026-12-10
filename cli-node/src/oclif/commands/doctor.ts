import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Command, Flags } from "@oclif/core";
import type { Account } from "@primitivedotdev/api-core";
import {
  getAccount,
  listDomains,
  type PrimitiveApiClient,
} from "@primitivedotdev/api-core";
import { cliActivityHeadersFromEnv } from "../activity-context.js";
import { receiverStatusCommand, savedReceiver } from "../agent-connect.js";
import { cliInvocation } from "../agent-identity-suggestions.js";
import {
  AgentPassAuthError,
  type AgentPassMetadata,
  syncAgentPassMetadataFromGrant,
} from "../agent-pass.js";
import { createAuthenticatedCliApiClient } from "../api-client.js";
import { extractErrorPayload, isGrantRefusal } from "../api-command.js";
import { detectPrimitiveKeyEnvMisname, resolveCliAuth } from "../auth.js";
import { CliAuthLockedError, readCliLockState } from "../cli-lock.js";
import {
  AGENT_PROFILE_ENV,
  agentProfilesDirectory,
  loadConnectedAgentProfile,
} from "../connected-agent-profile.js";
import { backgroundListenStatus } from "../listen-background.js";
import { notificationScope } from "../notify-session.js";

// `primitive doctor` is a one-command health check the AGX walkthrough
// kept asking for. Before this command, a user with a misconfigured
// environment had to triangulate across whoami, list, and raw
// network probes to figure out which piece was off. The checklist
// below covers the four things that fail in practice: stale Node, a
// proxy env we don't pick up, a missing/wrong API key, and an org
// with no verified domain.
//
// Prints one thing: the readable checklist, or with --json the same checks
// as one JSON document. Each check reports OK/SKIP/WARN/FAIL with a one-line hint
// when not OK. The command exits 1 if any FAIL check fires; WARN doesn't
// fail the run.

const MIN_NODE_MAJOR = 22;

type CheckOutcome =
  | { status: "ok"; message: string }
  | { status: "skip"; message: string }
  | { status: "warn"; message: string; hint?: string }
  | { status: "fail"; message: string; hint?: string };

interface CheckRow {
  label: string;
  outcome: CheckOutcome;
}

function renderRow({ label, outcome }: CheckRow): string {
  const tag =
    outcome.status === "ok"
      ? "[OK]  "
      : outcome.status === "skip"
        ? "[SKIP]"
        : outcome.status === "warn"
          ? "[WARN]"
          : "[FAIL]";
  return `${tag} ${label}: ${outcome.message}`;
}

function checkNode(): CheckOutcome {
  const version = process.version; // e.g. "v22.10.2"
  const majorStr = version.replace(/^v/, "").split(".")[0];
  const major = majorStr ? Number(majorStr) : Number.NaN;
  if (!Number.isFinite(major)) {
    return {
      status: "warn",
      message: `unrecognized version string ${version}`,
      hint: "Ensure node --version reports a semver-shaped value.",
    };
  }
  if (major < MIN_NODE_MAJOR) {
    return {
      status: "fail",
      message: `${version} is below the minimum supported major (${MIN_NODE_MAJOR})`,
      hint: `Install Node.js ${MIN_NODE_MAJOR} or newer. The CLI relies on Web Fetch APIs that are stable from ${MIN_NODE_MAJOR} on.`,
    };
  }
  return { status: "ok", message: version };
}

function checkProxy(): CheckOutcome {
  // Surface the four env vars Node's fetch consults when
  // NODE_USE_ENV_PROXY=1 is set. Don't claim they're broken if absent;
  // many environments don't need them. Surface NODE_USE_ENV_PROXY
  // itself because Node 22+ ignores HTTP_PROXY etc. without it: a
  // surprisingly common gotcha that turns the CLI into ENETUNREACH
  // from inside containers and corporate networks.
  const vars = [
    "NODE_USE_ENV_PROXY",
    "HTTPS_PROXY",
    "HTTP_PROXY",
    "NO_PROXY",
  ] as const;
  const present = vars
    .map((name) => {
      const value = process.env[name];
      return value && value.length > 0 ? `${name}=set` : null;
    })
    .filter((entry): entry is string => entry !== null);

  if (present.length === 0) {
    return { status: "ok", message: "no proxy env vars set" };
  }

  // Identify which specific proxy host var(s) are set so the warning
  // names what the shell actually has, not a hardcoded string. Order
  // is reporting-only; if both are set, both surface in the message.
  const proxyHostVars = (["HTTPS_PROXY", "HTTP_PROXY"] as const).filter(
    (name) => (process.env[name] ?? "").length > 0,
  );
  const proxyEnabled = process.env.NODE_USE_ENV_PROXY === "1";
  if (proxyHostVars.length > 0 && !proxyEnabled) {
    return {
      status: "warn",
      message: `${present.join(", ")} (${proxyHostVars.join(" / ")} set, NODE_USE_ENV_PROXY not)`,
      hint: "Node 22+ ignores HTTP(S)_PROXY by default. Re-run with NODE_USE_ENV_PROXY=1 if API calls fail with ENETUNREACH or ECONNREFUSED.",
    };
  }
  return { status: "ok", message: present.join(", ") };
}

function checkApiKey(opts: {
  apiKey?: string;
  configDir: string;
  env?: NodeJS.ProcessEnv;
}): CheckOutcome {
  // Take env explicitly so the unit test can inject a clean
  // environment without mutating process.env across cases. Default to
  // the live process env for real runs.
  const env = opts.env ?? process.env;
  if (opts.apiKey?.startsWith("prim_")) {
    return { status: "ok", message: "provided via flag/env (prim_ prefix)" };
  }
  if (opts.apiKey) {
    return {
      status: "warn",
      message: "provided but does not start with prim_",
      hint: "Verify the key is a Primitive API key, not a value from another service.",
    };
  }
  // PRIMITIVE_KEY rename detection. Shared with the general auth
  // resolver (api-client.ts) so the same hint surfaces from any command,
  // not only doctor. Doctor runs the check earlier than the
  // credentials.json branch on purpose: if both PRIMITIVE_KEY and a
  // valid credentials file are present, the credentials file wins
  // silently and the user never sees the rename suggestion, which is
  // the same trap by another name.
  const renameHint = detectPrimitiveKeyEnvMisname(env);
  if (renameHint) {
    return {
      status: "fail",
      message: "PRIMITIVE_KEY is set but the CLI reads PRIMITIVE_API_KEY",
      hint: "Rename your env var, or re-run with PRIMITIVE_API_KEY=$PRIMITIVE_KEY.",
    };
  }
  const credsPath = join(opts.configDir, "credentials.json");
  if (existsSync(credsPath)) {
    let parsed: Record<string, unknown> | null = null;
    let parseError: string | null = null;
    try {
      parsed = JSON.parse(readFileSync(credsPath, "utf8")) as Record<
        string,
        unknown
      >;
    } catch (error) {
      parseError = error instanceof Error ? error.message : String(error);
    }

    if (
      parsed?.auth_method === "user_grant" &&
      typeof parsed.refresh_token === "string" &&
      parsed.refresh_token.length > 0
    ) {
      return {
        status: "ok",
        message: `loaded login as yourself from ${credsPath}`,
      };
    }
    if (
      parsed?.auth_method === "oauth" &&
      typeof parsed.access_token === "string" &&
      parsed.access_token.length > 0
    ) {
      return {
        status: "ok",
        message: `loaded OAuth session from ${credsPath}`,
      };
    }
    if (typeof parsed?.api_key === "string" && parsed.api_key.length > 0) {
      return {
        status: "fail",
        message: `${credsPath} contains legacy API-key login state`,
        hint: "Run `primitive signin` to create saved OAuth credentials. Existing API keys still work with --api-key or PRIMITIVE_API_KEY.",
      };
    }
    if (parsed) {
      // File parsed but had no usable OAuth token. Different cause than a
      // malformed file; surface the distinction so the user knows
      // whether to re-run login or to inspect the file by hand.
      return {
        status: "fail",
        message: `${credsPath} exists but contains no OAuth access_token`,
        hint: "Run `primitive logout` to clear it, then `primitive signin` to recreate.",
      };
    }
    return {
      status: "fail",
      message: `${credsPath} exists but is unreadable or malformed${parseError ? ` (${parseError})` : ""}`,
      hint: "Run `primitive logout` to clear it, then `primitive signin` to recreate.",
    };
  }
  // An agent machine often has no member login at all, only connected agent
  // profiles: point at those instead of signin.
  const profiles = savedAgentProfiles(opts.configDir);
  if (profiles.length > 0) {
    const shown = profiles.slice(0, 5).join(", ");
    return {
      status: "warn",
      message: `no member login or API key; this machine has connected agent profile${profiles.length === 1 ? "" : "s"} ${shown}${profiles.length > 5 ? `, and ${profiles.length - 5} more` : ""}`,
      hint: `Select one to check it: ${AGENT_PROFILE_ENV}=${profiles[0]} ${cliInvocation(process.argv[1])} doctor`,
    };
  }
  return {
    status: "fail",
    message: "no CLI OAuth session or explicit API key found",
    hint: "Run `primitive signin`, pass --api-key explicitly, or export PRIMITIVE_API_KEY=prim_...",
  };
}

/** Names of saved connected agent profiles that load, sorted. */
export function savedAgentProfiles(configDir: string): string[] {
  try {
    return readdirSync(join(agentProfilesDirectory(configDir), "profiles"))
      .filter((name) => {
        try {
          return loadConnectedAgentProfile(configDir, name) !== null;
        } catch {
          return false;
        }
      })
      .sort();
  } catch {
    return [];
  }
}

export async function checkAccount(
  client: PrimitiveApiClient,
): Promise<{ outcome: CheckOutcome; account: Account | null }> {
  try {
    const result = await getAccount({
      client: client.client,
      responseStyle: "fields",
    });
    // Capture once to avoid TS over-narrowing across the truthy +
    // typeof checks; result.error can resolve to never on the third
    // access when the generated union types collapse.
    const apiError: unknown = result.error;
    if (apiError && isGrantRefusal(extractErrorPayload(apiError))) {
      return {
        outcome: {
          status: "warn",
          message: "credential accepted, but its grant cannot read the account",
          hint: "Run `primitive whoami` to see what this credential can do.",
        },
        account: null,
      };
    }
    if (apiError) {
      const errorBody =
        typeof apiError === "object" && apiError !== null
          ? JSON.stringify(apiError).slice(0, 300)
          : String(apiError).slice(0, 300);
      return {
        outcome: {
          status: "fail",
          message: `API rejected the key (${errorBody})`,
          hint: "Run `primitive whoami` for the full error envelope. If the key was rotated, use its new secret; if it was revoked, create a key with `primitive keys create` or in the dashboard.",
        },
        account: null,
      };
    }
    const envelope = result.data as { data?: Account } | undefined;
    const account = envelope?.data ?? null;
    if (!account) {
      return {
        outcome: {
          status: "fail",
          message: "/account returned an empty body",
        },
        account: null,
      };
    }
    return {
      outcome: {
        status: "ok",
        message: `account email ${account.email ?? "not visible to this credential"} (plan: ${account.plan}, id: ${account.id})`,
      },
      account,
    };
  } catch (error) {
    const code =
      error instanceof Error &&
      (error as { cause?: { code?: unknown } }).cause &&
      typeof (error as { cause?: { code?: unknown } }).cause === "object" &&
      typeof (error as { cause: { code?: unknown } }).cause.code === "string"
        ? ((error as { cause: { code: string } }).cause.code as string)
        : undefined;
    const message = error instanceof Error ? error.message : String(error);
    const hint =
      code === "ENETUNREACH" ||
      code === "ECONNREFUSED" ||
      code === "ETIMEDOUT" ||
      code === "EAI_AGAIN"
        ? "Network unreachable. If you're behind a proxy, re-run with NODE_USE_ENV_PROXY=1 and HTTPS_PROXY set. If you're in a container, check that egress to *.primitive.dev is allowed."
        : 'Inspect the error above. `curl https://api.primitive.dev/v1/account -H "Authorization: Bearer $PRIMITIVE_API_KEY"` is the fastest way to bisect CLI vs network.';
    return {
      outcome: {
        status: "fail",
        message: code ? `${message} (${code})` : message,
        hint,
      },
      account: null,
    };
  }
}

async function checkDomains(client: PrimitiveApiClient): Promise<CheckOutcome> {
  try {
    const result = await listDomains({
      client: client.client,
      responseStyle: "fields",
    });
    if (result.error) {
      const status = result.response?.status;
      if (status === 401 || status === 403) {
        const code = (result.error as { error?: { code?: unknown } }).error
          ?.code;
        return {
          status: "skip",
          message: `not checked: this credential cannot list domains (${typeof code === "string" ? code : status})`,
        };
      }
      return {
        status: "warn",
        message: "could not list domains",
        hint: "Run `primitive domains list` for the full error envelope.",
      };
    }
    const envelope = result.data as
      | { data?: Array<{ domain: string; is_active?: boolean }> }
      | undefined;
    const rows = envelope?.data ?? [];
    const active = rows.filter((row) => row.is_active === true);
    if (active.length === 0 && rows.length === 0) {
      return {
        status: "warn",
        message: "no domains on this account yet",
        hint: "A managed `*.primitive.email` subdomain is auto-issued on signup. If this is empty, complete onboarding or check the dashboard.",
      };
    }
    if (active.length === 0) {
      return {
        status: "warn",
        message: `${rows.length} domain(s), none active`,
        hint: "Run `primitive domains verify --id <id>` for any domain you intend to send / receive on.",
      };
    }
    return {
      status: "ok",
      message: `${active.length} active domain(s): ${active.map((row) => row.domain).join(", ")}`,
    };
  } catch (error) {
    return {
      status: "warn",
      message: `listDomains threw: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * A background start that gave up, such as a receiver replacing its lost
 * supervisor, has no terminal to report to. Its saved reason is read
 * offline here, and only while the receiver is not receiving.
 */
function checkReceiverStart(
  configDir: string,
  profileName: string,
): CheckOutcome | null {
  try {
    const receiver = savedReceiver(configDir, profileName);
    if (receiver?.mode !== "native" || !receiver.session) return null;
    const profile = loadConnectedAgentProfile(configDir, profileName);
    if (!profile) return null;
    const listener = backgroundListenStatus({
      configDir,
      scope: notificationScope(profile.api_base_url, profile.api_key),
      threadId: receiver.session,
    });
    // Status leaves the record out once the receiver is healthy and receiving.
    const failure = listener.lastStartFailure;
    if (!failure) return null;
    return {
      status: "warn",
      message: `This profile's receiver is not receiving, and its last background start failed at ${new Date(failure.at).toISOString()} (${failure.reason}${failure.failureCode ? `, ${failure.failureCode}` : ""})`,
      hint: `${listener.detail ? `${listener.detail} ` : ""}Inspect it with \`${receiverStatusCommand(configDir, profileName).command}\`.`,
    };
  } catch {
    // Unreadable local state is for listen --status to explain.
    return null;
  }
}

async function checkAgentPassGrant(params: {
  apiBaseUrl: string;
  apiKey: string;
  configDir: string;
  pass: AgentPassMetadata;
}): Promise<{ outcome: CheckOutcome; syncedPass: AgentPassMetadata }> {
  const { apiBaseUrl, apiKey, configDir, pass } = params;
  const disconnectCmd =
    pass.binding.kind === "profile"
      ? `primitive disconnect --profile ${pass.binding.profile} --local-only`
      : "primitive disconnect --local-only";
  try {
    const response = await fetch(
      `${apiBaseUrl.replace(/\/+$/, "")}/whoami/grant`,
      {
        method: "GET",
        headers: {
          ...cliActivityHeadersFromEnv(),
          authorization: `Bearer ${apiKey}`,
          accept: "application/json",
        },
      },
    );
    const payload = (await response.json().catch(() => null)) as {
      data?: Record<string, unknown>;
      error?: unknown;
    } | null;
    if (!response.ok) {
      const detail =
        payload?.error && typeof payload.error === "object"
          ? JSON.stringify(payload.error).slice(0, 300)
          : `HTTP ${response.status}`;
      const extendHint = pass.manage_url
        ? ` Ask the owner to extend it at ${pass.manage_url}?action=extend&add=4h, or run \`${disconnectCmd}\` to clear the binding.`
        : ` Run \`${disconnectCmd}\` and reconnect with a fresh pass.`;
      return {
        syncedPass: pass,
        outcome: {
          status: "fail",
          message: `Access Pass rejected by API (${detail})`,
          hint: `The Access Pass may have expired or been revoked.${extendHint}`,
        },
      };
    }
    const { pass: syncedPass, permissions } = syncAgentPassMetadataFromGrant({
      configDir,
      pass,
      grantData: payload?.data ?? null,
    });
    return {
      syncedPass,
      outcome: {
        status: "ok",
        message:
          permissions.length > 0
            ? `verified via /whoami/grant (${permissions.length} permission${permissions.length === 1 ? "" : "s"})`
            : "verified via /whoami/grant",
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      syncedPass: pass,
      outcome: {
        status: "fail",
        message: `Could not reach /whoami/grant: ${message}`,
        hint: "Check network connectivity and proxy settings.",
      },
    };
  }
}

class DoctorCommand extends Command {
  static description =
    `Run a one-shot environment health check: Node version, proxy env, CLI auth resolution, /account reachability, and verified-domain status. With PRIMITIVE_AGENT_PROFILE selected, reports saved identity offline and points to whoami and exact listener status instead of account-only checks. Prints actionable hints for each warning or failure.`;

  static summary =
    "Check the local environment and live API for common problems";

  static examples = [
    "<%= config.bin %> doctor",
    "<%= config.bin %> doctor --api-key prim_...",
  ];

  static flags = {
    "api-key": Flags.string({
      description:
        "Primitive API key override (defaults to PRIMITIVE_API_KEY or saved OAuth login credentials)",
      env: "PRIMITIVE_API_KEY",
    }),
    "api-base-url": Flags.string({
      description:
        "Override the primary API base URL. Internal testing only; not documented to customers.",
      env: "PRIMITIVE_API_BASE_URL",
      hidden: true,
    }),
    json: Flags.boolean({
      description:
        "Print the checks as one JSON document on stdout (ok, warnings and each check's label, status, message and hint) instead of the readable checklist",
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(DoctorCommand);

    const rows: CheckRow[] = [];

    rows.push({ label: "Node version", outcome: checkNode() });
    rows.push({ label: "Proxy env", outcome: checkProxy() });

    const lockState = readCliLockState(this.config.configDir);
    if (lockState.status === "locked") {
      rows.push({
        label: "Global auth lock",
        outcome: {
          status: "ok",
          message: `Locked since ${lockState.lockedAt} (only Access Passes and connected profiles allowed; unlock with \`primitive unlock --for 15m\`)`,
        },
      });
    } else if (lockState.status === "temporarily_unlocked") {
      rows.push({
        label: "Global auth lock",
        outcome: {
          status: "warn",
          message: `Temporarily unlocked until ${lockState.unlockedUntil} (auto-relocks)`,
          hint: "Run `primitive lock` to re-lock earlier.",
        },
      });
    }

    let resolvedAuth: ReturnType<typeof resolveCliAuth> | null = null;
    let authError: string | null = null;
    try {
      resolvedAuth = resolveCliAuth({
        apiKey: flags["api-key"],
        apiBaseUrl: flags["api-base-url"],
        configDir: this.config.configDir,
      });
    } catch (error) {
      if (
        error instanceof AgentPassAuthError ||
        error instanceof CliAuthLockedError
      ) {
        authError = error.message;
      } else {
        throw error;
      }
    }

    const connected = resolvedAuth?.connectedAgent;
    const activePass = resolvedAuth?.agentPass;
    const apiKeyCheck: CheckOutcome = authError
      ? {
          status: "fail",
          message: authError,
        }
      : connected
        ? {
            status: "warn",
            message: `Saved connected profile ${connected.profileName} for ${connected.agentAddress} (offline; live authentication and receiving not verified)`,
            hint: `Use \`${AGENT_PROFILE_ENV}=${connected.profileName} ${cliInvocation(process.argv[1])} whoami --json\` for saved identity and \`${
              receiverStatusCommand(
                this.config.configDir,
                connected.profileName,
              ).command
            }\` for this profile's receiver.`,
          }
        : activePass
          ? {
              status: "ok",
              message: `Access Pass "${activePass.label}" (${activePass.mode}, expires ${activePass.expires_at})`,
            }
          : checkApiKey({
              apiKey: flags["api-key"],
              configDir: this.config.configDir,
            });
    rows.push({ label: "Auth", outcome: apiKeyCheck });
    const receiverStart = connected
      ? checkReceiverStart(this.config.configDir, connected.profileName)
      : null;
    if (receiverStart) rows.push({ label: "Receiver", outcome: receiverStart });

    // Only run the live checks if we have a key to authenticate with.
    // Reporting the network-failure case without a key would just
    // confuse the user; the missing-key row above already covers it.
    if (!connected && apiKeyCheck.status !== "fail") {
      if (activePass && resolvedAuth?.apiKey) {
        const { outcome: grantOutcome, syncedPass } = await checkAgentPassGrant(
          {
            apiBaseUrl: resolvedAuth.apiBaseUrl,
            apiKey: resolvedAuth.apiKey,
            configDir: this.config.configDir,
            pass: activePass,
          },
        );
        const authRow = rows.find((r) => r.label === "Auth");
        if (authRow) {
          authRow.outcome = {
            status: "ok",
            message: `Access Pass "${syncedPass.label}" (${syncedPass.mode}, expires ${syncedPass.expires_at})`,
          };
        }
        rows.push({ label: "API auth", outcome: grantOutcome });
      } else {
        const { apiClient, auth } = await createAuthenticatedCliApiClient({
          apiKey: flags["api-key"],
          apiBaseUrl: flags["api-base-url"],
          configDir: this.config.configDir,
        });
        // resolveCliAuth's apiKey is typed as string | undefined; we
        // narrowed the failure case via apiKeyCheck above, so the
        // undefined branch shouldn't fire in practice. Skip the live
        // checks defensively rather than passing "" to the API.
        if (auth.apiKey !== undefined) {
          const accountCheck = await checkAccount(apiClient);
          rows.push({ label: "API auth", outcome: accountCheck.outcome });

          if (accountCheck.outcome.status === "ok") {
            const domainsOutcome = await checkDomains(apiClient);
            rows.push({ label: "Domains", outcome: domainsOutcome });
          }
        }
      }
    }

    if (flags.json) {
      // `ok` agrees with the exit code: true unless a check failed. Warnings
      // (an offline-only profile check, say) are counted separately. A failed
      // run says which checks failed in `error`, as a failed command does.
      const failed = rows.filter((row) => row.outcome.status === "fail");
      const summary = {
        ok: failed.length === 0,
        warnings: rows.filter((row) => row.outcome.status === "warn").length,
        checks: rows.map(({ label, outcome }) => ({
          label,
          status: outcome.status,
          message: outcome.message,
          ...("hint" in outcome && outcome.hint ? { hint: outcome.hint } : {}),
        })),
        ...(failed.length > 0
          ? {
              error: {
                message: `${failed.length} ${failed.length === 1 ? "check" : "checks"} failed: ${failed.map((row) => row.label).join(", ")}.`,
              },
            }
          : {}),
      };
      this.log(JSON.stringify(summary, null, 2));
    } else {
      // The checklist alone, without the JSON of the same checks after it.
      for (const row of rows) {
        this.log(renderRow(row));
        if ("hint" in row.outcome && row.outcome.hint) {
          this.log(`       hint: ${row.outcome.hint}`);
        }
      }
    }

    if (rows.some((row) => row.outcome.status === "fail")) {
      process.exitCode = 1;
    }
  }
}

export default DoctorCommand;

export type { CheckOutcome, CheckRow };
// Exported for unit testing. The pure helpers (formatters and the
// proxy / node-version checks) get isolated coverage so the oclif
// run() lifecycle doesn't have to be stood up for every case.
export { checkApiKey, checkNode, checkProxy, renderRow };
