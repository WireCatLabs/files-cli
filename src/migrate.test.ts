import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { migrateFromMemo, renamedMarks } from "./migrate.js"

const write = (path: string, value: unknown) => {
  mkdirSync(join(path, ".."), { recursive: true })
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value))
}

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"))

/** Every folder in one temp root: memo's old and new homes, files' own, and a notes folder of the owner's. */
const places = () => {
  const root = mkdtempSync(join(tmpdir(), "files-migrate-"))
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    MEMO_CONFIG_DIR: join(root, "cli-memo", "config"),
    MEMO_STATE_DIR: join(root, "cli-memo", "state"),
    WCAT_CONFIG_DIR: join(root, "wcat", "config"),
    WCAT_STATE_DIR: join(root, "wcat", "state"),
    FILES_CONFIG_DIR: join(root, "files", "config"),
    FILES_STATE_DIR: join(root, "files", "state"),
  }
  return { root, env }
}

const FOLDER = { id: "f1", path: "/synthetic/vault" }
const STATE = {
  files: { "a.md": "1:2:abc", "exported.md": "memo:3:4:def" },
  documents: {},
  format: "obsidian",
}

it("copies memo's notes settings and folder state, with memo's mark on exported files renamed, once", () => {
  const { root, env } = places()
  const vault = join(root, "vault")
  write(join(vault, "exported.md"), "---\nmemo-id: n1\n---\nmine\n")
  write(join(root, "cli-memo", "config", "config.json"), {
    notes: { folders: [FOLDER], embed: false },
    sources: { reader: "ollama" },
    update_check: false,
  })
  write(join(root, "cli-memo", "state", "folders", "f1.json"), STATE)
  write(join(root, "cli-memo", "config", "people-notes.json"), { "uid-1": "/synthetic/vault/a.md" })

  expect(migrateFromMemo(env)).toMatchObject({
    from: join(root, "cli-memo", "config"),
    config: ["defaults.notes", "defaults.sources"],
    folders: 1,
    maps: ["people-notes.json"],
  })
  expect(read(join(root, "files", "config", "config.json"))).toEqual({
    defaults: { notes: { folders: [FOLDER], embed: false }, sources: { reader: "ollama" } },
  })
  expect(read(join(root, "files", "state", "folders", "f1.json")).files).toEqual({
    "a.md": "1:2:abc",
    "exported.md": "files:3:4:def",
  })
  expect(read(join(root, "files", "config", "people-notes.json"))).toEqual({ "uid-1": "/synthetic/vault/a.md" })
  // memo's own files and the owner's notes stay as they were.
  expect(read(join(root, "cli-memo", "state", "folders", "f1.json"))).toEqual(STATE)
  expect(readFileSync(join(vault, "exported.md"), "utf8")).toBe("---\nmemo-id: n1\n---\nmine\n")

  write(join(root, "cli-memo", "state", "folders", "f2.json"), STATE)
  expect(migrateFromMemo(env)).toBeUndefined()
  expect(existsSync(join(root, "files", "state", "folders", "f2.json"))).toBe(false)
})

it("reads wcat's folders before memo's old ones, and keeps a setting files already has", () => {
  const { root, env } = places()
  write(join(root, "cli-memo", "config", "config.json"), { notes: { folders: ["/old/path"] } })
  write(join(root, "wcat", "config", "config.json"), { notes: { folders: [FOLDER] }, sources: { reader: "codex" } })
  write(join(root, "files", "config", "config.json"), { defaults: { sources: { reader: "claude-code" } } })

  expect(migrateFromMemo(env)).toMatchObject({ from: join(root, "wcat", "config"), config: ["defaults.notes"] })
  expect(read(join(root, "files", "config", "config.json"))).toEqual({
    defaults: { sources: { reader: "claude-code" }, notes: { folders: [FOLDER] } },
  })
})

it("marks the migration done when memo was never here", () => {
  const { root, env } = places()
  expect(migrateFromMemo(env)).toEqual({ from: null, config: [], folders: 0, maps: [] })
  expect(existsSync(join(root, "files", "state", "migrated-from-memo.json"))).toBe(true)
  expect(existsSync(join(root, "files", "config", "config.json"))).toBe(false)
})

it("leaves a state without memo's mark, or of another shape, as it was", () => {
  expect(renamedMarks({ files: { "a.md": "1:2:abc" } })).toEqual({ files: { "a.md": "1:2:abc" } })
  expect(renamedMarks("not a state")).toBe("not a state")
})
