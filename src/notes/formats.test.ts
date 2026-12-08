import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { expect, it } from "vitest"
import { answerOf } from "../testing/answer.js"
import { docxOf, pdfOf, xlsxOf } from "../testing/office.js"
import { programFor } from "../testing/program.js"

it("finds a PDF, Word, sheet, CSV, RTF and text file by their words, a row with its column names", async () => {
  const root = mkdtempSync(join(tmpdir(), "files-formats-"))
  const vault = join(root, "vault")
  mkdirSync(vault)
  const env = {
    ...process.env,
    MESSAGING_STORE: join(root, "store.db"),
    WCFILES_CONFIG_DIR: join(root, "config"),
    WCFILES_STATE_DIR: join(root, "state"),
  }
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    await programFor({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
    return streams.stdout.join("")
  }
  writeFileSync(join(vault, "audit.pdf"), pdfOf("Lantern audit is due"))
  writeFileSync(join(vault, "plan.docx"), docxOf(["Delivery plan", "Lantern trucks on Monday"]))
  writeFileSync(
    join(vault, "budget.xlsx"),
    xlsxOf("Budget", [
      ["Item", "Amount"],
      ["Lantern", "1200"],
    ]),
  )
  writeFileSync(join(vault, "costs.csv"), "item,cost\nLantern oil,40\n")
  writeFileSync(join(vault, "minutes.rtf"), "{\\rtf1\\ansi Lantern minutes\\par}")
  writeFileSync(join(vault, "old.xls"), Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))
  writeFileSync(join(vault, "todo.txt"), "Lantern glass\n")
  await run("folders", "add", vault)
  const synced = answerOf(await run("sync", "--no-embed", "--json"))
  expect(synced.notes[0]).toMatchObject({ notes: 6, not_read: [{ path: "old.xls", status: "unsupported" }] })

  const found = answerOf(await run("search", "notes", "lantern", "--exact", "--json"))
  const excerpts = Object.fromEntries(
    found.items.map(({ path, excerpt }: { path: string; excerpt: string }) => [path, excerpt]),
  )
  expect(excerpts).toEqual({
    "audit.pdf": expect.stringContaining("Lantern audit is due"),
    "plan.docx": expect.stringContaining("Lantern trucks on Monday"),
    "budget.xlsx": expect.stringContaining("Row 2: Item: Lantern; Amount: 1200"),
    "costs.csv": expect.stringContaining("Row 2: item: Lantern oil; cost: 40"),
    "minutes.rtf": expect.stringContaining("Lantern minutes"),
    "todo.txt": expect.stringContaining("Lantern glass"),
  })
  const text = await run("search", "notes", "lantern", "--exact")
  expect(text).toContain("budget.xlsx\n  Row 2: Item: Lantern; Amount: 1200")
})
