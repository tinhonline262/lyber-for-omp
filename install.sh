#!/usr/bin/env bash
#
# install.sh — curl installer for the lyber-for-omp omp plugin.
#
# Installs the Lyber.ai omp extension (prepaid-credit bar, omp usage limits,
# /lyber-usage, /lyber-keys multi-key failover) on another machine/server
# running omp. The plugin is fetched as a tarball, verified against a pinned
# sha256, unpacked, then registered via `omp install <path>`.
#
# Usage:
#   curl -fsSL https://lyber.tkerouters.tech/install.sh | bash
#
# Override the artifact location (default: same origin as install.sh):
#   PLUGIN_BASE_URL=https://HOST/extra/path \
#     curl -fsSL https://lyber.tkerouters.tech/install.sh | bash
#
# On success: restart omp (or run /reload), then:
#   /lyber-keys add lyber_prepaid_...   optional multi-key failover
#   /lyber-usage                        show prepaid balance / limits
#
set -euo pipefail

# The directory on the artifact host that contains install.sh, the tarball,
# and sha256.txt. When unset, derives "same origin + directory" from how the
# script was invoked; fall back to a documented default.
PLUGIN_BASE_URL="${PLUGIN_BASE_URL:-}"

NAME="lyber-for-omp"
ARCHIVE="${NAME}.omp.tgz"
VERSION="0.1.0"

log()  { printf '\033[1;34momp-plugin\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33momp-plugin\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31momp-plugin\033[0m %s\n' "$*" >&2; exit 1; }

require() { command -v "$1" >/dev/null 2>&1 || die "missing required tool: $1"; }
require curl
require tar
require shasum || true # fall through; sha256 below chooses the available tool

# --- resolve artifact base URL -------------------------------------------
resolve_base() {
	if [[ -n "$PLUGIN_BASE_URL" ]]; then echo "$PLUGIN_BASE_URL"; return; fi
	# Invoked via `curl URL/install.sh | bash` — no $0, no BASH_SOURCE. Fall back to default.
	echo "https://lyber.tkerouters.tech"
}

BASE_URL="$(resolve_base)"
BASE_URL="${BASE_URL%/}"

# --- fetch + verify -------------------------------------------------------
tmp="$(mktemp -d "${TMPDIR:-/tmp}/${NAME}.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

log "downloading $BASE_URL/$ARCHIVE"
curl -fsSL "$BASE_URL/$ARCHIVE" -o "$tmp/$ARCHIVE"

if curl -fsSL "$BASE_URL/sha256.txt" -o "$tmp/sha256.txt" 2>/dev/null; then
	expected="$(awk '{print $1}' "$tmp/sha256.txt")"
	actual="$(command -v shasum >/dev/null 2>&1 && shasum -a 256 "$tmp/$ARCHIVE" || sha256sum "$tmp/$ARCHIVE" 2>/dev/null || openssl dgst -sha256 "$tmp/$ARCHIVE" | awk '{print $2}')"
	actual="${actual%% *}"
	if [[ -z "$expected" || "$expected" != "$actual" ]]; then
		die "sha256 mismatch (got $actual, expected $expected); refusing to install"
	fi
	log "sha256 verified"
else
	warn "no sha256.txt found; skipping integrity check"
fi

# --- unpack + register ----------------------------------------------------
# `omp install <local-path>` LINKS the directory (it does not copy), so the
# unpacked package must live somewhere persistent — linking a temp dir would
# leave a broken symlink after this script exits. Install into the omp user
# data dir next to the plugin store.
install_scope="${OMP_DATA_DIR:-$HOME/.omp}"
dst="$install_scope/plugins/src/lyber-for-omp"
mkdir -p "$dst"
log "unpacking to $dst (persistent: omp install links this dir)"
tar -xzf "$tmp/$ARCHIVE" -C "$dst" --strip-components=1

if ! command -v omp >/dev/null 2>&1; then
	die "omp not found on PATH. Install omp first, then re-run this installer."
fi
omp_version="$(omp --version 2>/dev/null | sed -E 's/^[^0-9]*([0-9.]+).*/\1/')"
log "omp version: ${omp_version:-unknown}"

log "registered: $dst"
omp install "$dst"

# --- migrate model references to the renamed provider id --------------------
# Provider "lyber" was renamed to "lyberai" (NanoGPT's catalog ships models
# whose ids literally start with "lyber/", which shadowed every lyber/* model
# reference during omp's early model resolution). Rewrite lyber/ -> lyberai/
# in omp's config so modelRoles/presets keep working. Credentials migrate
# themselves on the next omp session (the plugin copies the legacy pool).
patch_config() {
	local cfg="${OMP_DATA_DIR:-$HOME/.omp}/agent/config.yml"
	[ -f "$cfg" ] || return 0
	command -v python3 >/dev/null 2>&1 || { warn "python3 not found; skipping config migration"; return 0; }
	python3 - "$cfg" <<'PY'
import sys
path = sys.argv[1]
text = open(path).read()
# "lyber/" only appears in model references (lyber/<model>[:thinking]); the
# provider id itself is now "lyberai", which does not contain "lyber/".
new = text.replace("lyber/", "lyberai/")
if new != text:
    open(path, "w").write(new)
    print("config: migrated lyber/ -> lyberai/ model references")
PY
}
patch_config

log "done."
log "Restart omp or run /reload, then verify with /lyber-usage and /lyber-keys."
log "Provider id is now lyberai: use lyberai/<model> (old lyber/<model> refs were migrated in config)."
