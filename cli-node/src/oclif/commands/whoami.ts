import { Command, Errors, Flags } from "@oclif/core";
import type {
  Account,
  CallerIdentity,
  GetOwnGrantResponses,
  GrantDescription,
  PermissionCheck,
} from "@primitivedotdev/api-core";
import {
  getAccount,
  getOwnGrant,
  listDomains,
} from "@primitivedotdev/api-core";
import { cliActivityHeadersFromEnv } from "../activity-context.js";
import { receiverStatusCommand } from "../agent-connect.js";
import { cliInvocation } from "../agent-identity-suggestions.js";
import { syncAgentPassMetadataFromGrant } from "../agent-pass.js";
import { createAuthenticatedCliApiClient } from "../api-client.js";
import {
  API_BASE_URL_FLAG_DESCRIPTION,
  extractErrorPayload,
  isGrantRefusal,
  runWithTiming,
  surfaceUnauthorizedHint,
  TIME_FLAG_DESCRIPTION,
  writeErrorWithHints,
} from "../api-command.js";
import { mailReach } from "../empty-mail-hint.js";
import {
  failedSessionRegistration,
  registrationSummaryLine,
} from "../registration-log.js";
import { isConnectedChatCredential } from "../scoped-chat.js";
import { guardedSession } from "../session-address-guard.js";
import { agentIdentitySource } from "../session-agent-env.js";
import { isBuiltInRoleKey } from "../user-grant.js";

// `primitive whoami` is the credentials smoke test. Default output stays
// intentionally sparse so routine auth checks do not expose account internals;
// --json keeps the full account payload available for explicit scripting.
//
// The managed inbox line answers "where do I send mail TO this account?",
// a question the API surfaces nowhere else right now (`account get` does
// not include it). For agents that just completed `verify-signup`,
// it removes the post-signup hunt for the assigned *.primitive.email
// domain that drove the original AGX pain.

type GeneratedApiClient = Awaited<
  ReturnType<typeof createAuthenticatedCliApiClient>
>["apiClient"]["client"];

/**
 * `GET /whoami` with its grant query parameters. A server without grants
 * ignores them and answers without `grant` or `check`.
 */
export async function fetchCallerIdentity(
  client: GeneratedApiClient,
  query: Record<string, string>,
  options: { fetch?: typeof fetch; signal?: AbortSignal } = {},
): Promise<{ identity: CallerIdentity | null; error: unknown }> {
  const result = await client.get<
    { 200: { success: true; data: CallerIdentity } },
    unknown,
    false
  >({
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    query,
    responseStyle: "fields",
    security: [{ scheme: "bearer", type: "http" }],
    url: "/whoami",
  });
  if (result.error) return { identity: null, error: result.error };
  const identity =
    (result.data as { data?: CallerIdentity } | undefined)?.data ?? null;
  return { identity, error: null };
}

type GrantLineFields = Pick<
  GrantDescription,
  "credential_kind" | "expires_at" | "grant_type" | "mail_scope" | "template"
> & { permissions: readonly string[] };

/** How many rule ids the Grant line names before it says how many more. */
const GRANT_LINE_RULES = 3;

/** Rule ids for the Grant line: the first few, then how many more. */
function ruleIdList(rules: readonly string[]): string {
  const shown = rules.slice(0, GRANT_LINE_RULES);
  const rest = rules.length - shown.length;
  const all = rest > 0 ? [...shown, `${rest} more`] : shown;
  return all.length <= 1
    ? (all[0] ?? "")
    : `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`;
}

/**
 * The mail a grant reaches, for the Grant line. A key cannot read email
 * rules, so a scope that lists them names them by id. A rule grants mail it
 * matches as the mail arrives, while the rule is active, and the key reads it
 * only while the rule stays active.
 */
function grantScopeText(scope: unknown): string {
  // An older server that describes no scope: as before.
  if (scope === undefined) return "all mail in the organization";
  const reach = mailReach(scope);
  switch (reach.kind) {
    case "org":
      return "all mail in the organization";
    case "unreadable":
      return "a mail scope the server could not read, so no mail";
    case "none":
      return "no mail through its grant, which names no mailbox, domain or email rule";
    case "rules_only":
    case "mailboxes": {
      if (reach.rules.length === 0) return "a narrowed mail scope";
      const granted =
        reach.rules.length === 1
          ? `mail that email rule ${ruleIdList(reach.rules)} granted, while it stays active`
          : `mail that email rules ${ruleIdList(reach.rules)} granted, while each stays active`;
      const more =
        reach.rules.length > GRANT_LINE_RULES
          ? " (`primitive whoami --json --grant` lists every rule)"
          : "";
      return reach.kind === "mailboxes"
        ? `a narrowed mail scope, plus ${granted}${more}`
        : `${granted}${more}`;
    }
    default:
      return "a narrowed mail scope";
  }
}

function formatGrant(
  grant: GrantLineFields,
  keyId: string | null | undefined = null,
): string[] {
  const what = grant.template
    ? `template ${grant.template}`
    : `${grant.grant_type ?? "grant"} with ${grant.permissions.length} permissions`;
  const credential = keyId
    ? `${grant.credential_kind}, key id ${keyId}`
    : grant.credential_kind;
  const lines = [
    `Grant: ${what}, ${grantScopeText(grant.mail_scope)} (${credential})`,
  ];
  if (grant.expires_at) lines.push(`Credential expires: ${grant.expires_at}`);
  return lines;
}

/** Lines describing the caller's organization, role and grant. */
export function formatGrantLines(
  identity: CallerIdentity,
  options: { orgName?: string | null; userLogin?: boolean } = {},
): string[] {
  const lines: string[] = [];
  const org = options.orgName
    ? `${options.orgName} (${identity.org_id})`
    : identity.org_id;
  lines.push(`Organization: ${org}`);
  // GET /whoami's role is the built-in role the request runs as, not the
  // role the organization assigned: a template or custom role shows as the
  // largest built-in role it fully includes, or member when it includes
  // none (where the CLI login says restricted). Only a person has a role;
  // for anything else the grant says what the credential does.
  if (isPersonIdentity(identity)) {
    lines.push(
      identity.role === "member"
        ? "Built-in role: member (also shown for a template or custom role that does not fully include member; the Grant line is what this login can do)"
        : isBuiltInRoleKey(identity.role)
          ? `Built-in role: ${identity.role}`
          : `Role key: ${identity.role}`,
    );
  }
  const grant = identity.grant as GrantDescription | null | undefined;
  if (grant) lines.push(...formatGrant(grant, identity.key_id));
  if (options.userLogin) {
    lines.push(
      "Signed in as yourself. Switch organizations with `primitive org use <org>`.",
    );
  }
  return lines;
}

export function formatPermissionCheck(check: PermissionCheck): string {
  if (check.allow) return `${check.permission}: allowed`;
  return `${check.permission}: not allowed${check.reason ? ` (${check.reason})` : ""}`;
}

type IdentityFields = Pick<
  CallerIdentity,
  "auth_method" | "key_id" | "member_address" | "member_address_suggestion"
>;

/** Whether GET /whoami answered for an API key. */
function isKeyIdentity(
  identity: Partial<Pick<CallerIdentity, "auth_method" | "key_id">>,
): boolean {
  return Boolean(identity.key_id) || identity.auth_method === "api_key";
}

/** Whether GET /whoami answered for a person's own session or OAuth login. */
const PERSON_AUTH_METHODS = new Set(["oauth", "session", "dashboard_bridge"]);
function isPersonIdentity(
  identity: Partial<Pick<CallerIdentity, "auth_method" | "key_id">>,
): boolean {
  return (
    !isKeyIdentity(identity) &&
    typeof identity.auth_method === "string" &&
    PERSON_AUTH_METHODS.has(identity.auth_method)
  );
}

/** What the summary's first line says about who is calling. */
function identityLine(identity: IdentityFields | null): string {
  // Say only what the server reported: no answer, no claim about an address.
  if (!identity || identity.member_address === undefined) {
    return "Authenticated";
  }
  if (identity.member_address) {
    return `Authenticated as ${identity.member_address.address} (your member address)`;
  }
  if (isKeyIdentity(identity)) {
    return "Authenticated (API keys have no member address)";
  }
  if (!isPersonIdentity(identity)) {
    return "Authenticated (this credential has no member address)";
  }
  const claim = identity.member_address_suggestion
    ? `; \`primitive account provision-member-address --address ${identity.member_address_suggestion}\` sets one`
    : "";
  return `Authenticated (you have no member address in this organization${claim})`;
}

// The account id is the organization's id. Its name comes from the saved
// OAuth login (recorded at sign-in); an API key alone carries no name.
// The account's email is the email the account was opened with, which is
// not necessarily the caller's: the caller is named by their own member
// address, from GET /whoami, when the server reports one.
export function formatWhoamiSummary(
  account: Account,
  managedInboxDomain: string | null,
  orgName: string | null = null,
  identity: IdentityFields | null = null,
): string {
  const lines = [
    identityLine(identity),
    orgName
      ? `Organization: ${orgName} (${account.id})`
      : `Organization id: ${account.id}`,
    ...(account.email
      ? [
          `Account email: ${account.email} (the email the account was opened with)`,
        ]
      : []),
    `Plan: ${account.plan}`,
  ];
  if (managedInboxDomain) {
    lines.push(`Managed inbox: any-local-part@${managedInboxDomain}`);
  }
  return lines.join("\n");
}

type OwnGrant = GetOwnGrantResponses[200]["data"];

/** `GET /whoami/grant`, which any credential may ask about itself. */
async function fetchOwnGrant(
  client: GeneratedApiClient,
): Promise<OwnGrant | null> {
  try {
    const result = await getOwnGrant({ client, responseStyle: "fields" });
    if (result.error) return null;
    return (result.data as { data?: OwnGrant } | undefined)?.data ?? null;
  } catch {
    return null;
  }
}

/** The summary for a valid credential whose grant cannot read the account. */
export function formatOwnGrantSummary(
  own: OwnGrant,
  orgName: string | null,
): string {
  return [
    "Authenticated. This credential cannot read the account (it lacks org:read).",
    orgName
      ? `Organization: ${orgName} (${own.org_id})`
      : `Organization id: ${own.org_id}`,
    ...(own.grant ? formatGrant(own.grant as GrantLineFields, own.key_id) : []),
  ].join("\n");
}

class WhoamiCommand extends Command {
  static description =
    `Print the account currently authenticated by saved OAuth credentials or an explicit API key. For account credentials this is a live credentials smoke test. Use account whoami for the authenticated caller, their assigned member address and an address suggestion; account provision-member-address --address <email> saves your chosen personal address.

  With PRIMITIVE_AGENT_PROFILE selected, print the saved connected-agent identity offline, with no API call. The first line is the agent's email address alone; --json adds address, profile and source (session_hook when the selected profile is this Claude Code session's own agent exported by the session start hook, env otherwise). This does not verify live authentication, app pairing, or listener readiness. Inspect the receiver separately: the output names the command for the profile's receiver mode (agent connect --status for Claude hook and poll receivers, listen --status --notify-session for a native listener).

  The default output is a concise human summary. Pass --json for the full /account response or the explicit offline connected-agent identity envelope.`;

  static summary = "Print the live account or saved connected-agent identity";

  static examples = [
    "<%= config.bin %> whoami",
    "<%= config.bin %> whoami --api-key prim_...",
    "<%= config.bin %> whoami --json | jq .id",
    "PRIMITIVE_AGENT_PROFILE=work <%= config.bin %> whoami --json",
  ];

  static flags = {
    "api-key": Flags.string({
      description:
        "Primitive API key override (defaults to PRIMITIVE_API_KEY or saved OAuth login credentials)",
      env: "PRIMITIVE_API_KEY",
    }),
    "api-base-url": Flags.string({
      description: API_BASE_URL_FLAG_DESCRIPTION,
      env: "PRIMITIVE_API_BASE_URL",
      hidden: true,
    }),
    json: Flags.boolean({
      description:
        "Print the account JSON response, or the saved connected identity marked verification: offline. Never prints credentials.",
    }),
    grant: Flags.boolean({
      description:
        "With --json, add `grant`: the organization, role and grant of this credential. The summary shows them when the server reports them; only a person's own login has a role line.",
    }),
    check: Flags.string({
      description:
        "Ask whether this credential may use a permission, such as mail:send. Prints the decision and exits 1 when it is not allowed. Nothing is enforced by asking.",
    }),
    resource: Flags.string({
      description:
        "With --check, the resource to check against, as function:<id>, domain:<id>, endpoint:<id> or route:<id>.",
      dependsOn: ["check"],
    }),
    time: Flags.boolean({
      description: TIME_FLAG_DESCRIPTION,
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(WhoamiCommand);

    await runWithTiming(flags.time, async () => {
      const { apiClient, auth, baseUrlOverridden } =
        await createAuthenticatedCliApiClient({
          apiKey: flags["api-key"],
          apiBaseUrl: flags["api-base-url"],
          configDir: this.config.configDir,
        });

      if (auth.connectedAgent && flags.check !== undefined) {
        throw new Errors.CLIError(
          "--check needs a live account credential. A selected connected-agent profile is shown offline; rerun with `PRIMITIVE_AGENT_PROFILE=` in front of the command to check the member login.",
          { exit: 1 },
        );
      }
      if (auth.connectedAgent) {
        const identity = auth.connectedAgent;
        const statusCommand = `${cliInvocation(process.argv[1])} agent connect --profile ${identity.profileName} --status --json`;
        const receiver = receiverStatusCommand(
          this.config.configDir,
          identity.profileName,
        );
        const guidance = `Saved identity only. Live authentication, app pairing, and receiving readiness are not verified. Inspect the ${
          receiver.mode === "external"
            ? "Claude hook receiver"
            : receiver.mode === "poll"
              ? "poll receiver"
              : "receiver"
        } with \`${receiver.command}\`.`;
        const source = agentIdentitySource(identity);
        const selectedBy =
          source === "session_hook"
            ? `this Claude Code session's start hook (PRIMITIVE_AGENT_PROFILE=${identity.profileName})`
            : `PRIMITIVE_AGENT_PROFILE=${identity.profileName}`;
        this.log(
          flags.json
            ? JSON.stringify(
                {
                  address: identity.agentAddress,
                  profile: identity.profileName,
                  source,
                  auth_method: "agent_connection",
                  verification: "offline",
                  identity,
                  status_command: statusCommand,
                  guidance,
                },
                null,
                2,
              )
            : `${identity.agentAddress}\nSelected by: ${selectedBy}. Prefix a command with \`PRIMITIVE_AGENT_PROFILE=\` to run it as the member login instead.\nSaved connected-agent profile: ${identity.profileName}\nAgent address: ${identity.agentAddress}\nOwner personal address (send reports here): ${identity.ownerMemberAddress ?? "unknown; reply to the member who wrote to you"}\nControl address (setup and presence only): ${identity.ownerAddress}\nAPI origin: ${identity.apiBaseUrl}\n${guidance}\nSaved profile status: ${statusCommand}`,
        );
        return;
      }
      if (auth.agentPass && flags.check === undefined) {
        let response: Response;
        try {
          response = await fetch(
            `${auth.apiBaseUrl.replace(/\/+$/, "")}/whoami/grant`,
            {
              method: "GET",
              headers: {
                ...cliActivityHeadersFromEnv(),
                authorization: `Bearer ${auth.apiKey ?? ""}`,
                accept: "application/json",
              },
            },
          );
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          throw new Errors.CLIError(
            `Could not reach /whoami/grant: ${detail}`,
            { exit: 1 },
          );
        }
        const payload = (await response.json().catch(() => null)) as {
          data?: Record<string, unknown>;
          error?: unknown;
        } | null;
        if (!response.ok) {
          const errorPayload = extractErrorPayload(
            payload ?? { message: `HTTP ${response.status}` },
          );
          writeErrorWithHints(errorPayload, response, { auth });
          process.exitCode = 1;
          return;
        }
        const grant = payload?.data ?? null;
        const { pass, permissions: perms } = syncAgentPassMetadataFromGrant({
          configDir: this.config.configDir,
          pass: auth.agentPass,
          grantData: grant,
        });
        const revokeCommand =
          pass.binding.kind === "profile"
            ? `primitive disconnect --profile ${pass.binding.profile}`
            : "primitive disconnect";
        if (flags.json) {
          this.log(
            JSON.stringify(
              {
                auth_method: "agent_pass",
                pass,
                grant,
                skill_command: "primitive skill",
                revoke_command: revokeCommand,
              },
              null,
              2,
            ),
          );
          return;
        }
        const lines = [
          `Authenticated with Access Pass "${pass.label}" (${pass.mode})`,
          `Expires at: ${pass.expires_at}`,
          `API origin: ${auth.apiBaseUrl}`,
        ];
        if (pass.slice_summary) lines.push(`Scope: ${pass.slice_summary}`);
        if (pass.manage_url) {
          lines.push(`Manage / extend / promote: ${pass.manage_url}`);
        }
        if (perms.length > 0) lines.push(`Permissions: ${perms.join(", ")}`);
        lines.push("Live scoped skill: `primitive skill`");
        lines.push(`Disconnect and revoke: ${revokeCommand}`);
        this.log(lines.join("\n"));
        return;
      }
      if (isConnectedChatCredential(auth.apiKey)) {
        throw new Errors.CLIError(
          "This connection credential cannot inspect an account. Select its saved profile with PRIMITIVE_AGENT_PROFILE to inspect the connected identity offline.",
          { exit: 1 },
        );
      }

      if (flags.check !== undefined) {
        const check = flags.check.trim();
        if (!/^[a-z][a-z0-9_.]*:[a-z][a-z0-9_]*$/.test(check)) {
          throw new Errors.CLIError(
            `--check ${JSON.stringify(flags.check)} is not a permission. Permissions look like \`mail:send\`.`,
            { exit: 2 },
          );
        }
        const { identity, error } = await fetchCallerIdentity(
          apiClient.client,
          {
            check,
            ...(flags.resource ? { resource: flags.resource.trim() } : {}),
          },
        );
        if (error) {
          const errorPayload = extractErrorPayload(error);
          writeErrorWithHints(errorPayload);
          surfaceUnauthorizedHint({
            auth,
            baseUrlOverridden,
            configDir: this.config.configDir,
            payload: errorPayload,
          });
          process.exitCode = 1;
          return;
        }
        const decision = identity?.check;
        if (!decision) {
          throw new Errors.CLIError(
            "This Primitive server does not answer permission checks.",
            { exit: 1 },
          );
        }
        this.log(
          flags.json
            ? JSON.stringify(decision, null, 2)
            : formatPermissionCheck(decision),
        );
        if (!decision.allow) process.exitCode = 1;
        return;
      }

      const result = await getAccount({
        client: apiClient.client,
        responseStyle: "fields",
      });

      if (result.error) {
        const errorPayload = extractErrorPayload(result.error);
        // A narrowed credential may be refused the account and still be
        // valid: report what it can do instead of failing the smoke test.
        const own = isGrantRefusal(errorPayload)
          ? await fetchOwnGrant(apiClient.client)
          : null;
        if (own) {
          const orgName =
            auth.credentials?.org_id === own.org_id
              ? (auth.credentials.org_name ?? null)
              : null;
          this.log(
            flags.json
              ? JSON.stringify(
                  { account: null, ...own, org_name: orgName },
                  null,
                  2,
                )
              : formatOwnGrantSummary(own, orgName),
          );
          return;
        }
        writeErrorWithHints(errorPayload);
        surfaceUnauthorizedHint({
          auth,
          baseUrlOverridden,
          configDir: this.config.configDir,
          payload: errorPayload,
        });
        process.exitCode = 1;
        return;
      }

      const envelope = result.data as { data?: Account } | undefined;
      const account = envelope?.data;
      if (!account) {
        process.stderr.write(
          "Server returned an empty account body; this should not happen for a valid key.\n",
        );
        throw new Errors.CLIError("unexpected empty response");
      }

      // Best-effort managed inbox lookup. Failure here MUST NOT take
      // whoami down: it is the credentials smoke test and people rely
      // on the exit code. If domains can't be listed (network blip,
      // brand-new account with no rows yet, an entitlement gate landing
      // here later), we silently drop the inbox line and let the
      // primary auth check stand.
      let managedInboxDomain: string | null = null;
      try {
        const domainsResult = await listDomains({
          client: apiClient.client,
          responseStyle: "fields",
        });
        if (!domainsResult.error) {
          // listDomains has no queryParams in the operation manifest:
          // the server returns the full domain set in one response, no
          // pagination cursor to follow. (Confirmed against
          // packages/api-core/src/openapi/operations.generated.ts.) So
          // a single fetch is the full set, and rows.find covers any
          // managed zone the account owns.
          const domainsEnvelope = domainsResult.data as
            | {
                data?: Array<{
                  domain: string;
                  managed_zone: string | null;
                  verified: boolean;
                }>;
              }
            | undefined;
          const rows = domainsEnvelope?.data ?? [];
          const managed = rows.find(
            (row) => row.verified && row.managed_zone !== null,
          );
          managedInboxDomain = managed?.domain ?? null;
        }
      } catch {
        // see comment above; keep going without the inbox line
      }

      const orgName =
        auth.credentials?.org_id === account.id
          ? (auth.credentials.org_name ?? null)
          : null;
      // This session's own registration failed: say why here, so nobody
      // has to open the private profile files to find out.
      const session = guardedSession(undefined, process.env);
      let registration: ReturnType<typeof failedSessionRegistration> = null;
      try {
        registration = session
          ? failedSessionRegistration(this.config.configDir, session)
          : null;
      } catch {
        registration = null;
      }

      // Best effort, like the managed inbox: the organization, role and
      // grant. An older server answers without `grant`; any failure only
      // drops these lines.
      // Skipped for --json without --grant, whose output does not use it.
      let identity: CallerIdentity | null = null;
      if (!flags.json || flags.grant) {
        try {
          identity = (
            await fetchCallerIdentity(apiClient.client, { include: "grant" })
          ).identity;
        } catch {
          identity = null;
        }
      }

      if (flags.json) {
        this.log(
          JSON.stringify(
            {
              ...account,
              managed_inbox_domain: managedInboxDomain,
              org_name: orgName,
              ...(registration ? { session_registration: registration } : {}),
              ...(flags.grant
                ? {
                    grant: identity?.grant ?? null,
                    org_id: identity?.org_id ?? null,
                    role: identity?.role ?? null,
                  }
                : {}),
            },
            null,
            2,
          ),
        );
        return;
      }

      const summary = [
        formatWhoamiSummary(account, managedInboxDomain, orgName, identity),
      ];
      // Only where the server reports a grant, so the summary from a server
      // without grants reads exactly as before. The organization is already
      // on the summary's second line.
      if (identity?.grant) {
        summary.push(
          ...formatGrantLines(identity, {
            orgName: auth.credentials?.org_name ?? null,
            userLogin: auth.credentials?.auth_method === "user_grant",
          }).filter((line) => !line.startsWith("Organization:")),
        );
      }
      this.log(summary.join("\n"));
      if (registration) this.log(registrationSummaryLine(registration));
    });
  }
}

export default WhoamiCommand;
