#!/usr/bin/env bash
#
# build-plugin.sh — package the lyber-for-omp omp plugin into a
# curl-installable tarball + content manifest.
#
# The source of truth is ./src: the omp extension omp/lyber.ts registers the
# `lyber` provider (OpenAI-compatible Chat Completions), the prepaid-credit
# usage provider, /lyber-usage and /lyber-keys, and the balance bar.
# Host the artifacts next to install.sh:
#
#   https://lyber.tkerouters.tech/lyber-for-omp.omp.tgz
#   https://lyber.tkerouters.tech/sha256.txt             (optional)
#
# Install on another machine:
#
#   curl -fsSL https://lyber.tkerouters.tech/install.sh | bash
#
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
src="$here/src"
out="$here/out"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/omp-plugin.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

for f in package.json README.md LICENSE omp/lyber.ts test; do
	[[ -e "$src/$f" ]] || { echo "error: missing src/$f" >&2; exit 1; }
done

# Validate the manifest omp will read.
node -e 'const p=require("./src/package.json"); if(!p.omp?.extensions?.length){console.error("no omp.extensions");process.exit(1)} console.log("manifest ok:", p.name, p.version)' >/dev/null

# Sync src into staging (no node_modules / junk).
staged="$tmp/pkg"
mkdir -p "$staged/omp"
cp "$src/package.json" "$src/README.md" "$src/LICENSE" "$staged/"
cp "$src/omp/lyber.ts" "$staged/omp/"
cp -R "$src/test" "$staged/test"
mkdir -p "$out"

version="$(node -p 'require("./src/package.json").version')"
tar -C "$tmp" -czf "$out/lyber-for-omp.omp.tgz" pkg
shasum -a 256 "$out/lyber-for-omp.omp.tgz" | awk '{print $1}' > "$out/sha256.txt"

cat > "$out/manifest.json" <<EOF
{
  "name": "lyber-for-omp",
  "version": "$version",
  "target": "omp",
  "extension": "omp/lyber.ts",
  "archive": "lyber-for-omp.omp.tgz",
  "sha256": "$(cat "$out/sha256.txt")"
}
EOF

echo "Built:"
echo "  $out/lyber-for-omp.omp.tgz"
echo "  $out/sha256.txt"
echo "  $out/manifest.json"
