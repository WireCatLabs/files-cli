#!/usr/bin/env bash
# The release's live check (WC-TEST-18, WC-REL-17). files reaches no service of its own, so the check runs the built
# CLI on a synthetic notes folder: add, sync, search, show, doctor. Every folder is a temporary one and the keyring is
# out of reach, so nothing touches the owner's store, keyring, notes or settings.
#   scripts/live.sh
# Needs: nothing; the notes are written by this script
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

export FILES_CONFIG_DIR="$work/config" FILES_STATE_DIR="$work/state" FILES_CACHE_DIR="$work/cache"
export MESSAGING_STORE="$work/wirecat.db"
export DBUS_SESSION_BUS_ADDRESS="disabled:"
cli=(node "$root/dist/bin/files.js")

pnpm --dir "$root" -s build >/dev/null
# Set after the build, which needs the owner's pnpm store: a CLI that moves its folders on start must not see the
# owner's home.
export HOME="$work/home" XDG_CONFIG_HOME="$work/xdg/config" XDG_DATA_HOME="$work/xdg/data"
export XDG_STATE_HOME="$work/xdg/state" XDG_CACHE_HOME="$work/xdg/cache"
mkdir -p "$HOME" "$work/notes/Projects"
printf 'Kickoff for the lighthouse.\nBudget is open.\n' >"$work/notes/Projects/Lighthouse.md"

"${cli[@]}" --wcat-describe | node -e '
  const answer = JSON.parse(require("fs").readFileSync(0, "utf8"))
  if (answer.wcat_describe !== 2 || !/^[0-9a-f]{64}$/.test(answer.manifest_sha256)) throw new Error("not format 2")'

"${cli[@]}" folders add "$work/notes" --json >/dev/null
"${cli[@]}" sync --no-embed --json >/dev/null
"${cli[@]}" search notes budget --exact --json >"$work/found.json"
node -e '
  const found = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
  if (found.items?.[0]?.path !== "Projects/Lighthouse.md") throw new Error(`not found: ${JSON.stringify(found).slice(0, 200)}`)' \
  "$work/found.json"
"${cli[@]}" notes show "$work/notes/Projects/Lighthouse.md" --json >/dev/null
"${cli[@]}" doctor --json >/dev/null
echo "live check passed: describe format 2, folders add, sync, search notes, notes show, doctor"
