# SDK Development Rules

## Never push directly to main

Always create a feature branch and open a PR. No exceptions.

## Run full CI checks locally before every push

After any change, run the full pipeline before pushing:

```bash
# Regenerate SDK artifacts from JSON schema and OpenAPI spec
make node-generate

# Run all checks (lint, typecheck, tests, generated-file-sync)
make node-check
make cli-check

# Run shared fixture compatibility tests
make shared-check

# Build all packages
make node-build
make cli-build
```

At minimum, run `make node-check cli-check shared-check` before every push.

`cli-node/` is the `primitive` package; it shares the workspace `pnpm-lock.yaml` and uses `make cli-*` targets. It bundles `@primitivedotdev/sdk` and `@primitivedotdev/api-core` inline at build time.

## Schema is the source of truth

`json-schema/email-received-event.schema.json` (inbound `email.*` events) and `json-schema/sent-email-event.schema.json` (outbound `sent_email.*` events) are the canonical webhook schemas. SDK types, validators, and schema exports are generated from them:

- Node: `pnpm --dir sdk-node generate` (produces types, validator, schema module)

If you edit the JSON schema, regenerate artifacts and commit the generated files.

## Contract fixtures

Shared test fixtures in `test-fixtures/` enforce webhook and interaction behavior contracts. Keep them in sync with `sdk-node/`.

## Warnings are errors

There are no warnings in this codebase. Every diagnostic fails the build. Any warning is a bug to fix, not a signal to tolerate.

- Biome lint runs with `--error-on-warnings` in `pnpm lint` and in `make node-check`. A single biome warning (unused import, unused variable, etc.) exits non-zero.
- TypeScript typechecking uses `tsconfig.typecheck.json`, which covers both `src/**/*` and `tests/**/*`. Test fixtures must satisfy the same type contracts as production code.
- Do NOT silence warnings with `// biome-ignore`, `@ts-ignore`, `@ts-expect-error`, or similar escape hatches. Fix the underlying issue. If an escape hatch is genuinely necessary (external type bug, etc.), document WHY in the same line and link to the upstream issue.
