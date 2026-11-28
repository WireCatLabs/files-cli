import { CliError, configFilePath, resolvePaths, saveConfigFile } from "@wirecat/cli-base"
import {
  baseContext,
  type Configuration,
  commandPermissions,
  DEFAULT_DECISION_POLICY,
  type DecisionPolicy,
  fromFile,
  issueMessage,
  onThisComputer,
  readConfigFile,
  settingsFor,
} from "@wirecat/cli-core"
import { DOCUMENT_SCAN_SETTINGS, type ScanReaderChoice } from "@wirecat/cli-core/documents"
import type { Command } from "commander"
import * as v from "valibot"
import { IDENTITY } from "./identity.js"
import { DIALECTS } from "./notes/dialects/index.js"

const NotesSchema = v.strictObject({
  /** A bare path is the form before folder ids; `files folders add` turns it into an entry. */
  folders: v.array(
    v.union([
      v.string(),
      v.strictObject({
        id: v.pipe(v.string(), v.minLength(1)),
        path: v.pipe(v.string(), v.minLength(1)),
        format: v.optional(v.picklist(DIALECTS)),
      }),
    ]),
  ),
  ignore: v.optional(v.array(v.string())),
  /** `false` keeps notes out of search by meaning: `files sync` does not embed them. */
  embed: v.optional(v.boolean()),
  /** Where `files notes export` and `--export` write internal notes when no folder is given. */
  export: v.optional(
    v.strictObject({ dir: v.pipe(v.string(), v.minLength(1)), format: v.optional(v.picklist(DIALECTS)) }),
  ),
})

/** The reader `files sources suggest` sends a source's text to, and its model; only the owner picks them. */
const SourcesSchema = v.strictObject({
  reader: v.optional(v.pipe(v.string(), v.minLength(1))),
  model: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(200))),
  /** Where the Ollama reader is, when not on its own port: an address on this computer only. */
  base_url: v.optional(v.pipe(v.string(), v.check(onThisComputer, "use an address on this computer"))),
})

const OwnSchema = v.object({ notes: v.optional(NotesSchema), sources: v.optional(SourcesSchema) })

/** The settings files keeps for the whole program, under `defaults` in its config file beside cli-core's own. */
export type Config = v.InferOutput<typeof OwnSchema>

/** Each command is checked against its own path (`notes.list`); add the keys a command checks inside itself. */
export const permissions = commandPermissions()

export const configuration: Configuration = settingsFor(IDENTITY, {
  permissions,
  defaults: { notes: v.optional(NotesSchema), sources: v.optional(SourcesSchema) },
  profile: DOCUMENT_SCAN_SETTINGS.profile,
  settings: DOCUMENT_SCAN_SETTINGS.settings,
})

/** `read_scans`: who reads the text of scans and pictures in the notes folders; `local` unless set. */
export const readScans = (command: Command): ScanReaderChoice => {
  // files keeps no profiles: the setting is the whole program's, under `defaults`.
  const { settings } = baseContext(command, (flags, options) =>
    configuration.resolveSettings(flags, { ...options, needsProfile: false }),
  )
  return fromFile<ScanReaderChoice>(settings, "read_scans", "local").value
}

export const configPath = (env: NodeJS.ProcessEnv = process.env): string =>
  configFilePath(resolvePaths({ appName: IDENTITY.appName, prefix: IDENTITY.envPrefix, env }).config)

type Raw = Record<string, unknown> & { defaults?: Record<string, unknown> }

const rawConfig = (env: NodeJS.ProcessEnv): Raw => {
  const read = readConfigFile(configPath(env))
  if ("issue" in read) throw new CliError("configuration_error", issueMessage([read.issue], "files doctor"))
  return read.raw !== null && typeof read.raw === "object" ? (read.raw as Raw) : {}
}

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => {
  const { defaults = {} } = rawConfig(env)
  const parsed = v.safeParse(OwnSchema, { notes: defaults.notes, sources: defaults.sources })
  if (!parsed.success)
    throw new CliError(
      "configuration_error",
      `${configPath(env)}: ${parsed.issues.map((issue) => `${v.getDotPath(issue) ?? "defaults"} ${issue.message}`).join("; ")} — files doctor`,
    )
  return parsed.output
}

/** Changes the notes and sources settings and keeps the rest of the file as written. */
export const updateConfig = (change: (config: Config) => Config, env: NodeJS.ProcessEnv = process.env): Config => {
  const next = change(loadConfig(env))
  const raw = rawConfig(env)
  const defaults: Record<string, unknown> = { ...raw.defaults }
  for (const key of ["notes", "sources"] as const)
    if (next[key] === undefined) delete defaults[key]
    else defaults[key] = next[key]
  saveConfigFile(configPath(env), { ...raw, defaults })
  return next
}

/** files decides no proposals, so an agent never decides one for the owner here. */
export const decisionPolicy = (_env: NodeJS.ProcessEnv): DecisionPolicy => DEFAULT_DECISION_POLICY
