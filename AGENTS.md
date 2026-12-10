# AGENTS.md

Instructions for AI coding agents working in this repository. This is the [agentskills.io / agents-md](https://agentskills.io) convention for tool-agnostic agent guidance; per-tool files like `CLAUDE.md` may add tool-specific rules on top.

## What this repo is

The Primitive SDKs monorepo. Two published packages, both generated from the same OpenAPI spec at `openapi/primitive-api.yaml`:

| Path | Package | Install |
|---|---|---|
| `sdk-node/` | `@primitivedotdev/sdk` | `npm install @primitivedotdev/sdk` |
| `cli-node/` | `primitive` | `npm install -g primitive` |

Plus one workspace-internal package at `packages/api-core/` that ships the generated TypeScript API client and is bundled inline into the Node SDK and CLI.

The CLI consumes the Node SDK and exposes `primitive <verb>` commands. The SDK and OpenAPI spec are the canonical programmatic interface to `https://api.primitive.dev/v1`.

## Source of truth

`openapi/primitive-api.yaml` is the single source for the API surface in this repo. It is itself generated: `make openapi-sync SERVED=<path>` rewrites it from the OpenAPI document the API serves (see `RELEASE.md`), so do not edit it by hand. Everything else regenerates from it:

- `openapi/primitive-api.codegen.json` (normalized JSON form for codegen tools)
- `packages/api-core/src/api/` (Node fetch client + types via `@hey-api/openapi-ts`)
- `packages/api-core/src/openapi/openapi.generated.ts` (the OpenAPI document embedded as a TS constant)

Touching `primitive-api.yaml` means regenerating each downstream artifact in this list.

The other sources of truth are the webhook payload schemas: `json-schema/email-received-event.schema.json` (inbound `email.*` events) and `json-schema/sent-email-event.schema.json` (outbound `sent_email.*` events). They are independent of the OpenAPI spec; touching them regenerates a separate set of artifacts:

- `sdk-node/src/schema.generated.ts` + `src/types.generated.ts` + `src/generated/*.generated.ts`

Both regen targets are wired into `make node-generate` (and `make regen`).

## Build, test, lint

The Makefile orchestrates the package targets. The common ones an agent will reach for:

```bash
# Regenerate everything from the spec and schemas (run after make openapi-sync or editing json-schema/)
make node-generate

# Run the per-package full check (includes generated-file-sync gate)
make node-check          # @primitivedotdev/sdk + packages/api-core
make cli-check           # primitive

# Shared contract fixture tests
make shared-check

# Build artifacts
make node-build cli-build

# Convenience aggregator
make check               # runs all of the above except the smokes
```

Before pushing any branch, run `make node-check cli-check shared-check`.

## Generated files are committed

This is intentional. Every regen target writes back into `git` and CI uses `git diff --exit-code` to assert the committed artifacts match a fresh regen. If you forget to commit a regenerated file, CI fails with a clear diff.

Do not edit any file marked `generated` in its header. Edit the source (the YAML spec or the JSON schema), run the regen target, commit both.

## Contract consistency

Shared fixtures in `test-fixtures/` define the behavioral contract; the `make shared-check` target runs them against the Node SDK.

## Style and quality bar

- Zero warnings. Lints run with `--error-on-warnings` (Biome for TS). A single warning fails the build.
- Do not silence warnings with `// biome-ignore`, `@ts-ignore`, `@ts-expect-error`, or equivalents. Fix the underlying issue. If a true escape hatch is needed, document the WHY inline and link to the upstream bug.
- No `any` in TypeScript without a documented reason.
- New endpoints need typed schemas in the OpenAPI spec, including response schemas; the regen relies on them.

## Branching and PRs

- Never push to `main`. Always branch + open a PR.
- Branch names: plain descriptive (`add-foo-verb`), not Conventional-Commit-prefixed.
- Commit messages: plain descriptive ("Add foo verb"), not `feat: add foo verb`.
- After opening a PR, expect Greptile to auto-review within ~1-3 minutes. Address every finding (inline threads AND summary table) before merging.
- The CI surface lives in `.github/workflows/sdk-checks.yml`. The `ci` aggregator job gates on every job.

## Public-repo writing

This repo is **public**. Anything that lands in `git log`, PR descriptions, issue bodies, or code comments is visible to users, competitors, and anyone evaluating the product.

- Do not reference internal Primitive repos by URL, PR number, branch name, or as a noun.
- Do not leak infrastructure details (cluster ARNs, internal hostnames, vendor specifics).
- Commit messages and PR titles describe WHAT changed and WHY, not HOW our infra is wired.
- Flag anything that reads as a business decision (pricing, roadmap timing, SLA commitments) before merging, since those need a human call.

## Adding a new API verb

1. The operation must be in the OpenAPI document the API serves, with operationId, summary, full request/response schemas. Run `make openapi-sync SERVED=<path>` to bring it into `openapi/primitive-api.yaml`.
2. Run `make node-generate` to regenerate the TypeScript client and OpenAPI exports.
3. If the verb deserves a CLI shortcut, add a command under `cli-node/src/oclif/commands/` and a test under `cli-node/tests/oclif/`.
4. Add or update test fixtures in `test-fixtures/` if contract parity matters for this verb.
5. Run `make check` to confirm everything passes locally.
6. Commit the SOURCE changes (yaml, command, fixtures) AND the regenerated files in the same commit.

## Where to find more

- `CLAUDE.md`: project-specific rules layered on top of this file. Same content philosophy, Claude-Code-tuned vocabulary.
- `RELEASE.md`: how releases are cut.
- `docs/`: design notes and architecture decisions.
- `sdk-node/README.md` and `cli-node/README.md`: install and quickstart for each package.

## Primitive itself

If you need to understand the product behind the SDKs (what the email layer for AI agents is, how the API is shaped, where to sign up), the canonical agent-readable surfaces:

- https://www.primitive.dev/llms.txt (orientation index)
- https://www.primitive.dev/llms-full.txt (full docs bundle)
- https://www.primitive.dev/openapi.yaml (the OpenAPI 3.1 spec, matching `openapi/primitive-api.yaml`)
- https://www.primitive.dev/auth.md (agent auth walkthrough)
- https://www.primitive.dev/mcp (hosted Model Context Protocol endpoint)
- https://www.primitive.dev/docs (human-readable docs)
