import { execFileSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { unreadable, utf8Text, walk } from "./files.js"

// Windows has no FIFOs and no unreadable mode for chmod to set.
const onPosix = it.skipIf(process.platform === "win32")

onPosix("walks a folder in name order and says why it left each other entry out", async () => {
  const root = mkdtempSync(join(tmpdir(), "files-walk-"))
  const outside = mkdtempSync(join(tmpdir(), "files-walk-out-"))
  mkdirSync(join(root, "b", "c"), { recursive: true })
  writeFileSync(join(root, "a.md"), "A")
  writeFileSync(join(root, "b", "c", "deep.txt"), "D")
  writeFileSync(join(root, ".hidden.md"), "H")
  writeFileSync(join(outside, "far.md"), "F")
  symlinkSync(join(outside, "far.md"), join(root, "link.md"))
  execFileSync("mkfifo", [join(root, "pipe")])
  mkdirSync(join(root, "locked"))
  chmodSync(join(root, "locked"), 0)
  try {
    const { files, skipped } = await walk(root)
    expect(files.map(({ relative }) => relative)).toEqual(["a.md", "b/c/deep.txt"])
    expect(skipped).toEqual(
      expect.arrayContaining([
        { path: "link.md", reason: expect.stringContaining("symbolic link") },
        { path: "pipe", reason: "not a file" },
      ]),
    )
    if (process.getuid?.() !== 0) expect(skipped).toContainEqual({ path: "locked", reason: "no permission to read it" })
    expect(await walk(join(root, "pipe"))).toMatchObject({ files: [], skipped: [{ reason: "not a file or a folder" }] })
  } finally {
    chmodSync(join(root, "locked"), 0o755)
  }
})

it("reads plain UTF-8 only, and says in words why a file could not be read", () => {
  expect(utf8Text(new TextEncoder().encode("﻿one\r\ntwo\rthree"))).toBe("one\ntwo\nthree")
  expect(utf8Text(new Uint8Array([0x61, 0]))).toBeUndefined()
  expect(utf8Text(new Uint8Array([0xc0, 0xaf]))).toBeUndefined()
  expect(unreadable({ code: "ELOOP" })).toContain("symbolic link")
  expect(unreadable({ code: "ENOENT" })).toContain("disappeared")
  expect(unreadable(new Error("boom"))).toBe("could not be read: boom")
  expect(unreadable("odd")).toBe("could not be read")
})
