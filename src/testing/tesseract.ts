import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/**
 * A stand-in for the tesseract program, put first on a run's PATH: cli-core spawns it from the run's own PATH. It
 * answers "scanneedle words" for every picture but one that carries the text NOTEXT, as `pngOf(…, "NOTEXT")` writes.
 */
export const fakeTesseract = () => {
  const bin = mkdtempSync(join(tmpdir(), "fake-tesseract-"))
  const program = join(bin, "tesseract")
  writeFileSync(
    program,
    [
      "#!/bin/sh",
      "PATH=/usr/bin:/bin",
      `dir="${bin}"`,
      'case "$1" in',
      '  --version) echo "tesseract 5.3.0" ;;',
      "  --list-langs) printf 'List of available languages:\\neng\\nosd\\nrus\\n' ;;",
      '  *) cat > "$dir/page"; echo "$@" >> "$dir/calls"',
      '     grep -q NOTEXT "$dir/page" || echo "scanneedle words" ;;',
      "esac",
      "",
    ].join("\n"),
  )
  chmodSync(program, 0o755)
  const calls = () => {
    try {
      return readFileSync(join(bin, "calls"), "utf8").trim().split("\n").filter(Boolean)
    } catch {
      return []
    }
  }
  return { bin, calls, reset: () => rmSync(join(bin, "calls"), { force: true }) }
}
