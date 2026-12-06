import { hostname } from "node:os";
import { Command, Errors, Flags } from "@oclif/core";
import type {
  CliLoginPollResult,
  CliLoginStartResult,
} from "@primitivedotdev/api-core";
import {
  getAccount,
  PrimitiveApiClient,
  pollCliLogin,
  startCliLogin,
} from "@primitivedotdev/api-core";
import {
  createCliApiClient,
  refreshStoredCliCredentials,
  resolveCliApiRequestConfig,
} from "../api-client.js";
import {
  API_ERROR_CODES,
  extractErrorCode,
  extractErrorPayload,
  writeErrorWithHints,
} from "../api-command.js";
import {
  acquireCliCredentialsLock,
  cliAccessTokenExpiresAt,
  credentialsPath,
  deleteCliCredentials,
  loadCliCredentials,
  type StoredCliCredentials,
  saveCliCredentials,
} from "../auth.js";
import {
  canOfferCopyHotkey,
  formatBrowserLoginInstructions,
  listenForCopyHotkey,
  openBrowser,
} from "../browser-login-prompt.js";
import { deleteChatState } from "../chat-state.js";
import { waitForRegistrations } from "../registration-log.js";

const MAX_CLI_LOGIN_POLL_INTERVAL_SECONDS = 60;
/** How long a login waits for an in-flight agent registration on this machine. */
const REGISTRATION_WAIT_MS = 15_000;

function cliError(message: string): Errors.CLIError {
  return new Errors.CLIError(message, { exit: 1 });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function unwrapData<T>(value: unknown): T | null {
  const envelope = value as { data?: T } | null | undefined;
  return envelope?.data ?? null;
}

function retryAfterSeconds(result: unknown): number | null {
  const response = (result as { response?: Response }).response;
  const raw = response?.headers.get("retry-after");
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

// Returned by the device-login poll when the signed-in account's email
// must be changed before a CLI session can be issued. Terminal: polling
// again cannot succeed until the account is updated in the browser.
export const SIGN_IN_EMAIL_CHANGE_REQUIRED = "sign_in_email_change_required";

const SIGN_IN_EMAIL_CHANGE_REQUIRED_FALLBACK =
  "Your Primitive sign-in email is on a domain Primitive receives mail for. Change it to an external address in the browser, then log in again.";

function errorMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const inner = (payload as { error?: unknown }).error;
  const source =
    inner && typeof inner === "object" ? (inner as object) : payload;
  const message = (source as { message?: unknown }).message;
  return typeof message === "string" && message.trim() !== ""
    ? message.trim()
    : null;
}

type CliLoginPollResponse = {
  data?: unknown;
  error?: unknown;
  response?: Response;
};

export async function pollCliLoginUntilApproved(params: {
  poll: (deviceCode: string) => Promise<CliLoginPollResponse>;
  retryCommand: string;
  sleep?: (ms: number) => Promise<void>;
  start: Pick<CliLoginStartResult, "device_code" | "expires_in" | "interval">;
}): Promise<CliLoginPollResult> {
  const wait = params.sleep ?? sleep;
  const { retryCommand, start } = params;
  const deadline = Date.now() + start.expires_in * 1000;
  let interval = Math.min(
    Math.max(1, start.interval),
    MAX_CLI_LOGIN_POLL_INTERVAL_SECONDS,
  );
  let nextPollDelay = 1;
  let transientFailures = 0;

  while (Date.now() < deadline) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;
    await wait(Math.min(nextPollDelay * 1000, remainingMs));
    nextPollDelay = interval;

    let polled: CliLoginPollResponse;
    try {
      polled = await params.poll(start.device_code);
    } catch (error) {
      if (
        error instanceof Errors.CLIError ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        throw error;
      }
      transientFailures += 1;
      nextPollDelay = Math.min(
        interval * 2 ** Math.min(transientFailures - 1, 3),
        MAX_CLI_LOGIN_POLL_INTERVAL_SECONDS,
      );
      continue;
    }

    if (polled.data) {
      const login = unwrapData<CliLoginPollResult>(polled.data);
      if (!login) {
        throw cliError("Primitive API returned an empty CLI poll response.");
      }
      return login;
    }

    const payload = extractErrorPayload(polled.error);
    const code = extractErrorCode(payload);
    if (code === API_ERROR_CODES.authorizationPending) {
      transientFailures = 0;
      nextPollDelay = interval;
      continue;
    }
    if (code === API_ERROR_CODES.slowDown) {
      transientFailures = 0;
      interval = Math.min(
        retryAfterSeconds(polled) ?? interval + 5,
        MAX_CLI_LOGIN_POLL_INTERVAL_SECONDS,
      );
      nextPollDelay = interval;
      continue;
    }
    if (code === SIGN_IN_EMAIL_CHANGE_REQUIRED) {
      throw new Errors.CLIError(
        errorMessage(payload) ?? SIGN_IN_EMAIL_CHANGE_REQUIRED_FALLBACK,
        { code: SIGN_IN_EMAIL_CHANGE_REQUIRED, exit: 1 },
      );
    }
    if (code === API_ERROR_CODES.accessDenied) {
      throw cliError("Primitive CLI login was denied in the browser.");
    }
    if (code === API_ERROR_CODES.expiredToken) {
      throw cliError(
        `Primitive CLI login expired. Run \`primitive ${retryCommand}\` again.`,
      );
    }
    if (code === API_ERROR_CODES.invalidDeviceCode) {
      throw cliError(
        `Primitive CLI login device code is invalid. Run \`primitive ${retryCommand}\` again.`,
      );
    }

    const status = polled.response?.status ?? 0;
    const isTransientNetworkError =
      polled.response === undefined &&
      polled.error instanceof Error &&
      polled.error.name !== "AbortError";
    if (
      isTransientNetworkError ||
      status === 408 ||
      status === 429 ||
      status >= 500
    ) {
      transientFailures += 1;
      nextPollDelay = Math.min(
        retryAfterSeconds(polled) ??
          interval * 2 ** Math.min(transientFailures - 1, 3),
        MAX_CLI_LOGIN_POLL_INTERVAL_SECONDS,
      );
      continue;
    }

    writeErrorWithHints(payload);
    throw cliError("Primitive CLI login failed while polling for approval.");
  }

  throw cliError(
    `Primitive CLI login expired. Run \`primitive ${retryCommand}\` again.`,
  );
}

type ExistingLoginStatus =
  | { status: "valid" }
  | { status: "removed_stale" }
  | { status: "blocked"; message: string; payload: unknown };

export async function checkExistingLogin(params: {
  apiBaseUrl?: string;
  configDir: string;
  credentials: StoredCliCredentials;
  credentialsLockHeld?: boolean;
  checkAccount?: (
    apiClient: PrimitiveApiClient,
  ) => Promise<{ error?: unknown }>;
}): Promise<ExistingLoginStatus> {
  const requestConfig = resolveCliApiRequestConfig({
    apiBaseUrl: params.apiBaseUrl,
    configDir: params.configDir,
  });
  const probeApiBaseUrl =
    requestConfig.apiBaseUrl ?? params.credentials.api_base_url;
  let credentials = params.credentials;
  try {
    credentials = await refreshStoredCliCredentials({
      apiBaseUrl: probeApiBaseUrl,
      configDir: params.configDir,
      credentials,
      credentialsLockHeld: params.credentialsLockHeld,
      headers: requestConfig.headers,
    });
  } catch (error) {
    if (loadCliCredentials(params.configDir) === null) {
      return { status: "removed_stale" };
    }
    return {
      status: "blocked",
      payload: error,
      message:
        "A saved Primitive CLI OAuth session exists, but the CLI could not refresh it. Run `primitive logout` before logging in again.",
    };
  }

  const apiClient = new PrimitiveApiClient({
    apiKey: credentials.access_token,
    apiBaseUrl: probeApiBaseUrl,
    headers: requestConfig.headers,
  });
  const result = await (
    params.checkAccount ??
    ((client) =>
      getAccount({
        client: client.client,
        responseStyle: "fields",
      }))
  )(apiClient);

  if (!result.error) return { status: "valid" };

  const payload = extractErrorPayload(result.error);
  const code = extractErrorCode(payload);

  // checkExistingLogin is the one place auto-deleting saved
  // credentials on 401 is the right move: the user explicitly ran
  // `primitive login`, we probed the existing credential, and it was
  // rejected. Mint a new OAuth session on top. Other 401 paths surface a hint
  // and leave the saved credential alone (see surfaceUnauthorizedHint
  // in api-command.ts for the reasoning).
  //
  // Skip the auto-delete when an API URL override is in play and the
  // override URL differs from the URL the credentials were saved
  // with. The most likely cause there is "saved against env A,
  // probing against env B"; the credential may still be valid
  // against its original host.
  const baseUrlDiffersFromSaved =
    requestConfig.baseUrlOverridden &&
    requestConfig.apiBaseUrl !== params.credentials.api_base_url;
  if (code === API_ERROR_CODES.unauthorized && !baseUrlDiffersFromSaved) {
    deleteCliCredentials(params.configDir);
    process.stderr.write(
      "Removed saved Primitive CLI OAuth credentials because the existing session was rejected during login. Continuing with a fresh login.\n",
    );
    return { status: "removed_stale" };
  }

  return {
    status: "blocked",
    payload,
    message:
      code === API_ERROR_CODES.unauthorized
        ? "Saved Primitive CLI OAuth credentials were rejected by an API URL different from the one they were saved with. Run `primitive logout` to remove them, or switch back to the original environment before logging in again."
        : "A saved Primitive CLI OAuth session exists, but the CLI could not verify whether it is still valid. Run `primitive logout` before logging in again.",
  };
}

export type LoginFlags = {
  "api-base-url"?: string;
  "device-name"?: string;
  "no-browser"?: boolean;
  force?: boolean;
};

class LoginCommand extends Command {
  static description =
    "Log in by opening Primitive in your browser and saving an org-scoped OAuth session locally.";

  static summary = "Log in with browser approval";

  static examples = [
    "<%= config.bin %> login",
    "<%= config.bin %> login --device-name work-laptop",
    "<%= config.bin %> login --force",
  ];

  static flags = {
    "api-base-url": Flags.string({
      description:
        "Override the primary API base URL. Internal testing only; not documented to customers.",
      env: "PRIMITIVE_API_BASE_URL",
      hidden: true,
    }),
    "device-name": Flags.string({
      description: "Device name shown in the browser approval screen",
    }),
    "no-browser": Flags.boolean({
      description: "Do not attempt to open the browser automatically",
    }),
    force: Flags.boolean({
      char: "f",
      description:
        "Replace saved credentials without first verifying the existing session",
    }),
  };

  async run(): Promise<void> {
    const commandClass = this.constructor as typeof LoginCommand;
    const { flags } = await this.parse(commandClass);

    await this.runBrowserLogin(flags, this.retryCommand());
  }

  protected async runBrowserLogin(
    flags: LoginFlags,
    retryCommand = this.retryCommand(),
  ): Promise<void> {
    // A session registering in the background reads this login while it
    // runs. Let it finish first, so a switch never lands mid-registration.
    await waitForRegistrations(this.config.configDir, REGISTRATION_WAIT_MS, {
      onWait: () =>
        process.stderr.write(
          "Waiting a few seconds for this machine's agent registration to finish before changing the login.\n",
        ),
    });
    let releaseCredentialsLock: () => void;
    try {
      releaseCredentialsLock = acquireCliCredentialsLock(this.config.configDir);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw cliError(detail);
    }

    try {
      await this.runWithCredentialLock(flags, retryCommand);
    } finally {
      releaseCredentialsLock();
    }
  }

  protected retryCommand(): string {
    return "login";
  }

  private async runWithCredentialLock(
    flags: LoginFlags,
    retryCommand: string,
  ): Promise<void> {
    const { apiClient, requestConfig } = createCliApiClient({
      apiBaseUrl: flags["api-base-url"],
      configDir: this.config.configDir,
    });
    const apiBaseUrl = requestConfig.resolvedApiBaseUrl;
    let existing: StoredCliCredentials | null;
    try {
      existing = loadCliCredentials(this.config.configDir);
    } catch (error) {
      if (!flags.force) throw error;
      const detail = error instanceof Error ? error.message : String(error);
      process.stderr.write(
        `Replacing unreadable Primitive CLI credentials because --force was set: ${detail}\n`,
      );
      existing = null;
    }

    if (existing && flags.force) {
      process.stderr.write(
        "Replacing saved Primitive CLI credentials after browser approval because --force was set.\n",
      );
    } else if (existing) {
      const existingStatus = await checkExistingLogin({
        apiBaseUrl: flags["api-base-url"],
        configDir: this.config.configDir,
        credentials: existing,
        credentialsLockHeld: true,
      });
      if (existingStatus.status === "removed_stale") {
        process.stderr.write("Continuing with a new Primitive CLI login...\n");
      } else if (existingStatus.status === "blocked") {
        writeErrorWithHints(existingStatus.payload);
        throw cliError(existingStatus.message);
      } else {
        const org = existing.org_name ? ` for ${existing.org_name}` : "";
        throw cliError(
          `Already logged in${org}. Run \`primitive logout\` before logging in again.`,
        );
      }
    }

    const deviceName = flags["device-name"] ?? hostname();
    const started = await startCliLogin({
      body: {
        device_name: deviceName,
      },
      client: apiClient.client,
      responseStyle: "fields",
    });

    if (started.error) {
      writeErrorWithHints(extractErrorPayload(started.error));
      throw cliError("Could not start Primitive CLI login.");
    }

    const start = unwrapData<CliLoginStartResult>(started.data);
    if (!start) {
      throw cliError("Primitive API returned an empty CLI login response.");
    }

    const openedBrowser = !flags["no-browser"];
    if (openedBrowser) openBrowser(start.verification_uri_complete);
    const copyHotkey = canOfferCopyHotkey(process.stdin, process.stderr);
    const stopCopyHotkey = copyHotkey
      ? listenForCopyHotkey({
          input: process.stdin,
          output: process.stderr,
          url: start.verification_uri_complete,
        })
      : () => undefined;
    process.stderr.write(
      formatBrowserLoginInstructions({ copyHotkey, openedBrowser, start }),
    );
    process.stderr.write("Waiting for browser approval...\n");

    let login: CliLoginPollResult;
    try {
      login = await pollCliLoginUntilApproved({
        poll: (deviceCode) =>
          pollCliLogin({
            body: { device_code: deviceCode },
            client: apiClient.client,
            responseStyle: "fields",
          }),
        retryCommand,
        start,
      });
    } finally {
      stopCopyHotkey();
    }

    deleteChatState(this.config.configDir);
    saveCliCredentials(this.config.configDir, {
      access_token: login.access_token,
      api_base_url: apiBaseUrl,
      auth_method: "oauth",
      created_at: new Date().toISOString(),
      expires_at: cliAccessTokenExpiresAt(login.expires_in),
      oauth_client_id: login.oauth_client_id,
      oauth_grant_id: login.oauth_grant_id,
      org_id: login.org_id,
      org_name: login.org_name,
      refresh_token: login.refresh_token,
      token_type: login.token_type,
    });

    const org = login.org_name ? ` (${login.org_name})` : "";
    process.stderr.write(`Logged in to org ${login.org_id}${org}.\n`);
    process.stderr.write(
      `Saved credentials to ${credentialsPath(this.config.configDir)}.\n`,
    );
  }
}

export default LoginCommand;
