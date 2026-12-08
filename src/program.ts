import { join } from "node:path"
import { type KeyringStore, processStreams, resolvePaths, type Streams } from "@wirecat/cli-base"
import {
  appDoctorCommand,
  appMcpCommand,
  appUpdate,
  commandsCommand,
  configCommand,
  createProgram as createSharedProgram,
  outputFor,
  type ProgramDefinition,
  type ProgramOptions,
  type RunOptions,
  run as runShared,
  runsCommand,
  skillCommand,
  upgradeCommand,
} from "@wirecat/cli-core"
import type { FetchPageOptions } from "@wirecat/cli-core/documents"
import { Command } from "commander"
import { trackAnswers } from "./answer.js"
import { configuration } from "./config.js"
import { notesFolderCheck } from "./doctor.js"
import { declareOwnAnswers } from "./entities.js"
import { IDENTITY, PACKAGE, SKILL } from "./identity.js"
import type { Hear, SpeechSeams } from "./import/audio.js"
import { importCommand } from "./import/command.js"
import { isInstalledCopy, migrateFromMemo } from "./migrate.js"
import { notesCommand } from "./notes/command.js"
import { foldersCommand } from "./notes/folders-command.js"
import { noteLinksCommand } from "./people/command.js"
import { searchCommand } from "./search.js"
import { sourcesCommand } from "./sources/command.js"
import { syncCommand } from "./sync.js"
import { provideTerminal, type Terminal } from "./terminal.js"

const update = appUpdate({
  packageName: PACKAGE,
  command: IDENTITY.command,
  version: IDENTITY.version,
  entry: import.meta.url,
  statePath: (env) =>
    join(resolvePaths({ appName: IDENTITY.appName, prefix: IDENTITY.envPrefix, env }).state, "update-check.json"),
  // biome-ignore lint/plugin/no-own-settings: the update check runs before any command exists to give baseContext
  enabled: (env) => configuration.resolveSettings({}, { env, needsProfile: false }).updateCheck,
  offVariables: [`${IDENTITY.envPrefix}_NO_UPDATE_CHECK`],
})

const mcpCommand = () =>
  appMcpCommand(IDENTITY, configuration, {
    name: "notes folders",
    untrusted: ["note text", "document text", "transcripts", "file names"],
    permissionExample: "notes.add=deny",
    skill: SKILL,
  })

/** What a test hands `run()` beside cli-core's own, in place of this computer's terminal, network and speech model. */
export interface FilesEnvironment extends RunOptions {
  terminal?: Terminal
  fetchPage?: FetchPageOptions
  readerFetch?: typeof fetch
  hear?: Hear
  speech?: SpeechSeams
}

/**
 * The file commands are built for one run, with that run's streams, environment and keyring: they read them when they
 * act, not from cli-core's context.
 */
const fileCommands = (options: FilesEnvironment): Command[] => {
  const streams: Streams = options.streams ?? processStreams
  const env = options.env ?? process.env
  const keyring: KeyringStore | undefined = options.keyring
  const root = new Command(IDENTITY.command)
  notesCommand(root, streams, env)
  noteLinksCommand(root, streams, env)
  foldersCommand(root, streams, env)
  sourcesCommand(root, streams, env, {
    ...(options.fetchPage ? { fetch: options.fetchPage } : {}),
    readers: { ...(options.readerFetch ? { fetch: options.readerFetch } : {}), ...(keyring ? { keyring } : {}) },
  })
  importCommand(root, streams, env, {
    keyring,
    ...(options.hear ? { hear: options.hear } : {}),
    ...(options.speech ? { speech: options.speech } : {}),
  })
  syncCommand(root, streams, env, keyring)
  searchCommand(root, streams, env)
  trackAnswers(root)
  declareOwnAnswers(root)
  return [...root.commands]
}

export const definition = (options: FilesEnvironment = {}): ProgramDefinition => ({
  app: IDENTITY,
  // The daily "a newer version exists" line after a command that succeeded; WCFILES_NO_UPDATE_CHECK turns it off.
  update,
  // The whole object: cli-core refuses a command by its key only when it gets the permission table too.
  configuration,
  firstScreen: {
    pitch: "your notes folders, PDFs and transcripts in the shared local store, searchable by your agent.",
    can: [
      { command: "folders add <path>", does: "give a notes folder or an Obsidian vault an id" },
      { command: "sync", does: "bring every notes folder up to date in the store" },
      { command: 'search notes "budget"', does: "notes by words and by meaning" },
      { command: "import <path> --account import:<name>", does: "a folder of PDFs, documents or recordings" },
      { command: "sources add <file or url>", does: "one file, web page or pasted text" },
      { command: "notes add <text>", does: "a note of your own about a person or a project" },
    ],
    profile: false,
    start: "files folders add <path>",
  },
  commands: () => [
    ...fileCommands(options),
    commandsCommand(IDENTITY),
    appDoctorCommand(IDENTITY, configuration, { packageName: PACKAGE, local: notesFolderCheck }),
    skillCommand(IDENTITY, SKILL),
    mcpCommand(),
    upgradeCommand(IDENTITY, PACKAGE, (command) => ({
      ...outputFor(command),
      installer: () => update.installer({}),
      latest: () => update.latest({}),
      install: (argv) => update.runUpdate(argv, {}),
    })),
    configCommand(IDENTITY, configuration),
    runsCommand(IDENTITY),
  ],
  configure: (program) => provideTerminal(program, options.terminal),
  prepare: (_program, environment) => {
    if (!isInstalledCopy(process.argv[1])) return
    migrateFromMemo(options.env ?? process.env, options.keyring ?? (environment.keyring as KeyringStore | undefined))
  },
})

export const createProgram = (options?: ProgramOptions): Command => createSharedProgram(definition(), options)

export const run = (argv: string[], options: FilesEnvironment = {}): Promise<number> =>
  runShared(argv, definition(options), options)
