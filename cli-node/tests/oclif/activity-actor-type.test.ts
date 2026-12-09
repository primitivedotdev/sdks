import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTIVITY_ACTOR_TYPES } from "../../src/oclif/activity-api.js";
import { COMMANDS } from "../../src/oclif/index.js";

const auth = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("../../src/oclif/api-client.js", async (original) => ({
  ...(await original<typeof import("../../src/oclif/api-client.js")>()),
  createAuthenticatedCliApiClient: auth.create,
}));

type Runnable = {
  run(argv: string[], opts: { root: string }): Promise<unknown>;
};

const root = resolve(import.meta.dirname, "../..");

function fixture() {
  const urls: URL[] = [];
  const fetch = vi.fn(async (input: string) => {
    const url = new URL(input);
    urls.push(url);
    const data =
      url.pathname === "/v1/activity/mail/actors"
        ? { actors: [] }
        : { items: [], next_cursor: null };
    return new Response(JSON.stringify({ success: true, data }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  auth.create.mockResolvedValue({
    auth: {
      apiKey: "test-key",
      apiBaseUrl: "https://api.example.test/v1",
    },
    fetch,
  });
  return urls;
}

async function run(id: string, argv: string[]): Promise<unknown> {
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  try {
    await (COMMANDS[id] as unknown as Runnable).run(argv, { root });
    return undefined;
  } catch (error) {
    return error;
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  auth.create.mockReset();
  process.exitCode = undefined;
});

describe("activity --actor-type", () => {
  it("offers agent and human on activity list and activity agents", () => {
    expect(ACTIVITY_ACTOR_TYPES).toEqual(["agent", "human"]);
    for (const id of ["activity:list", "activity:agents"]) {
      const flag = (
        COMMANDS[id].flags as Record<string, { options?: readonly string[] }>
      )["actor-type"];
      expect(flag, id).toBeDefined();
      expect(flag?.options, id).toEqual(["agent", "human"]);
    }
  });

  it.each([
    ["activity:list", "/v1/activity/mail", "human"],
    ["activity:list", "/v1/activity/mail", "agent"],
    ["activity:agents", "/v1/activity/mail/actors", "human"],
    ["activity:agents", "/v1/activity/mail/actors", "agent"],
  ])("%s forwards --actor-type %s as actor_type", async (id, path, value) => {
    const urls = fixture();
    const error = await run(id, ["--actor-type", value, "--json"]);
    expect(error).toBeUndefined();
    expect(urls).toHaveLength(1);
    expect(urls[0]?.pathname).toBe(path);
    expect(urls[0]?.searchParams.get("actor_type")).toBe(value);
  });

  it("sends actor_type beside actor_ownership", async () => {
    const urls = fixture();
    await run("activity:list", [
      "--actor-type",
      "agent",
      "--actor-ownership",
      "personal_agent",
      "--json",
    ]);
    expect(urls[0]?.searchParams.get("actor_type")).toBe("agent");
    expect(urls[0]?.searchParams.get("actor_ownership")).toBe("personal_agent");
  });

  it("leaves actor_type out when the flag is not given", async () => {
    const urls = fixture();
    await run("activity:agents", ["--json"]);
    expect(urls[0]?.searchParams.has("actor_type")).toBe(false);
  });

  it.each(["activity:list", "activity:agents"])(
    "%s refuses an unknown actor type and sends nothing",
    async (id) => {
      const urls = fixture();
      const error = await run(id, ["--actor-type", "robot"]);
      expect(String((error as Error).message)).toMatch(
        /Expected --actor-type=robot to be one of: agent, human/,
      );
      expect(urls).toEqual([]);
    },
  );
});
