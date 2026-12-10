import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createAuthenticatedCliApiClient: vi.fn(),
  listDomains: vi.fn(),
  searchEmails: vi.fn(),
  semanticSearch: vi.fn(),
}));

vi.mock("@primitivedotdev/api-core", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@primitivedotdev/api-core")>();
  return {
    ...actual,
    listDomains: mocks.listDomains,
    searchEmails: mocks.searchEmails,
    semanticSearch: mocks.semanticSearch,
  };
});

vi.mock("../../src/oclif/api-client.js", () => ({
  createAuthenticatedCliApiClient: mocks.createAuthenticatedCliApiClient,
}));

import SearchCommand, {
  formatSearchTotal,
} from "../../src/oclif/commands/search.js";

const CLI_ROOT = resolve(import.meta.dirname, "../..");
const THREAD_ID = "22222222-2222-4222-8222-222222222222";

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    sender: "alice@example.com",
    recipient: "agent@example.com",
    subject: "quarterly invoice",
    received_at: "2026-09-20T00:00:00.000Z",
    created_at: "2026-09-20T00:00:00.000Z",
    status: "completed",
    domain: "example.com",
    webhook_attempt_count: 0,
    attachment_count: 0,
    from_known_address: false,
    awaiting: "you",
    reply_count: 0,
    last_replied_at: null,
    thread_id: THREAD_ID,
    direction: "inbound",
    ...overrides,
  };
}

type Runnable = {
  run(argv: string[], options: { root: string }): Promise<unknown>;
};

async function runSearch(argv: string[]) {
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  const previousExitCode = process.exitCode;
  process.exitCode = undefined;
  const logSpy = vi.spyOn(console, "log").mockImplementation((message = "") => {
    stdoutChunks.push(`${String(message)}\n`);
  });
  const stderrSpy = vi
    .spyOn(process.stderr, "write")
    .mockImplementation((chunk) => {
      stderrChunks.push(String(chunk));
      return true;
    });
  try {
    await (SearchCommand as unknown as Runnable).run(argv, { root: CLI_ROOT });
  } finally {
    logSpy.mockRestore();
    stderrSpy.mockRestore();
  }
  const exitCode = process.exitCode;
  process.exitCode = previousExitCode;
  return {
    exitCode,
    stdout: stdoutChunks.join(""),
    stderr: stderrChunks.join(""),
  };
}

function sentQuery(): Record<string, unknown> {
  return mocks.searchEmails.mock.calls[0]?.[0].query;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createAuthenticatedCliApiClient.mockResolvedValue({
    apiClient: { client: {} },
    auth: { kind: "api-key", source: "flag", apiBaseUrl: "http://x" },
    baseUrlOverridden: false,
  });
  mocks.searchEmails.mockResolvedValue({
    data: {
      success: true,
      data: [row()],
      meta: { total: 1, total_capped: false, cursor: null },
    },
  });
});

describe("search --thread-id, --prefix, --no-count", () => {
  it("sends none of the new parameters by default", async () => {
    const result = await runSearch(["invoice"]);
    expect(result.exitCode).toBeUndefined();
    const query = sentQuery();
    expect(query).not.toHaveProperty("thread_id");
    expect(query).not.toHaveProperty("prefix");
    expect(query).not.toHaveProperty("count");
    expect(query).not.toHaveProperty("needs_reply");
  });

  it("maps --needs-reply to needs_reply", async () => {
    const yes = await runSearch(["invoice", "--needs-reply", "true"]);
    expect(yes.exitCode).toBeUndefined();
    expect(sentQuery().needs_reply).toBe("true");

    mocks.searchEmails.mockClear();
    const no = await runSearch(["invoice", "--needs-reply", "false"]);
    expect(no.exitCode).toBeUndefined();
    expect(sentQuery().needs_reply).toBe("false");
  });

  it("maps --thread-id to thread_id", async () => {
    const result = await runSearch(["invoice", "--thread-id", THREAD_ID]);
    expect(result.exitCode).toBeUndefined();
    expect(sentQuery().thread_id).toBe(THREAD_ID);
  });

  it("rejects a --thread-id that is not a UUID before calling the API", async () => {
    const result = await runSearch(["invoice", "--thread-id", "not-a-uuid"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--thread-id must be a UUID");
    expect(mocks.createAuthenticatedCliApiClient).not.toHaveBeenCalled();
    expect(mocks.searchEmails).not.toHaveBeenCalled();
  });

  it("maps --prefix to prefix=true", async () => {
    await runSearch(["quarterly invoi", "--prefix"]);
    expect(sentQuery().prefix).toBe("true");
    expect(sentQuery().q).toBe("quarterly invoi");
  });

  it("maps --no-count to count=false and --count to the default", async () => {
    await runSearch(["invoice", "--no-count"]);
    expect(sentQuery().count).toBe("false");

    mocks.searchEmails.mockClear();
    await runSearch(["invoice", "--count"]);
    expect(sentQuery()).not.toHaveProperty("count");
  });

  it("prints a null total as not counted below the table", async () => {
    mocks.searchEmails.mockResolvedValue({
      data: {
        success: true,
        data: [row()],
        meta: { total: null, total_capped: false, cursor: "next-page" },
      },
    });
    const result = await runSearch(["invoice", "--no-count"]);
    expect(result.exitCode).toBeUndefined();
    expect(result.stdout).toContain("quarterly invoice");
    expect(result.stderr).toContain("Total: not counted (--no-count)");
    expect(result.stderr).toContain("Next page: pass --cursor next-page");
  });

  it("prints a null total as unavailable when a count was requested", async () => {
    mocks.searchEmails.mockResolvedValue({
      data: {
        success: true,
        data: [row()],
        meta: {
          total: null,
          total_capped: false,
          total_unavailable: true,
          cursor: null,
        },
      },
    });
    const result = await runSearch(["invoice"]);
    expect(result.exitCode).toBeUndefined();
    expect(result.stderr).toContain("Total: unavailable\n");
    expect(result.stderr).not.toContain("--no-count");

    // A null total without the flag is still not described as --no-count.
    mocks.searchEmails.mockResolvedValue({
      data: {
        success: true,
        data: [row()],
        meta: { total: null, total_capped: false, cursor: null },
      },
    });
    const bare = await runSearch(["invoice", "--count"]);
    expect(bare.stderr).toContain("Total: unavailable\n");
    expect(bare.stderr).not.toContain("not counted");
  });

  it("passes a null total through unchanged with --json", async () => {
    mocks.searchEmails.mockResolvedValue({
      data: {
        success: true,
        data: [row()],
        meta: { total: null, total_capped: false, cursor: null },
      },
    });
    const result = await runSearch(["invoice", "--no-count", "--json"]);
    const parsed = JSON.parse(result.stdout) as {
      meta: { total: number | null };
      data: Array<{ thread_id: string | null; direction: string }>;
    };
    expect(parsed.meta.total).toBeNull();
    expect(parsed.data[0]?.thread_id).toBe(THREAD_ID);
    expect(parsed.data[0]?.direction).toBe("inbound");
  });

  it("sends --domain as the domain id and leaves the query, and --prefix, as typed", async () => {
    mocks.listDomains.mockResolvedValueOnce({
      data: {
        data: [
          { id: "d-1", org_id: "org-1", domain: "example.com", verified: true },
          { id: "d-2", org_id: "org-1", domain: "other.test", verified: true },
        ],
      },
    });
    await runSearch(["quarterly invoi", "--prefix", "--domain", "example.com"]);
    expect(sentQuery().q).toBe("quarterly invoi");
    expect(sentQuery().domain_ids).toBe("d-1");
    expect(sentQuery().prefix).toBe("true");
  });

  it("prints the total footer for an empty result", async () => {
    mocks.searchEmails.mockResolvedValue({
      data: {
        success: true,
        data: [],
        meta: { total: 0, total_capped: false, cursor: null },
      },
    });
    const counted = await runSearch(["invoice"]);
    expect(counted.stderr).toContain("No matching mail.");
    expect(counted.stderr).toContain("Total: 0\n");

    mocks.searchEmails.mockResolvedValue({
      data: {
        success: true,
        data: [],
        meta: { total: null, total_capped: false, cursor: null },
      },
    });
    const uncounted = await runSearch(["invoice", "--no-count"]);
    expect(uncounted.stderr).toContain("No matching mail.");
    expect(uncounted.stderr).toContain("Total: not counted (--no-count)");
  });

  it("prints a counted total below the table", async () => {
    const result = await runSearch(["invoice"]);
    expect(result.stderr).toContain("Total: 1\n");
  });

  it("rejects the new flags with --mode", async () => {
    for (const extra of [
      ["--thread-id", THREAD_ID],
      ["--prefix"],
      ["--no-count"],
      ["--needs-reply", "true"],
    ]) {
      const result = await runSearch(["invoice", "--mode", "hybrid", ...extra]);
      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("only applies to the lexical backend");
    }
    expect(mocks.semanticSearch).not.toHaveBeenCalled();
  });
});

describe("formatSearchTotal", () => {
  it("describes counted, capped, uncounted and missing totals", () => {
    expect(formatSearchTotal({ total: 42, total_capped: false })).toBe(
      "Total: 42",
    );
    expect(formatSearchTotal({ total: 1000, total_capped: true })).toBe(
      "Total: 1000+",
    );
    expect(
      formatSearchTotal(
        { total: null, total_capped: false },
        { countRequested: false },
      ),
    ).toBe("Total: not counted (--no-count)");
    expect(formatSearchTotal(undefined)).toBe("Total: unknown");
  });

  it("reports a null total as unavailable unless --no-count was passed", () => {
    // A count was requested (the default) but the server returned none.
    expect(formatSearchTotal({ total: null, total_capped: false })).toBe(
      "Total: unavailable",
    );
    expect(
      formatSearchTotal(
        { total: null, total_capped: false },
        { countRequested: true },
      ),
    ).toBe("Total: unavailable");
    // The server says the requested count did not fit its time budget.
    expect(
      formatSearchTotal(
        { total: null, total_capped: false, total_unavailable: true },
        { countRequested: true },
      ),
    ).toBe("Total: unavailable");
    // total_unavailable wins even if the caller believes it skipped counting.
    expect(
      formatSearchTotal(
        { total: null, total_capped: false, total_unavailable: true },
        { countRequested: false },
      ),
    ).toBe("Total: unavailable");
  });
});
