import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { configFilePath, resolvePaths, saveConfigFile } from "@wirecat/cli-base"
import { configPath } from "./config.js"
import { filesPaths } from "./paths.js"

/** memo's folders before and after it became wcat; wcat's first start moves `cli-memo` to `wcat`, so `wcat` is read first. */
const MEMO_HOMES = [
  { appName: "wcat", prefix: "WCAT" },
  { appName: "cli-memo", prefix: "MEMO" },
] as const

const MARKER = "migrated-from-memo.json"

/** The settings that moved with the notes: the folders, and the reader `sources suggest` sends text to. */
const MOVED = ["notes", "sources"] as const

const OLD_MARK = "memo:"
const NEW_MARK = "files:"

export interface Migration {
  from: string | null
  config: string[]
  folders: number
  maps: string[]
}

const readJson = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, "utf8"))
  } catch {
    return undefined
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)

const homeOf = (env: NodeJS.ProcessEnv) =>
  MEMO_HOMES.map((home) => resolvePaths({ ...home, env })).find(
    ({ config, state }) => existsSync(configFilePath(config)) || existsSync(join(state, "folders")),
  )

/** A folder's state with memo's mark on the files it exported turned into files' mark; every other entry as it was. */
export const renamedMarks = (state: unknown): unknown => {
  if (!isRecord(state) || !isRecord(state.files)) return state
  const files = Object.fromEntries(
    Object.entries(state.files).map(([path, value]) => [
      path,
      typeof value === "string" && value.startsWith(OLD_MARK) ? `${NEW_MARK}${value.slice(OLD_MARK.length)}` : value,
    ]),
  )
  return { ...state, files }
}

const copyConfig = (from: string, env: NodeJS.ProcessEnv): string[] => {
  const old = readJson(configFilePath(from))
  if (!isRecord(old)) return []
  const target = configPath(env)
  const current = readJson(target)
  const raw = isRecord(current) ? current : {}
  const defaults = isRecord(raw.defaults) ? { ...raw.defaults } : {}
  // A section files already has is the owner's newer choice; memo's copy never replaces it.
  const copied = MOVED.filter((key) => old[key] !== undefined && defaults[key] === undefined)
  if (copied.length === 0) return []
  for (const key of copied) defaults[key] = old[key]
  saveConfigFile(target, { ...raw, defaults })
  return copied.map((key) => `defaults.${key}`)
}

const copyFolderStates = (from: string, to: string): number => {
  const source = join(from, "folders")
  if (!existsSync(source)) return 0
  const target = join(to, "folders")
  mkdirSync(target, { recursive: true })
  let copied = 0
  for (const name of readdirSync(source)) {
    if (!name.endsWith(".json") || existsSync(join(target, name))) continue
    const state = readJson(join(source, name))
    if (state === undefined) continue
    writeFileSync(join(target, name), JSON.stringify(renamedMarks(state)))
    copied++
  }
  return copied
}

const copyMaps = (from: { config: string; state: string }, to: { config: string; state: string }): string[] => {
  const copied: string[] = []
  for (const [dir, name, into] of [
    [from.config, "people-notes.json", to.config],
    [from.state, "people-notes-imported.json", to.state],
  ] as const) {
    if (!existsSync(join(dir, name)) || existsSync(join(into, name))) continue
    mkdirSync(into, { recursive: true })
    copyFileSync(join(dir, name), join(into, name))
    copied.push(name)
  }
  return copied
}

/**
 * On files' first start: the notes and sources settings from memo's config, its notes folders' state (memo's mark on
 * exported files becomes files'), and the old people-notes map. Only files' own folders are written: memo's stay as
 * they are, and the owner's notes are never touched. Once: a marker in files' state folder records it, also when
 * there was nothing to copy.
 */
export const migrateFromMemo = (env: NodeJS.ProcessEnv): Migration | undefined => {
  const own = filesPaths(env)
  const marker = join(own.state, MARKER)
  if (existsSync(marker)) return undefined
  const home = homeOf(env)
  const done: Migration = home
    ? {
        from: home.config,
        config: copyConfig(home.config, env),
        folders: copyFolderStates(home.state, own.state),
        maps: copyMaps(home, own),
      }
    : { from: null, config: [], folders: 0, maps: [] }
  mkdirSync(own.state, { recursive: true })
  writeFileSync(marker, JSON.stringify({ ...done, at: new Date().toISOString() }))
  return done
}
