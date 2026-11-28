import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { beforeEach, expect, it } from "vitest"
import { configPath } from "../config.js"
import { answerOf } from "../testing/answer.js"
import { pdfOf, pngOf } from "../testing/office.js"
import { programFor } from "../testing/program.js"
import { fakeTesseract } from "../testing/tesseract.js"

let root: string
let vault: string
let env: NodeJS.ProcessEnv

const run = async (...args: string[]) => {
  const streams = captureStreams()
  await programFor({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
  return streams.stdout.join("")
}
const json = async (...args: string[]) => answerOf(await run(...args, "--json"))
const NODE_ONLY = dirname(process.execPath)

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "files-scans-"))
  vault = join(root, "vault")
  mkdirSync(join(vault, "Attachments"), { recursive: true })
  env = {
    ...process.env,
    PATH: NODE_ONLY,
    MESSAGING_STORE: join(root, "store.db"),
    FILES_CONFIG_DIR: join(root, "config"),
    FILES_STATE_DIR: join(root, "state"),
  }
  writeFileSync(join(vault, "Harbour.md"), "Harbour plan.\n")
  writeFileSync(join(vault, "Attachments", "Pasted.png"), pngOf("RENTAL"))
  writeFileSync(join(vault, "Attachments", "Blank.png"), pngOf("", "NOTEXT"))
  writeFileSync(join(vault, "scan.pdf"), pdfOf(""))
  await run("folders", "add", vault)
})

it("reads pictures by OCR once tesseract is installed, keeps one with no text out of the notes, and reads it once", async () => {
  const without = await json("sync", "--no-embed")
  const [first] = without.notes
  expect(without.scans).toEqual({ read_scans: "local", engine: null })
  expect(first.ocr).toEqual({
    read: 0,
    not_read: 1,
    pictures_waiting: 2,
    unavailable: expect.stringMatching(/^scans are not read: .*tesseract/),
  })
  expect(first.not_read).toEqual([
    { path: "scan.pdf", status: "needs-agent", reason: expect.stringMatching(/^scans are not read: .*tesseract/) },
  ])
  const shown = await run("sync", "--no-embed")
  expect(shown).toContain("  not read: scan.pdf — waits for OCR, below\n")
  expect(shown).toMatch(/\n {2}OCR: 0 read, 1 not read, 2 pictures waiting — scans are not read: .*tesseract/)

  const tesseract = fakeTesseract()
  env.PATH = `${tesseract.bin}:${NODE_ONLY}`
  const installed = await json("sync", "--no-embed")
  const [second] = installed.notes
  expect(installed.scans).toEqual({ read_scans: "local", engine: "ocr:v2:tesseract@5.3.0:rus+eng" })
  expect(second.ocr).toEqual({ read: 1, not_read: 2 })
  expect(second.not_read).toEqual([
    {
      path: "Attachments/Blank.png",
      status: "needs-agent",
      reason: "OCR found no text in the file (read by ocr:v2:tesseract@5.3.0:rus+eng)",
    },
    { path: "scan.pdf", status: "needs-agent", reason: expect.stringMatching(/^scans are not read: /) },
  ])
  expect((await json("notes", "list")).items.map(({ path }: { path: string }) => path).sort()).toEqual([
    "Attachments/Pasted.png",
    "Harbour.md",
  ])
  const found = await json("search", "notes", "scanneedle", "--exact")
  expect(found.items.map(({ path }: { path: string }) => path)).toEqual(["Attachments/Pasted.png"])
  const [state] = readdirSync(join(root, "state", "folders"))
  const saved = JSON.parse(readFileSync(join(root, "state", "folders", state as string), "utf8"))
  expect(saved.documents["Attachments/Pasted.png"]).toMatchObject({ extractor: "ocr:v2:tesseract@5.3.0:rus+eng" })
  expect(tesseract.calls()).toHaveLength(2)

  tesseract.reset()
  const again = (await json("sync", "--no-embed")).notes[0]
  expect(tesseract.calls()).toEqual([])
  expect(again.not_read.map(({ path }: { path: string }) => path)).toEqual(["Attachments/Blank.png", "scan.pdf"])

  const config = JSON.parse(readFileSync(configPath(env), "utf8"))
  writeFileSync(configPath(env), JSON.stringify({ ...config, defaults: { ...config.defaults, read_scans: "off" } }))
  const off = await json("sync", "--no-embed")
  expect(off.scans).toBeUndefined()
  expect(off.notes[0]).toMatchObject({ notes: 1, deleted: 1 })
  expect(tesseract.calls()).toEqual([])
})
