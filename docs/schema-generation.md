# Schema Generation

The canonical source of truth for webhook payload structure lives in `json-schema/email-received-event.schema.json`.

The SDK consumes that schema and generates typed artifacts from it. Schema shape changes must begin in `json-schema/`.

## Source Of Truth

- Canonical schema: `json-schema/email-received-event.schema.json`
- Shared compatibility fixtures: `test-fixtures/`

When the schema changes, update generated artifacts before merging.

## Generated Artifacts

### Node

Commands:

```bash
make node-generate
```

Generated files:

- `sdk-node/src/schema.generated.ts`
- `sdk-node/src/types.generated.ts`
- `sdk-node/src/generated/email-received-event.validator.generated.ts`

How it works:

- `sdk-node/scripts/generate-schema-module.ts` copies the canonical JSON schema into a typed module export
- `sdk-node/scripts/generate-types.ts` derives TypeScript types from the schema
- `sdk-node/scripts/generate-validator.ts` produces an AJV standalone validator module

## CI Enforcement

CI verifies generated artifacts remain in sync with the canonical schema.

- `make node-check` regenerates Node artifacts and fails if `git diff` detects drift

These checks run in `.github/workflows/sdk-checks.yml`.

## Safe Change Process

1. Update `json-schema/email-received-event.schema.json`
2. Regenerate artifacts with `make node-generate`
3. Update shared fixtures in `test-fixtures/` when the behavioral contract changes
4. Run `make check`
5. Review generated diffs to confirm the schema change propagated as expected

## Rules

- Do not hand-edit committed generated artifacts
- Keep shared fixtures in `test-fixtures/` aligned with the schema contract
- Keep forward-compatibility behavior explicit when adding new event fields or validation rules
