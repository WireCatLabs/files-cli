#!/usr/bin/env bash
# The release's live check (WC-TEST-18, WC-REL-17). files reaches no service of its own, so the check runs the built
# CLI on a synthetic notes folder: add, sync, search, show, doctor. The folder holds a PDF, Word, Excel, CSV and text
# file and a picture of a word, written by scripts/live-samples.ts; with tesseract installed, the picture is read by OCR. Every folder is a temporary one and the keyring is
# out of reach, so nothing touches the owner's store, keyring, notes or settings.
#   scripts/live.sh
# Needs: nothing; the notes are written by this script
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

export WCFILES_CONFIG_DIR="$work/config" WCFILES_STATE_DIR="$work/state" WCFILES_CACHE_DIR="$work/cache"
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
node --experimental-strip-types "$root/scripts/live-samples.ts" "$work/notes"

"${cli[@]}" --wcat-describe | node -e '
  const answer = JSON.parse(require("fs").readFileSync(0, "utf8"))
  if (answer.wcat_describe !== 2 || !/^[0-9a-f]{64}$/.test(answer.manifest_sha256)) throw new Error("not format 2")'

"${cli[@]}" folders add "$work/notes" --json >/dev/null
"${cli[@]}" sync --no-embed --json >"$work/synced.json"
"${cli[@]}" search notes budget --exact --json >"$work/found.json"
node -e '
  const found = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
  if (found.items?.[0]?.path !== "Projects/Lighthouse.md") throw new Error(`not found: ${JSON.stringify(found).slice(0, 200)}`)' \
  "$work/found.json"
"${cli[@]}" search notes harbour --exact --json >"$work/documents.json"
node -e '
  const fs = require("fs")
  const found = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).items ?? []
  const excerpt = (path) => found.find((hit) => hit.path === path)?.excerpt ?? ""
  const want = {
    "Documents/audit.pdf": "Harbour audit is due Friday",
    "Documents/plan.docx": "Harbour trucks on Monday",
    "Documents/cranes.xlsx": "Row 2: Item: Harbour crane; Amount: 1200",
    "Documents/costs.csv": "Row 2: item: Harbour oil; cost: 40",
    "Documents/todo.txt": "Harbour glass",
  }
  for (const [path, text] of Object.entries(want))
    if (!excerpt(path).includes(text)) throw new Error(`${path}: no "${text}" in ${JSON.stringify(found).slice(0, 400)}`)
  const synced = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).item
  const notRead = synced.notes[0].not_read ?? []
  const scan = notRead.find((entry) => entry.path === "Documents/scan.pdf")
  if (!scan?.reason) throw new Error(`scan.pdf has no reason: ${JSON.stringify(notRead)}`)
  const read = synced.scans?.engine ? !notRead.some((entry) => entry.path === "Documents/sign.png") : true
  const waiting = synced.scans?.engine ? true : synced.notes[0].ocr?.pictures_waiting === 1
  if (!read || !waiting) throw new Error(`picture: ${JSON.stringify(synced.notes[0])}`)' \
  "$work/documents.json" "$work/synced.json"
if command -v tesseract >/dev/null; then
  "${cli[@]}" search notes rental --exact --json >"$work/ocr.json"
  node -e '
    const found = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).items ?? []
    if (!found.some((hit) => hit.path === "Documents/sign.png")) throw new Error(`OCR: ${JSON.stringify(found).slice(0, 300)}`)' \
    "$work/ocr.json"
  ocr="OCR of a picture"
else
  ocr="no tesseract here, so a picture waiting for OCR"
fi
"${cli[@]}" notes show "$work/notes/Projects/Lighthouse.md" --json >/dev/null
"${cli[@]}" doctor --json >/dev/null
echo "live check passed: describe format 2, folders add, sync, search notes in PDF, Word, Excel, CSV and text, $ocr, notes show, doctor"
