# Repository Model

This repository contains the Primitive TypeScript/Node.js SDK (`sdk-node/`),
the CLI (`cli-node/`), the internal API core package (`packages/api-core/`),
and the canonical webhook JSON Schema and OpenAPI specs.

## Package Boundaries

- `sdk-node/` is the `@primitivedotdev/sdk` npm package managed with `pnpm`
- `cli-node/` is the `primitive` CLI npm package managed with `pnpm`
- `packages/api-core/` is the workspace-internal generated API client bundled inline into both packages

## Root Responsibilities

The repository root provides workspace orchestration and canonical specs:

- `Makefile` is the shared task interface for checks, generation, and builds
- `.github/workflows/sdk-checks.yml` runs the same high-level tasks in CI
- `json-schema/`, `openapi/`, and `test-fixtures/` define the canonical contracts

## Tooling Model

Use the root for orchestration:

```bash
make check
make shared-check
make build
```

Use package directories for package-local work:

- Node SDK: `pnpm --dir sdk-node ...`
- CLI: `pnpm --dir cli-node ...`

## Notes

- the root `pnpm-workspace.yaml` defines a pnpm workspace covering `cli-node`, `sdk-node`, and `packages/*`
- changes to the webhook contract should touch `json-schema/`, generated artifacts, and `test-fixtures/` together
- changes to the HTTP API contract should touch `openapi/` and regenerated API client files together
