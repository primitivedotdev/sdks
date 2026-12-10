# Architecture

`sdks` is the repository for the Primitive TypeScript/Node.js SDK and CLI, plus
the canonical webhook JSON Schema and OpenAPI contracts.

The repository is organized around two shared sources of truth:

- the webhook contract in `json-schema/`
- the HTTP API contract in `openapi/`

## Core Flow

The SDK is responsible for this high-level webhook flow:

1. verify the `Primitive-Signature` header
2. parse the raw request body
3. validate the payload against the canonical schema
4. expose a typed `email.received` event model
5. preserve forward compatibility for unknown future event types

## Shared Contracts

### Webhooks

The webhook contract lives in two places:

- `json-schema/email-received-event.schema.json`
- `test-fixtures/`

The schema defines the payload shape.

The shared fixtures define behavioral expectations, including:

- schema validation outcomes
- signature verification behavior
- auth classification behavior
- sender trust decisions (domain-anchored trust check)
- raw-content helper behavior
- `parseWebhookEvent` behavior
- `handleWebhook` behavior

### API

The HTTP API contract lives at `openapi/primitive-api.yaml`. It is generated from the OpenAPI document the API serves by `make openapi-sync`, not edited by hand.

That source is transformed into a normalized codegen artifact (`openapi/primitive-api.codegen.json`) used to generate the TypeScript API client, while Node also publishes the raw OpenAPI document for JavaScript consumers. Callers in other languages can consume the REST API or generate clients directly from the OpenAPI spec.

## Package Layout

The reviewed [local event listening design](local-event-listening.md) builds a
shared CLI and in-process SDK receiver on the existing delivery operations.
Node exposes named listeners and explicit delivery handles.
WebSocket is the default transport; HTTP polling is an explicit alternative.

### Node

- package path: `sdk-node/`
- published modules: root webhook entrypoint plus `webhook`, `api`, `openapi`, `contract`, `parser`, and `interactions` subpaths
- published CLI: `primitive` (`cli-node/`)
- runtime validation: generated AJV standalone validator
- generated artifacts: webhook schema module, TypeScript types, validator module, generated API client, generated OpenAPI document export
- CLI runtime: `oclif` with official autocomplete for bash/zsh/powershell plus custom fish completion output

## Forward Compatibility

Known event types such as `email.received` are validated strictly.

Unknown future event types are intentionally preserved instead of rejected so SDK consumers can continue receiving new webhook events before a package update ships.

That behavior is part of the shared compatibility suite.

## Tooling Model

The repository separates orchestration from package definitions.

- `Makefile` provides root-level workflows such as `make check`, `make shared-check`, and `make build`
- each package keeps its native `pnpm` configuration inside its own directory

## CI Model

`.github/workflows/sdk-checks.yml` runs these categories of checks:

- Node SDK checks
- Node CLI checks and smoke tests
- bundled skill verification
- shared fixture compatibility, signal retry smoke, and interaction parser invariant checks

CI uses the same root `make` targets that contributors use locally. That keeps the documented workflow and the enforced workflow aligned.

## Change Strategy

When changing shared webhook behavior:

1. update the canonical schema if the payload contract changes
2. regenerate artifacts with `make node-generate`
3. update shared fixtures when expected behavior changes
4. run `make check`

When changing the HTTP API contract:

1. sync `openapi/primitive-api.yaml` from the served API document with `make openapi-sync SERVED=<path>` (see `RELEASE.md`)
2. regenerate the TypeScript API client with `make node-generate`
3. run `make node-check cli-check`
4. verify the Node smoke test still exposes `api` and `openapi` (and still confirms the SDK tarball installs no `primitive` bin; the CLI bin is exercised by the separate CLI smoke test)
