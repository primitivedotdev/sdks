# Interaction parser invariant battery

This is a deterministic, bounded test harness for the public source parser and
decoded-value validator in `@primitivedotdev/sdk` (Node.js). It does not send
email, contact the API, classify sender authority, or execute interaction steps.

The Shared CI job runs 1,000 seeded random iterations (`--seed 1000`) plus the
fixed boundary corpus and four-fault calibration after building the SDK. Changes
to these harnesses or the interaction/signal runtime files trigger that job.

## Reproduce

Requirements: Node 22+, Python 3.11+ (for the harness controller), `pnpm`, and a
POSIX host supporting `fork`/`wait4`. From the SDK repository root:

```sh
pnpm install --frozen-lockfile
make node-build
python3 scripts/parser-differential/run.py --cases 24000 --seed 0x20260916 --output /tmp/parser-differential-result
python3 scripts/parser-differential/selftest.py
```

The self-test injects four intentional faults into a temporary wrapper around
the Node parser: borrowed source bytes, a thrown exception, a caller-aliased
snapshot, and a shallow copy of a nested array (`[[1]]`). All four must trigger
invariant failures without modifying the SDK.
