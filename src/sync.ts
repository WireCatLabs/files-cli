import { type ErrorCode, errorCodes, type KeyringStore, type Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import {
  environmentOf,
  FETCH,
  markStoreDamaged,
  notLocalPaths,
  openStore,
  setExitCode,
  storePath,
} from "@wirecat/cli-core"
import {
  attachmentMaxBytes,
  type Engine,
  engineMissing,
  type ScanReaderChoice,
  scanReader,
  sizeText,
} from "@wirecat/cli-core/documents"
import { type Command, Option } from "commander"
import { answers, itemAnswer } from "./answer.js"
import { APP, STORE_CLIENT } from "./app.js"
import { decisionPolicy, loadConfig, readScans } from "./config.js"
import { errorObject } from "./failure.js"
import { boundFolders, UNBOUND, unboundReason } from "./notes/bound.js"
import { type EnrichmentReport, embedNoteChunks, type NoteChunksEmbedded } from "./notes/embed.js"
import { noteFolders } from "./notes/folders.js"
import { importNotes, type NotesImport } from "./notes/import.js"
import { collect } from "./options.js"
import { importNotesMap } from "./people/notes-map.js"
import { progressLine } from "./progress.js"
import { withImportLock } from "./run/lock.js"

// An unexpected crash has no standard code to name it by; it still leaves the answer incomplete.
const issuesOf = (failed: SyncRun["failed"]) =>
  failed.flatMap(({ code, source }) =>
    (errorCodes as readonly string[]).includes(code) ? [{ code: code as ErrorCode, source }] : [],
  )

export interface SyncRun {
  notes: NotesImport[]
  /** Who read the scans and pictures; absent when `read_scans` is off. */
  scans?: { readScans: ScanReaderChoice; engine: string | null; warning?: string }
  /** The notes' chunks embedded for search by meaning this run. */
  notesEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /** What enrichment sent to the owner's chosen provider this run; absent when it is off. */
  enrichment?: EnrichmentReport
  /** A source that failed; the others still ran. `reasonId` names the failure from a fixed list, `reason` says it. */
  failed: { source: string; code: ErrorCode | "internal_error"; reasonId: string; reason: string }[]
}

const NOT_READ_SHOWN = 10

const NOT_READ: Record<string, string> = {
  unsupported: "this file type cannot be read",
  "needs-agent": "no text in it, such as a scanned PDF",
  unreadable: "the file is damaged or locked",
}

const notReadReason = (status: string, engine?: string, reason?: string): string =>
  reason !== undefined
    ? reason
    : status === "engine-missing"
      ? engine === undefined
        ? "needs a reader that is not installed"
        : engineMissing(engine as Engine)
      : status === "too-large"
        ? `larger than ${sizeText(attachmentMaxBytes())}; configure MESSAGING_ATTACHMENT_MAX_MIB`
        : (NOT_READ[status] ?? status)

const enrichmentLine = (run: EnrichmentReport): string =>
  `enrichment: ${run.enriched} of ${run.sent} records sent${run.provider ? ` to ${run.provider} ${run.model}` : ""}` +
  (run.costUsd === null ? "" : `, $${run.costUsd}`) +
  (run.left > 0 ? `, ${run.left} left` : "") +
  (run.status === "done" ? "" : ` — ${run.status}: ${run.reason ?? "no reason given"}`)

const text = (run: SyncRun): string =>
  [
    ...run.notes.flatMap((n) => [
      `notes ${n.folder}: ${n.notes} notes, ${n.changed} changed, ${n.renamed} moved, ${n.deleted} gone` +
        (n.notRead ? `, ${n.notRead.length} not read` : "") +
        (n.deletionsSkipped === undefined ? "" : ` — deletions skipped: ${n.deletionsSkipped}`),
      ...(n.notRead ?? [])
        .slice(0, NOT_READ_SHOWN)
        .map(
          ({ path, status, engine, reason }) =>
            `  not read: ${path} — ${reason !== undefined && reason === n.ocr?.unavailable ? "waits for OCR, below" : notReadReason(status, engine, reason)}`,
        ),
      ...((n.notRead?.length ?? 0) > NOT_READ_SHOWN
        ? [`  and ${(n.notRead?.length ?? 0) - NOT_READ_SHOWN} more not read — --json lists them all`]
        : []),
      ...(n.tagsHeld ?? [])
        .slice(0, NOT_READ_SHOWN)
        .map(
          ({ path, tag, similar }) =>
            `  tag not added: ${tag} in ${path} — too close to the tag ${similar.join(", ")}; ` +
            "write that tag in the file, or a clearly different one",
        ),
      ...((n.tagsHeld?.length ?? 0) > NOT_READ_SHOWN
        ? [`  and ${(n.tagsHeld?.length ?? 0) - NOT_READ_SHOWN} more tags not added — --json lists them all`]
        : []),
      ...(n.ocr === undefined
        ? []
        : [
            `  OCR${run.scans?.engine ? ` (${run.scans.engine})` : ""}: ${n.ocr.read} read, ${n.ocr.notRead} not read` +
              (n.ocr.picturesWaiting ? `, ${n.ocr.picturesWaiting} pictures waiting` : "") +
              (n.ocr.unavailable ? ` — ${n.ocr.unavailable}` : ""),
          ]),
    ]),
    ...(run.scans?.warning ? [`warning: ${run.scans.warning}`] : []),
    ...(run.notesEmbedded === undefined
      ? []
      : [
          `notes by meaning: ${run.notesEmbedded.chunks} chunks embedded` +
            (run.notesEmbedded.notEmbedded !== undefined
              ? ` — ${run.notesEmbedded.notEmbedded}`
              : run.notesEmbedded.left
                ? " — more next run"
                : ""),
        ]),
    ...(run.enrichment === undefined ? [] : [enrichmentLine(run.enrichment)]),
    ...run.failed.map(({ source, reason }) => `failed ${source}: ${reason}`),
  ].join("\n") || "Nothing to sync: add a notes folder with files folders add."

/**
 * What a failed part of a sync reports. An unexpected error says only "this is a bug", so its first line is kept too:
 * a timer's log has to tell a dropped network from a real fault.
 */
export const failureReason = (error: unknown, failure: { reason: string; message: string }, debug: boolean): string => {
  if (debug) return String(error instanceof Error ? error.message : error)
  if (failure.reason !== "command.crashed" || !(error instanceof Error)) return failure.message
  return `${failure.message} (${error.name}: ${error.message.split("\n")[0]?.slice(0, 160)})`
}

interface SyncOptions {
  folder?: string[]
  ignore?: string[]
  embed: boolean
}

/** `files sync`: the configured notes folders into the store, only what changed, then their chunks embedded. */
export const syncCommand = (program: Command, streams: Streams, env: NodeJS.ProcessEnv, keyring?: KeyringStore) => {
  const { print } = answers(program, streams, env)
  notLocalPaths(annotate(program.command("sync"), { effects: FETCH, cooperative: true }), "folder", "ignore")
    .summary("bring the notes folders up to date in the store and searchable by meaning")
    .description(
      "bring every configured notes folder up to date in the store, only what changed, and embed the new chunks " +
        "for search by meaning. Every configured folder unless narrowed; --timeout keeps the progress made so far",
    )
    .addOption(
      new Option("--folder <folder>", "only this configured folder, by its id or path; repeat for more").argParser(
        collect,
      ),
    )
    .addOption(
      new Option(
        "--ignore <path>",
        "leave this file or folder alone this run, a path or a glob; repeat for more",
      ).argParser(collect),
    )
    .option("--no-embed", "skip embedding notes for search by meaning this run")
    .action(async (options: SyncOptions, command: Command) => {
      const stop = environmentOf(command).signal
      const halt = () => {
        if (stop?.aborted) throw stop.reason
      }
      const debug = command.optsWithGlobals().debug === true
      const config = loadConfig(env)
      const run: SyncRun = { notes: [], failed: [] }
      await withImportLock(env, async () => {
        const store = await openStore({ env, ...STORE_CLIENT, decisions: decisionPolicy(env) })
        const attempt = async (source: string, work: () => Promise<void>) => {
          halt()
          try {
            await work()
          } catch (error) {
            halt()
            markStoreDamaged(error, { store: storePath(env), command: "files sync", version: APP.version })
            const { error: failure } = await errorObject(error)
            run.failed.push({
              source,
              code: failure.code,
              reasonId: failure.reason,
              reason: failureReason(error, failure, debug),
            })
          }
        }
        try {
          const folders =
            options.folder === undefined
              ? await boundFolders(store, env, { strict: false })
              : await boundFolders(store, env, { only: options.folder })
          if (options.folder === undefined)
            for (const folder of noteFolders(config.notes))
              if (!folders.some(({ path }) => path === folder.path))
                run.failed.push({
                  source: `notes ${folder.path}`,
                  code: "configuration_error",
                  reasonId: UNBOUND,
                  reason: unboundReason(folder.path),
                })
          const ignore = config.notes?.ignore ?? []
          const skip = options.ignore ?? []
          const json = command.optsWithGlobals().json !== undefined
          const choice = readScans(command)
          const scans =
            folders.length > 0
              ? await scanReader(choice, {
                  app: APP,
                  env,
                  command: APP.command,
                  ...(keyring ? { keyring } : {}),
                  ...(stop ? { signal: stop } : {}),
                })
              : undefined
          if (scans)
            run.scans = {
              readScans: choice,
              engine: scans.extractor ?? null,
              ...(scans.warning ? { warning: scans.warning } : {}),
            }
          for (const folder of folders)
            await attempt(`notes ${folder.path}`, async () => {
              const onFile = progressLine(streams.diagnostic, json, { step: "notes", unit: "files", label: folder.id })
              run.notes.push(
                await importNotes(store, folder, { ignore, skip, env, onFile, ...(scans ? { scans } : {}) }),
              )
            })
          if (folders.length > 0)
            await attempt("notes by meaning", async () => {
              const deadline = environmentOf(command).deadline?.()
              const { enrichment, ...embedded } = await embedNoteChunks(store, {
                embed: options.embed && config.notes?.embed !== false,
                env,
                ...(keyring ? { keyring } : {}),
                ...(deadline ? { deadline } : {}),
                ...(stop ? { signal: stop } : {}),
              })
              run.notesEmbedded = embedded
              if (enrichment) run.enrichment = enrichment
            })
          await attempt("people-notes.json", async () => {
            await importNotesMap(store, env, folders)
          })
        } finally {
          await store.close()
        }
      })
      print(
        true,
        itemAnswer(run, {
          meta: { complete: run.failed.length === 0, ...(run.failed.length ? { issues: issuesOf(run.failed) } : {}) },
        }),
        text(run),
      )
      if (run.failed.length > 0) setExitCode(command, 1)
    })
}
