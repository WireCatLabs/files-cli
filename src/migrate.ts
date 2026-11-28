import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  Credentials,
  configFilePath,
  type KeyringStore,
  pathsAreOverridden,
  resolvePaths,
  saveConfigFile,
} from "@wirecat/cli-base"
import { installerOf } from "@wirecat/cli-base/update"
import { configPath } from "./config.js"
import { IDENTITY } from "./identity.js"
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

/** The providers whose key memo's sync enriched notes with, kept as `embeddings:<provider>` under memo's own service. */
const KEY_PROVIDERS = ["openai", "anthropic"] as const

export interface Migration {
  from: string | null
  config: string[]
  folders: number
  maps: string[]
  /** The providers whose key was copied; never the key. */
  keys: string[]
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
 * The `embeddings:<provider>` entries under one tool's own service, where cli-core's enrichment reads that tool's key.
 * Named as cli-core's embeddingKeys names them; cli-core 2.0.0 does not export it. No environment variable is read: a
 * key in the environment is no stored entry to copy.
 */
const enrichmentKeys = (appName: string, prefix: string, env: NodeJS.ProcessEnv, keyring: KeyringStore | undefined) => {
  const where = { appName, prefix, env }
  const credentials = new Credentials({
    configDir: resolvePaths(where).config,
    service: appName,
    isolated: pathsAreOverridden(where),
    env,
    ...(keyring ? { keyring } : {}),
    warn: (message) => process.stderr.write(`${message}\n`),
  })
  return {
    read: (provider: string) => credentials.read(`embeddings:${provider}`)?.secret,
    write: (provider: string, key: string) => credentials.write(`embeddings:${provider}`, key, { signIn: true }),
  }
}

/**
 * memo's enrichment key for each provider, copied into files' own entry, which cli-core's enrichment reads for files.
 * wcat's entry is read first, then cli-memo's. memo's entry stays, and files' own is never replaced.
 */
const copyKeys = (env: NodeJS.ProcessEnv, keyring: KeyringStore | undefined): string[] => {
  const own = enrichmentKeys(IDENTITY.appName, IDENTITY.envPrefix, env, keyring)
  const homes = MEMO_HOMES.map(({ appName, prefix }) => enrichmentKeys(appName, prefix, env, keyring))
  const copied: string[] = []
  for (const provider of KEY_PROVIDERS) {
    if (own.read(provider) !== undefined) continue
    const found = homes.map((home) => home.read(provider)).find((key) => key !== undefined)
    if (found === undefined) continue
    own.write(provider, found)
    copied.push(provider)
  }
  return copied
}

/** The keys, or none when the keyring does not answer: that must not stop the command, and a later start tries again. */
const keysIfAnswered = (env: NodeJS.ProcessEnv, keyring: KeyringStore | undefined): string[] | undefined => {
  try {
    return copyKeys(env, keyring)
  } catch {
    return undefined
  }
}

const writeMarker = (path: string, done: Migration, keysPending: boolean) => {
  mkdirSync(join(path, ".."), { recursive: true })
  writeFileSync(path, JSON.stringify({ ...done, keys_pending: keysPending, at: new Date().toISOString() }))
}

/**
 * On files' first start: the notes and sources settings from memo's config, its notes folders' state (memo's mark on
 * exported files becomes files'), the old people-notes map and memo's enrichment keys. Only files' own folders and
 * keyring entries are written: memo's stay as they are, and the owner's notes are never touched. Once: a marker in
 * files' state folder records it, also when there was nothing to copy. Only the keys are tried again, on a later start,
 * when the keyring did not answer.
 */
export const migrateFromMemo = (env: NodeJS.ProcessEnv, keyring?: KeyringStore): Migration | undefined => {
  const own = filesPaths(env)
  const marker = join(own.state, MARKER)
  if (existsSync(marker)) {
    const saved = readJson(marker)
    if (!isRecord(saved) || saved.keys_pending !== true) return undefined
    const keys = keysIfAnswered(env, keyring)
    if (keys === undefined) return undefined
    const done = { ...(saved as unknown as Migration), keys }
    writeMarker(marker, done, false)
    return done
  }
  const home = homeOf(env)
  // Without memo's folders there is no memo to take keys from, so a new owner's first start never asks the keyring.
  const keys = home ? keysIfAnswered(env, keyring) : []
  const done: Migration = home
    ? {
        from: home.config,
        config: copyConfig(home.config, env),
        folders: copyFolderStates(home.state, own.state),
        maps: copyMaps(home, own),
        keys: keys ?? [],
      }
    : { from: null, config: [], folders: 0, maps: [], keys: keys ?? [] }
  writeMarker(marker, done, keys === undefined)
  return done
}

/**
 * Only an installed files moves memo's data. A build in a checkout runs under dev scripts and agents, often with the
 * owner's real home, and must never copy or rewrite the owner's live memo data.
 */
export const isInstalledCopy = (script: string | undefined): boolean => {
  if (!script) return false
  try {
    const installer = installerOf(realpathSync(script))
    return installer !== "checkout" && installer !== "unknown"
  } catch {
    return false
  }
}
