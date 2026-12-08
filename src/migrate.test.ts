import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { brokenKeyring, memoryKeyring } from "@wirecat/cli-base"
import { expect, it } from "vitest"
import { isInstalledCopy, migrateFromMemo, renamedMarks } from "./migrate.js"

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
    WCFILES_CONFIG_DIR: join(root, "files", "config"),
    WCFILES_STATE_DIR: join(root, "files", "state"),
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

  expect(migrateFromMemo(env, memoryKeyring())).toMatchObject({
    from: join(root, "cli-memo", "config"),
    config: ["defaults.notes", "defaults.sources"],
    folders: 1,
    maps: ["people-notes.json"],
    keys: [],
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
  expect(migrateFromMemo(env, memoryKeyring())).toBeUndefined()
  expect(existsSync(join(root, "files", "state", "folders", "f2.json"))).toBe(false)
})

it("reads wcat's folders before memo's old ones, and keeps a setting files already has", () => {
  const { root, env } = places()
  write(join(root, "cli-memo", "config", "config.json"), { notes: { folders: ["/old/path"] } })
  write(join(root, "wcat", "config", "config.json"), { notes: { folders: [FOLDER] }, sources: { reader: "codex" } })
  write(join(root, "files", "config", "config.json"), { defaults: { sources: { reader: "claude-code" } } })

  expect(migrateFromMemo(env, memoryKeyring())).toMatchObject({
    from: join(root, "wcat", "config"),
    config: ["defaults.notes"],
  })
  expect(read(join(root, "files", "config", "config.json"))).toEqual({
    defaults: { sources: { reader: "claude-code" }, notes: { folders: [FOLDER] } },
  })
})

it("marks the migration done when memo was never here", () => {
  const { root, env } = places()
  expect(migrateFromMemo(env, memoryKeyring())).toEqual({ from: null, config: [], folders: 0, maps: [], keys: [] })
  expect(existsSync(join(root, "files", "state", "migrated-from-memo.json"))).toBe(true)
  expect(existsSync(join(root, "files", "config", "config.json"))).toBe(false)
})

it("leaves a state without memo's mark, or of another shape, as it was", () => {
  expect(renamedMarks({ files: { "a.md": "1:2:abc" } })).toEqual({ files: { "a.md": "1:2:abc" } })
  expect(renamedMarks("not a state")).toBe("not a state")
})

const OLD_KEY = "sk-synthetic-cli-memo-0000"
const WCAT_KEY = "sk-synthetic-wcat-0000"

/** Where a key landed: each keyring entry holding it, by service and account. */
const holders = (keyring: ReturnType<typeof memoryKeyring>, key: string) =>
  [...keyring.entries].filter(([, secret]) => secret === key).map(([entry]) => entry)

it("copies memo's enrichment key into files' own entry, wcat's first, and keeps memo's", () => {
  const { root, env } = places()
  write(join(root, "cli-memo", "config", "config.json"), {})
  const keyring = memoryKeyring({
    "cli-memo:embeddings:openai": OLD_KEY,
    "wcat:embeddings:openai": WCAT_KEY,
    "cli-memo:embeddings:anthropic": OLD_KEY,
  })

  expect(migrateFromMemo(env, keyring)).toMatchObject({ keys: ["openai", "anthropic"] })

  const files = (key: string) => holders(keyring, key).filter((entry) => entry.startsWith("files-cli"))
  expect(files(WCAT_KEY)).toEqual([expect.stringMatching(/embeddings:openai$/)])
  expect(files(OLD_KEY)).toEqual([expect.stringMatching(/embeddings:anthropic$/)])
  expect(keyring.entries.get("cli-memo:embeddings:openai")).toBe(OLD_KEY)
  expect(keyring.entries.get("wcat:embeddings:openai")).toBe(WCAT_KEY)
})

it("never replaces a key files already keeps", () => {
  const { root, env } = places()
  write(join(root, "cli-memo", "config", "config.json"), {})
  const keyring = memoryKeyring({ "cli-memo:embeddings:openai": OLD_KEY })
  migrateFromMemo(env, keyring)
  const before = new Map(keyring.entries)
  const again = places()
  write(join(again.root, "cli-memo", "config", "config.json"), {})
  const moved = { ...again.env, WCFILES_CONFIG_DIR: env.WCFILES_CONFIG_DIR, MEMO_CONFIG_DIR: again.env.MEMO_CONFIG_DIR }
  expect(migrateFromMemo(moved, keyring)).toMatchObject({
    keys: [],
  })
  expect(keyring.entries).toEqual(before)
})

it("tries only the keys again when the keyring did not answer", () => {
  const { root, env } = places()
  write(join(root, "cli-memo", "config", "config.json"), { notes: { folders: [FOLDER] } })
  expect(migrateFromMemo(env, brokenKeyring())).toMatchObject({ config: ["defaults.notes"], keys: [] })
  // The owner drops the copied setting; the retry copies the key and leaves the setting dropped.
  write(join(root, "files", "config", "config.json"), { defaults: {} })
  expect(migrateFromMemo(env, memoryKeyring({ "cli-memo:embeddings:openai": OLD_KEY }))).toMatchObject({
    keys: ["openai"],
  })
  expect(read(join(root, "files", "config", "config.json"))).toEqual({ defaults: {} })
  expect(migrateFromMemo(env, memoryKeyring({ "cli-memo:embeddings:openai": OLD_KEY }))).toBeUndefined()
})

it("asks no keyring when memo was never here", () => {
  const { env } = places()
  expect(migrateFromMemo(env, brokenKeyring())).toMatchObject({ from: null, keys: [] })
})

it("moves memo's data only from an installed files, never from a build in a checkout", () => {
  const root = mkdtempSync(join(tmpdir(), "files-installed-"))
  const at = (path: string) => {
    mkdirSync(join(root, path, ".."), { recursive: true })
    writeFileSync(join(root, path), "")
    return join(root, path)
  }
  expect(isInstalledCopy(at("lib/node_modules/@wirecat/files-cli/dist/bin/files.js"))).toBe(true)
  expect(isInstalledCopy(at("pnpm/global/5/.pnpm/@wirecat+files-cli@1.0.0/node_modules/x/dist/bin/files.js"))).toBe(
    true,
  )
  expect(isInstalledCopy(at("files-cli/dist/bin/files.js"))).toBe(false)
  expect(isInstalledCopy(at("files-cli/bin/files.js"))).toBe(false)
  expect(isInstalledCopy(join(root, "missing.js"))).toBe(false)
  expect(isInstalledCopy(undefined)).toBe(false)
})
