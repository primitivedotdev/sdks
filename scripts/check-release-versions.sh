#!/usr/bin/env bash
# Checks that the two published packages carry the same version:
#
#   sdk-node/package.json      @primitivedotdev/sdk
#   cli-node/package.json      primitive
#
# Both are generated from the one OpenAPI spec in openapi/, so they are
# released together under one version (see RELEASE.md). Bumping one without
# the other fails here. It also checks that the major of SDK_VERSION_RANGE
# and CLI_VERSION_RANGE that `primitive functions init` writes into scaffolded
# projects matches. Plain bash and awk, so it runs on any runner without a
# language toolchain.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)

# The top-level "version" key of a package.json. Only a key indented by two
# spaces is top level in these files, so nested "version" keys never match.
package_json_version() {
  awk -F'"' '/^  "version": "/ { print $4; exit }' "$1"
}

# The major of a range constant such as `const SDK_VERSION_RANGE = "^3.0.0";`.
range_major() {
  awk -F'"' -v name="$2" '
    $0 ~ "^const " name " = " { sub(/^[\^~]/, "", $2); split($2, part, "."); print part[1]; exit }
  ' "$1"
}

node_version=$(package_json_version "$root/sdk-node/package.json")
cli_version=$(package_json_version "$root/cli-node/package.json")
templates="$root/cli-node/src/oclif/function-templates.ts"
sdk_range_major=$(range_major "$templates" SDK_VERSION_RANGE)
cli_range_major=$(range_major "$templates" CLI_VERSION_RANGE)

printf '%-28s %s\n' \
  "sdk-node/package.json" "${node_version:-<missing>}" \
  "cli-node/package.json" "${cli_version:-<missing>}" \
  "SDK_VERSION_RANGE major" "${sdk_range_major:-<missing>}" \
  "CLI_VERSION_RANGE major" "${cli_range_major:-<missing>}"

for version in "$node_version" "$cli_version" "$sdk_range_major" "$cli_range_major"; do
  if [ -z "$version" ]; then
    echo "Could not read every package version." >&2
    exit 1
  fi
done

case "$node_version" in
  *-preview.*)
    ;;
  *-*)
    echo "Prerelease version $node_version is not X.Y.Z-preview.N." >&2
    exit 1
    ;;
esac

if [ "$cli_version" != "$node_version" ]; then
  echo "Package versions differ. Bump sdk-node and cli-node together (see RELEASE.md)." >&2
  exit 1
fi

major=${node_version%%.*}
if [ "$sdk_range_major" != "$major" ] || [ "$cli_range_major" != "$major" ]; then
  echo "SDK_VERSION_RANGE and CLI_VERSION_RANGE in cli-node/src/oclif/function-templates.ts must be on major $major." >&2
  exit 1
fi

echo "All packages are at version $node_version."
