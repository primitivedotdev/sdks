import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openapiDocument, operationManifest } from "@primitivedotdev/api-core";
import { describe, expect, it } from "vitest";
import { cliOperationManifest } from "../../src/oclif/cli-operations.js";
import { CANONICAL_OPERATION_ALIASES } from "../../src/oclif/index.js";

function normalize(value: string): string {
  return value.toLowerCase().replace(/\s+/g, "-");
}

const HAND_ROLLED_VISIBLE_TOPICS = new Set([
  "chat",
  "agent:contacts",
  "agent:notes",
  "agent:working",
  "agent:runtime",
  "login",
  "listen",
  // Read-only key and role views over the credentials and roles operations.
  "keys",
  "roles",
  // `members list` is the canonical member listing.
  "members",
  "network",
  "otp",
  "signin",
  // `skills install`, which installs the skills bundled in the package.
  "skills",
  // Hand-rolled org-level secret commands; /v1/org/secrets is not a generated
  // operation, so these topics have no spec tag.
  "org",
  "org:secrets",
  // Friendly repeating-send commands over the generated
  // repeating-sends operations.
  "repeat",
  "repeats",
  // Local machine setup checks; no API operation behind the topic.
  "machine",
  // Live caller-scoped CLI skill sync; /v1/cli/skill is not a generated
  // operation, so this topic has no spec tag.
  "skill",
]);

describe("oclif topics", () => {
  it("has a topic entry for every spec tag the CLI offers a command under", () => {
    const packageJsonPath = fileURLToPath(
      new URL("../../package.json", import.meta.url),
    );
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
      oclif: { topics: Record<string, unknown> };
    };
    const topicKeys = Object.keys(packageJson.oclif.topics);
    const specTags = (openapiDocument.tags as { name: string }[]).map(
      (tag) => tag.name,
    );

    // Tags with no generated commands below them need no visible topic.
    // semantic-search is offered at the root; its API tag remains Search.
    const offered = new Set(
      cliOperationManifest.flatMap((op) => {
        const parts = op.tagCommand.split(":");
        return parts.map((_, index) => parts.slice(0, index + 1).join(":"));
      }),
    );
    const unoffered = new Set(
      operationManifest
        .map((op) => op.tagCommand)
        .filter((tag) => !offered.has(tag)),
    );

    const missing = specTags
      .map((tag) => normalize(tag))
      .filter((normalizedTag) => !unoffered.has(normalizedTag))
      .filter((normalizedTag) => !topicKeys.includes(normalizedTag));

    expect(missing).toEqual([]);
    expect([...unoffered]).toEqual(["email-notifications", "search"]);
    expect(topicKeys).not.toContain("email-notifications");
  });

  it("has a spec tag or canonical alias for every topic entry", () => {
    const packageJsonPath = fileURLToPath(
      new URL("../../package.json", import.meta.url),
    );
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
      oclif: { topics: Record<string, { hidden?: boolean }> };
    };
    const visibleTopicKeys = Object.entries(packageJson.oclif.topics)
      .filter(([, topic]) => !topic.hidden)
      .map(([name]) => name);
    const normalizedSpecTags = (openapiDocument.tags as { name: string }[]).map(
      (tag) => normalize(tag.name),
    );
    const aliasTopics = new Set(
      Object.keys(CANONICAL_OPERATION_ALIASES).map((alias) =>
        alias.slice(0, alias.indexOf(":")),
      ),
    );

    const orphans = visibleTopicKeys.filter(
      (topic) =>
        !normalizedSpecTags.includes(topic) &&
        !aliasTopics.has(topic) &&
        !HAND_ROLLED_VISIBLE_TOPICS.has(topic),
    );

    expect(orphans).toEqual([]);
  });
});
