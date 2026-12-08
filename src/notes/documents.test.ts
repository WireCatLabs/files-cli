import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CliError } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import type { LoadEngine } from "@wirecat/cli-core/documents"
import { describe, expect, it, vi } from "vitest"
import { folderNotes, importNotes } from "./import.js"

describe("document ingestion", () => {
  it("reads a file kept as too large once the file budget is raised", async () => {
    const root = mkdtempSync(join(tmpdir(), "files-budget-")),
      vault = join(root, "vault")
    const env = { ...process.env, WCFILES_STATE_DIR: join(root, "state") }
    mkdirSync(vault)
    writeFileSync(join(vault, "big.md"), `# Big\n\n${"synthetic line\n".repeat(140_000)}`)
    const store = await openStore({ path: join(root, "store.db") })
    try {
      const made = await store.notes.addFolder({ name: "vault" })
      const folder = { id: made.id, path: vault, format: "obsidian" as const }
      vi.stubEnv("MESSAGING_ATTACHMENT_MAX_MIB", "1")
      try {
        expect((await importNotes(store, folder, { env })).notRead).toEqual([{ path: "big.md", status: "too-large" }])
      } finally {
        vi.unstubAllEnvs()
      }
      const raised = await importNotes(store, folder, { env })
      expect(raised.notRead ?? []).toEqual([])
      expect(raised.changed).toBe(1)
    } finally {
      await store.close()
    }
  })

  it("imports CSV and extractor text, reports unsupported/unreadable/scan states and notices equal-size edits", async () => {
    const root = mkdtempSync(join(tmpdir(), "files-formats-")),
      vault = join(root, "vault")
    const env = { ...process.env, WCFILES_STATE_DIR: join(root, "state") }
    mkdirSync(vault)
    const csv = join(vault, "budget.csv")
    writeFileSync(csv, "name,value\nAlpha,100\n")
    writeFileSync(join(vault, "proposal.docx"), Buffer.from("PK\x03\x04synthetic"))
    writeFileSync(join(vault, "legacy.doc"), "legacy")
    writeFileSync(join(vault, "scan.pdf"), "%PDF-synthetic")
    const load: LoadEngine = async () => ({
      getDocumentProxy: async () => ({ numPages: 1, loadingTask: { destroy: async () => {} } }),
      extractText: async () => ({ text: "" }),
    })
    const store = await openStore({ path: join(root, "store.db") })
    try {
      const made = await store.notes.addFolder({ name: "vault" })
      const folder = { id: made.id, path: vault, format: "obsidian" as const }
      const first = await importNotes(store, folder, { loadEngine: load, env })
      expect(first.changed).toBe(1)
      expect(first.notRead).toEqual([
        { path: "legacy.doc", status: "unsupported" },
        { path: "proposal.docx", status: "unreadable" },
        { path: "scan.pdf", status: "needs-agent" },
      ])
      const [budget] = await folderNotes(store, folder.id)
      const mine = await store.notes.addNote({ text: "My assessment", about: [budget?.ref as string] })
      const stamp = new Date("2026-10-08T00:00:00Z")
      utimesSync(csv, stamp, stamp)
      await importNotes(store, folder, { loadEngine: load, env })
      writeFileSync(csv, "name,value\nBravo,200\n")
      const later = new Date("2026-10-08T00:00:01Z")
      utimesSync(csv, later, later)
      expect((await importNotes(store, folder, { loadEngine: load, env })).changed).toBe(1)
      expect((await store.notes.note(budget?.ref as string)).text).toContain("name: Bravo; value: 200")

      renameSync(csv, join(vault, "renamed.csv"))
      const moved = await importNotes(store, folder, { loadEngine: load, env })
      expect(moved).toMatchObject({ renamed: 1, deleted: 0 })
      expect(await store.notes.note(budget?.ref as string)).toMatchObject({ path: "renamed.csv", deletedAt: null })
      expect((await store.notes.notes({ about: budget?.ref as string })).items.map(({ ref }) => ref)).toContain(
        mine.ref,
      )
      expect(readFileSync(join(vault, "renamed.csv"), "utf8")).toBe("name,value\nBravo,200\n")
    } finally {
      await store.close()
    }
  })

  it("reads a scanned PDF an earlier sync kept as not read once a scan reader is given, and saves its reading", async () => {
    const root = mkdtempSync(join(tmpdir(), "files-scan-pdf-")),
      vault = join(root, "vault")
    const env = { ...process.env, WCFILES_STATE_DIR: join(root, "state") }
    mkdirSync(vault)
    writeFileSync(join(vault, "scan.pdf"), "%PDF-synthetic")
    const load: LoadEngine = async () => ({
      getDocumentProxy: async () => ({ numPages: 1, loadingTask: { destroy: async () => {} } }),
      extractText: async () => ({ text: "" }),
    })
    const read = vi.fn(async (bytes: () => Promise<Uint8Array>, file: { name: string; mime: string }) => {
      if (file.name !== "scan.pdf") throw new CliError("validation_error", "not a scan")
      expect(file.mime).toBe("application/pdf")
      expect(Buffer.from(await bytes()).toString()).toBe("%PDF-synthetic")
      return "Scanned harbour lease"
    })
    const store = await openStore({ path: join(root, "store.db") })
    try {
      const made = await store.notes.addFolder({ name: "vault" })
      const folder = { id: made.id, path: vault, format: "obsidian" as const }
      expect((await importNotes(store, folder, { loadEngine: load, env })).notRead).toEqual([
        { path: "scan.pdf", status: "needs-agent" },
      ])
      const scanned = await importNotes(store, folder, {
        loadEngine: load,
        env,
        scans: { extractor: "ocr:test", read },
      })
      expect(scanned).toMatchObject({ notes: 1, changed: 1, ocr: { read: 1, notRead: 0 } })
      expect(scanned.notRead).toBeUndefined()
      const [note] = await folderNotes(store, folder.id)
      expect(note?.text).toBe("Scanned harbour lease")
      const [state] = readdirSync(join(root, "state", "folders"))
      const saved = JSON.parse(readFileSync(join(root, "state", "folders", state as string), "utf8"))
      expect(saved.documents["scan.pdf"]).toMatchObject({ extractor: "ocr:test" })
      await importNotes(store, folder, { loadEngine: load, env, scans: { extractor: "ocr:test", read } })
      expect(read.mock.calls.filter(([, file]) => file.name === "scan.pdf")).toHaveLength(1)
    } finally {
      await store.close()
    }
  })

  it("does not read a scanned PDF again while the reader refuses every PDF the same way", async () => {
    const root = mkdtempSync(join(tmpdir(), "files-scan-refused-")),
      vault = join(root, "vault")
    const env = { ...process.env, WCFILES_STATE_DIR: join(root, "state") }
    mkdirSync(vault)
    writeFileSync(join(vault, "lease.pdf"), "%PDF-synthetic")
    const load: LoadEngine = async () => ({
      getDocumentProxy: async () => ({ numPages: 1, loadingTask: { destroy: async () => {} } }),
      extractText: async () => ({ text: "" }),
    })
    const read = vi.fn(async (_bytes: () => Promise<Uint8Array>, file: { name: string; mime: string }) => {
      throw new CliError("validation_error", `scans are not read: no PDF engine for ${file.mime}`)
    })
    const store = await openStore({ path: join(root, "store.db") })
    try {
      const made = await store.notes.addFolder({ name: "vault" })
      const folder = { id: made.id, path: vault, format: "obsidian" as const }
      const scans = { extractor: "ocr:test", read }
      for (const _ of [1, 2])
        expect((await importNotes(store, folder, { loadEngine: load, env, scans })).notRead).toEqual([
          { path: "lease.pdf", status: "needs-agent", reason: "scans are not read: no PDF engine for application/pdf" },
        ])
      expect(read.mock.calls.filter(([, file]) => file.name === "lease.pdf")).toHaveLength(1)
    } finally {
      await store.close()
    }
  })
})
