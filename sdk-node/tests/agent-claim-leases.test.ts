import { describe, expect, it } from "vitest";
import {
  type AgentClaim,
  claimConflict,
  createPrimitiveClient,
} from "../src/client/index.js";
import {
  createFakePrimitiveClient,
  DEFAULT_AGENT_CLAIM_IF_ABSENT_TTL_SECONDS,
} from "../src/testing/index.js";

const START_MS = Date.parse("2026-12-06T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

function makeFake() {
  return createFakePrimitiveClient({ now: () => START_MS });
}

async function expectClaimConflict(
  promise: Promise<unknown>,
): Promise<AgentClaim> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  const conflict = claimConflict(caught);
  if (conflict?.kind !== "agent") {
    throw new Error(`Expected an agent claim conflict, got ${String(caught)}`);
  }
  expect(conflict.error.status).toBe(409);
  return conflict.claim;
}

const base = {
  action: "digest.send",
  summary: "Building daily digest",
} as const;

describe("agent claim lease defaults on the fake client", () => {
  it("exports the 300 second if_absent default", () => {
    expect(DEFAULT_AGENT_CLAIM_IF_ABSENT_TTL_SECONDS).toBe(300);
  });

  it("applies a 300 second lease to an if_absent started claim that omits claim_ttl_seconds, then lets another caller take it over once it expires", async () => {
    const fake = makeFake();
    const first = await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:a",
      if_absent: true,
    });
    expect(first.updated).toBe(false);
    expect(first.claim.status).toBe("started");
    expect(first.claim.claim_expires_at).toBe(iso(START_MS + 300_000));

    fake.advanceTime(299_000);
    const held = await expectClaimConflict(
      fake.agents.claims.claim({
        ...base,
        idempotency_key: "digest:a",
        if_absent: true,
      }),
    );
    expect(held.id).toBe(first.claim.id);
    expect(held.claim_expires_at).toBe(iso(START_MS + 300_000));

    fake.advanceTime(1_000);
    const taken = await fake.agents.claims.claim({
      ...base,
      summary: "Worker B took over the expired lease",
      idempotency_key: "digest:a",
      if_absent: true,
    });
    expect(taken.updated).toBe(true);
    expect(taken.claim.id).toBe(first.claim.id);
    expect(taken.claim.revision).toBe(2);
    expect(taken.claim.claim_expires_at).toBe(iso(START_MS + 600_000));
  });

  it("takes over an expired explicit lease and applies the caller's own claim_ttl_seconds", async () => {
    const fake = makeFake();
    await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:b",
      if_absent: true,
      claim_ttl_seconds: 60,
    });
    fake.advanceTime(60_000);
    const taken = await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:b",
      if_absent: true,
      claim_ttl_seconds: 120,
    });
    expect(taken.updated).toBe(true);
    expect(taken.claim.claim_expires_at).toBe(iso(START_MS + 180_000));
  });

  it("keeps an explicit claim_ttl_seconds: null claim protected from every later if_absent caller until its owner finishes it", async () => {
    const fake = makeFake();
    const created = await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:c",
      if_absent: true,
      claim_ttl_seconds: null,
    });
    expect(created.claim.claim_expires_at).toBeNull();

    fake.advanceTime(2 * 86_400_000);
    for (const ttl of [undefined, 60, null] as const) {
      const existing = await expectClaimConflict(
        fake.agents.claims.claim({
          ...base,
          idempotency_key: "digest:c",
          if_absent: true,
          ...(ttl !== undefined ? { claim_ttl_seconds: ttl } : {}),
        }),
      );
      expect(existing.id).toBe(created.claim.id);
      expect(existing.status).toBe("started");
      expect(existing.claim_expires_at).toBeNull();
    }

    const finished = await fake.agents.claims.update(created.claim.id, {
      status: "succeeded",
      summary: "Sent daily digest",
    });
    expect(finished.status).toBe("succeeded");
    expect(finished.claim_expires_at).toBeNull();
  });

  it("does not apply the default lease to unconditional upserts", async () => {
    const fake = makeFake();
    const created = await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:d",
    });
    expect(created.claim.status).toBe("started");
    expect(created.claim.claim_expires_at).toBeNull();

    const explicitFalse = await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:e",
      if_absent: false,
    });
    expect(explicitFalse.claim.claim_expires_at).toBeNull();

    // An upsert that omits claim_ttl_seconds keeps the lease it already has.
    await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:f",
      claim_ttl_seconds: 600,
    });
    const upserted = await fake.agents.claims.claim({
      ...base,
      summary: "Still building",
      idempotency_key: "digest:f",
    });
    expect(upserted.updated).toBe(true);
    expect(upserted.claim.claim_expires_at).toBe(iso(START_MS + 600_000));

    // A no-lease started claim from an upsert is never taken over either.
    fake.advanceTime(86_400_000);
    await expectClaimConflict(
      fake.agents.claims.claim({
        ...base,
        idempotency_key: "digest:d",
        if_absent: true,
        claim_ttl_seconds: 30,
      }),
    );
  });

  it("validates claim_ttl_seconds against status: numbers need started, null and omitted do not", async () => {
    const fake = makeFake();
    await expect(
      fake.agents.claims.claim({
        ...base,
        idempotency_key: "digest:g",
        status: "succeeded",
        if_absent: true,
        claim_ttl_seconds: 60,
      }),
    ).rejects.toMatchObject({ status: 400, code: "validation_error" });

    const withNull = await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:h",
      status: "succeeded",
      if_absent: true,
      claim_ttl_seconds: null,
    });
    expect(withNull.claim.claim_expires_at).toBeNull();

    const omitted = await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:i",
      status: "skipped",
      if_absent: true,
    });
    expect(omitted.claim.claim_expires_at).toBeNull();

    await expect(
      fake.agents.claims.claim({
        ...base,
        idempotency_key: "digest:j",
        if_absent: true,
        claim_ttl_seconds: 86_401,
      }),
    ).rejects.toMatchObject({ status: 400, code: "validation_error" });
  });

  it("applies the default lease when if_absent reclaims a failed claim", async () => {
    const fake = makeFake();
    const created = await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:k",
      status: "failed",
    });
    fake.advanceTime(10_000);
    const reclaimed = await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:k",
      if_absent: true,
      reclaim_statuses: ["failed"],
    });
    expect(reclaimed.updated).toBe(true);
    expect(reclaimed.claim.id).toBe(created.claim.id);
    expect(reclaimed.claim.status).toBe("started");
    expect(reclaimed.claim.claim_expires_at).toBe(iso(START_MS + 310_000));
  });

  it("lets the owner clear a lease with PATCH claim_ttl_seconds: null", async () => {
    const fake = makeFake();
    const created = await fake.agents.claims.claim({
      ...base,
      idempotency_key: "digest:l",
      if_absent: true,
    });
    const cleared = await fake.agents.claims.update(created.claim.id, {
      claim_ttl_seconds: null,
    });
    expect(cleared.claim_expires_at).toBeNull();
    fake.advanceTime(3_600_000);
    await expectClaimConflict(
      fake.agents.claims.claim({
        ...base,
        idempotency_key: "digest:l",
        if_absent: true,
      }),
    );
  });

  it("leaves thread activity claims without a default lease", async () => {
    const fake = makeFake();
    const seeded = fake.seedEmail({
      from: "alerts@example.com",
      to: "watcher@example.com",
      subject: "Monitor 7 triggered",
      bodyText: "High CPU",
    });
    const claimed = await fake.activity.logEmail(seeded.id, {
      action: "monitor.triage",
      status: "started",
      summary: "Triaging monitor 7",
      idempotency_key: `triage:${seeded.id}`,
      if_absent: true,
    });
    expect(claimed.activity.claim_expires_at).toBeNull();
  });
});

describe("agent claim claim_ttl_seconds: null over the wire", () => {
  it("sends an explicit null in the request body", async () => {
    const bodies: unknown[] = [];
    const client = createPrimitiveClient({
      apiKey: "pk_test",
      apiBaseUrl: "https://api.example.test/v1",
      fetch: async (input) => {
        const req = input as Request;
        bodies.push(JSON.parse(await req.text()));
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              claim: {
                id: "33333333-3333-4333-8333-333333333333",
                claim_expires_at: null,
              },
              updated: false,
            },
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      },
    });
    await client.agents.claims.claim({
      ...base,
      idempotency_key: "digest:wire",
      if_absent: true,
      claim_ttl_seconds: null,
    });
    expect(bodies[0]).toMatchObject({
      idempotency_key: "digest:wire",
      if_absent: true,
      claim_ttl_seconds: null,
    });
    expect(Object.hasOwn(bodies[0] as object, "claim_ttl_seconds")).toBe(true);
  });
});
