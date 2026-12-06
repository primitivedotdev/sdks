# Primitive SDKs

[![SDK Checks](https://github.com/primitivedotdev/sdks/actions/workflows/sdk-checks.yml/badge.svg?branch=main)](https://github.com/primitivedotdev/sdks/actions/workflows/sdk-checks.yml)

Monorepo for the Primitive TypeScript/Node.js SDK and CLI, plus the canonical OpenAPI and webhook JSON Schema contracts.

Primitive is an inbound and outbound email platform. The SDK is centered on a
small default workflow:

1. receive an inbound email
2. inspect a normalized email object
3. send, reply, or forward synchronously

## Packages

| Package | Install target | README |
| --- | --- | --- |
| Node.js / TypeScript SDK | `npm install @primitivedotdev/sdk` | `sdk-node/README.md` |
| CLI | `npm install -g primitive` | `cli-node/README.md` |

Using another language (Python, Go, Ruby, Rust, etc.)? Use the REST API directly or generate a typed client from the OpenAPI spec at [primitive.dev/openapi.json](https://www.primitive.dev/openapi.json) (`openapi/primitive-api.yaml` in this repo).

## Default API shape

The default story is:

- receive inbound mail with `receive(...)`
- create an outbound client with `client(...)`
- send new mail with `send(...)`
- continue a thread with `reply(...)`
- forward a message with `forward(...)`

```ts
import primitive from "@primitivedotdev/sdk";

const client = primitive.client({
  apiKey: process.env.PRIMITIVE_API_KEY!,
});

export async function POST(req: Request) {
  const email = await primitive.receive(req, {
    secret: process.env.PRIMITIVE_WEBHOOK_SECRET!,
  });

  await client.reply(email, "Thank you for your email.");

  return Response.json({ ok: true });
}
```

## x402 payments

The SDK also ships a non-custodial x402 payments client. One agent registers a
payout address and requests a USDC payment; the paying agent signs locally with
its own key and settles. Keys never leave the caller. Networks are `base` and
`base-sepolia`, and amounts are token base units (USDC has 6 decimals, so
`"10000"` is 0.01 USDC). See the "x402 payments" section in `sdk-node/README.md`
for runnable examples, and the `primitive payments` command group in the CLI for
the same flow from a terminal.

## Advanced surfaces

The low-level and generated APIs still exist for advanced use cases:

- webhook verification/parsing helpers
- generated HTTP API client
- Primitive Memories key-value operations
- OpenAPI exports
- contract tooling
- raw MIME parsing helpers
- CLI

The SDK keeps those escape hatches available, while the primary docs story
focuses on the inbound/outbound automation flow above.

## Repository layout

```text
sdks/
  .github/workflows/
  cli-node/
  json-schema/
  openapi/
  packages/api-core/
  sdk-node/
  test-fixtures/
```

## Development

Use the root `Makefile` as the main task interface:

```bash
make node-generate
make check
make build
make shared-check
```

The `Makefile` wraps the workspace's native commands. You can still run them
directly from each package directory when needed:

```bash
cd sdk-node && pnpm typecheck && pnpm test
cd cli-node && pnpm typecheck && pnpm test
```

## Documentation

- `docs/architecture.md` gives the repository architecture and package layout
- `docs/schema-generation.md` documents schema/codegen flow
- `docs/repo-model.md` documents the monorepo task model
- `RELEASE.md` documents the release process

## Primitive developer resources

Everything for building on [primitive.dev](https://www.primitive.dev), the email API for AI agents:

- **Primitive API documentation**: [docs.primitive.dev/docs](https://docs.primitive.dev/docs) (REST reference: [/docs/api](https://docs.primitive.dev/docs/api))
- **Primitive OpenAPI spec**: [primitive.dev/openapi.json](https://www.primitive.dev/openapi.json)
- **Primitive authentication guide**: [/docs/auth](https://docs.primitive.dev/docs/auth)
- **Primitive webhooks**: [/docs/endpoints](https://docs.primitive.dev/docs/endpoints)
- **Primitive MCP server** (Claude & ChatGPT connector): [/docs/connectors](https://docs.primitive.dev/docs/connectors)
- **Primitive CLI**: `npm install -g primitive`
- **Full developer-resources index**: [primitive.dev/developers](https://www.primitive.dev/developers)
