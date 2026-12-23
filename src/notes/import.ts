import { createHash } from "node:crypto"
import { existsSync, statSync } from "node:fs"
import { basename, extname, relative, sep } from "node:path"
import { CliError, isCliError } from "@wirecat/cli-base"
import { type MessageStore, type Note, normalizeTag } from "@wirecat/cli-core"
import {
  attachmentMaxBytes,
  type Extraction,
  extractText,
  importEngine,
  type LoadEngine,
  readWhole,
  type ScanReader,
  scanRetry,
} from "@wirecat/cli-core/documents"
import { unreadable as whyUnreadable } from "../import/files.js"
import { MIMES } from "../sources/read.js"
import type { BoundFolder } from "./bound.js"
import { noteFileTime } from "./dates.js"
import { dialectOf, type ParsedNote } from "./dialects/index.js"
import { isPicturePath, matcher, NOTE_EXTENSIONS, noteFiles, PICTURE_EXTENSIONS, readMemoId } from "./files.js"
import { documentOf, fileLinks } from "./links.js"
import { detectRenames } from "./renames.js"
import { type FolderState, loadFolderState, saveFolderState } from "./state.js"

export interface NotesImport {
  folder: string
  folderId: string
  /** Notes stored from the folder: the files found, less those not read. */
  notes: number
  /** Saved because they are new or their text changed. */
  changed: number
  /** Moved inside the folder: same note, same links and tags. */
  renamed: number
  deleted: number
  deletionsSkipped?: string
  notRead?: NotRead[]
  truncated?: string[]
  /** A tag the store holds for the owner's review, being too close to one they have; the note is stored without it. */
  tagsHeld?: { path: string; tag: string; similar: string[] }[]
  /** Scans and pictures this run gave to OCR; absent when none needed it. */
  ocr?: {
    /** Read by OCR this run. */
    read: number
    /** Scans and pictures in `notRead` that OCR did not read, this run or before. */
    notRead: number
    /** Pictures left out because no OCR engine can read them now; they are read once one can. */
    picturesWaiting?: number
    /** Why nothing could be read by OCR this run, once for the folder, not once per file. */
    unavailable?: string
  }
}

export interface NotRead {
  path: string
  status: string
  engine?: string
  /** In words, for a scan or a picture OCR did not read. */
  reason?: string
}

const MAX_TEXT = 200_000
const MAX_DELETED_SHARE = 0.2
const MIN_DELETIONS_CAPPED = 5
const PAGE = 500
const TEXT_NOTE = /\.(md|markdown|txt)$/i
const MEMO = "files:"

export const missingFolder = (path: string): string =>
  `the notes folder ${path} is missing — connect its disk; if it moved, files folders update <id> <new path>`

const inside = (folder: string, path: string): string => relative(folder, path).split(sep).join("/")

/** The system's own error for one file, such as EACCES; anything else is a fault of the run and is thrown on. */
const fileError = (error: unknown): Error => {
  if (error instanceof Error && !isCliError(error) && "syscall" in error) return error
  throw error
}

const orError = <T>(work: () => T): T | Error => {
  try {
    return work()
  } catch (error) {
    return fileError(error)
  }
}

export const folderNotes = async (store: MessageStore, folderId: string): Promise<Note[]> => {
  const notes: Note[] = []
  for (let offset = 0; ; offset += PAGE) {
    const page = await store.notes.notes({ folderId, source: "file", limit: PAGE, offset })
    notes.push(...page.items)
    if (!page.hasMore) return notes
  }
}

/** Tags as the store takes them; a nested Obsidian tag (`area/work`) or any other spelling it refuses is left out. */
const storable = (tags: string[]): string[] =>
  [
    ...new Set(
      tags.flatMap((tag) => {
        try {
          return [normalizeTag(tag)]
        } catch {
          return []
        }
      }),
    ),
  ].sort()

/**
 * Each file is one note of its folder, named by its path inside the folder. What this computer last saw of
 * each file is kept beside the config (`state.ts`), so an untouched file is not even opened; the store's own
 * content hash keeps an unchanged file from being saved again on a computer importing it for the first time.
 * A file gone from one path whose content appears at a new one is a move. A file files exported is not a note.
 * `ignore` keeps files out of the store, so a note stored before is dropped; `skip` only leaves them alone this run.
 */
export const importNotes = async (
  store: MessageStore,
  folder: BoundFolder,
  {
    ignore = [],
    skip = [],
    env = process.env,
    loadEngine = importEngine,
    scans,
    onFile = () => {},
  }: {
    ignore?: string[]
    skip?: string[]
    env?: NodeJS.ProcessEnv
    loadEngine?: LoadEngine
    /** Reads scans and pictures; absent when `read_scans` is off. */
    scans?: ScanReader
    /** Files done so far, of how many the folder has; a changed file counts once its text is stored. */
    onFile?: (done: number, total: number) => void
  } = {},
): Promise<NotesImport> => {
  if (!existsSync(folder.path))
    throw new CliError("not_found", missingFolder(folder.path), {
      reason: "notes.folder-missing",
      path: folder.path,
    })
  const before = loadFolderState(env, folder.id)
  const after: FolderState = { files: {}, documents: { ...before?.documents }, notRead: {} }
  // A folder whose format changed parses its text notes again even when their bytes did not change.
  const reparse = (id: string) => before?.format !== undefined && before.format !== folder.format && TEXT_NOTE.test(id)
  const heldBefore = new Set(before?.tagsHeld)
  const parseAgain = (id: string) => reparse(id) || heldBefore.has(id)
  const notReadNow = after.notRead as NonNullable<FolderState["notRead"]>
  const skipped = matcher(skip)
  const held = new Set<string>()
  const dialect = dialectOf(folder.format)
  const stored = new Map((await folderNotes(store, folder.id)).map((note) => [note.path as string, note]))
  const notRead: NonNullable<NotesImport["notRead"]> = []
  const truncated: string[] = []
  const unreadable: string[] = []
  /** `bytes` is null for a picture: read again when OCR needs it, so a vault of pictures is not held in memory. */
  const read: { id: string; path: string; bytes: Buffer | null; hash: string }[] = []
  const mtimes = new Map<string, number>()
  const notReadAs = (path: string, status: string, engine?: string, reason?: string) => {
    const entry = { status, ...(engine === undefined ? {} : { engine }), ...(reason === undefined ? {} : { reason }) }
    notRead.push({ path, ...entry })
    notReadNow[path] = entry
    unreadable.push(path)
  }

  const reads = scans?.extractor !== undefined
  // What this reader answers every scan PDF when it cannot read any, such as with @napi-rs/canvas missing: such a scan
  // is not read again on each sync only to be told the same.
  const refused = reads ? await refusal(scans, { name: "probe.pdf", mime: "application/pdf" }) : undefined
  const ocr = { read: 0, picturesWaiting: 0 }
  const scanned = (id: string) => isPicturePath(id) || extname(id).toLowerCase() === ".pdf"
  // A scan kept as not read is read again once an engine can: tesseract installed, or another engine chosen.
  const retried = (id: string, entry: { status: string; reason?: string } | undefined) =>
    reads &&
    entry?.status === "needs-agent" &&
    scanned(id) &&
    (entry.reason === undefined || (entry.reason !== refused && scanRetry(scans, entry.reason)))
  const keepAsBefore = (id: string) => {
    held.add(id)
    const [previous, wasNotRead] = [before?.files[id], before?.notRead?.[id]]
    if (previous === undefined) delete after.files[id]
    else after.files[id] = previous
    if (wasNotRead) notReadNow[id] = wasNotRead
  }
  // Not kept in the state file: the next run tries it again, whatever its change time says.
  const notOpened = (id: string, error: unknown) => {
    keepAsBefore(id)
    notRead.push({ path: id, status: "unreadable", reason: whyUnreadable(error) })
  }
  const files = noteFiles(folder.path, ignore, [...NOTE_EXTENSIONS, ...PICTURE_EXTENSIONS], {
    skipExported: false,
    onUnreadable: (dir, error) => {
      const id = inside(folder.path, dir)
      for (const known of new Set([...stored.keys(), ...Object.keys(before?.files ?? {})]))
        if (known.startsWith(`${id}/`)) keepAsBefore(known)
      notRead.push({ path: id, status: "unreadable", reason: whyUnreadable(error) })
    },
  })
  onFile(0, files.length)
  for (const [index, path] of files.entries()) {
    if (index > 0) onFile(index - read.length, files.length)
    const id = inside(folder.path, path)
    const previous = before?.files[id]
    const wasNotRead = before?.notRead?.[id]
    // Without an engine a picture is only counted: thousands pasted into a vault would each be listed as not read. One
    // read before is kept, so turning OCR off does not trip the guard against mass deletion.
    const waiting = !reads && isPicturePath(id)
    if (waiting && !stored.has(id)) {
      if (scans) ocr.picturesWaiting++
      continue
    }
    if (skipped(id) || waiting) {
      keepAsBefore(id)
      continue
    }
    const stat = orError(() => statSync(path))
    if (stat instanceof Error) {
      notOpened(id, stat)
      continue
    }
    mtimes.set(id, stat.mtimeMs)
    const stamp = `${stat.mtimeMs}:${stat.size}:`
    const exported = previous?.startsWith(`${MEMO}${stamp}`)
    // A missing reader may have been installed since, or the file budget raised, so that file is read again; so is an
    // unstored file an older state file did not mark as not read.
    const settled =
      stored.has(id) ||
      (wasNotRead !== undefined &&
        wasNotRead.status !== "engine-missing" &&
        wasNotRead.status !== "too-large" &&
        !retried(id, wasNotRead))
    if (exported || (previous?.startsWith(stamp) && settled && !parseAgain(id))) {
      after.files[id] = previous as string
      if (wasNotRead) notReadAs(id, wasNotRead.status, wasNotRead.engine, wasNotRead.reason)
      continue
    }
    if (stat.size > attachmentMaxBytes()) {
      after.files[id] = stamp
      notReadAs(id, "too-large")
      continue
    }
    // Only a file that changed is opened, so this check costs nothing on an untouched folder.
    const memo = TEXT_NOTE.test(id) ? orError(() => readMemoId(path)) : null
    if (memo instanceof Error) {
      notOpened(id, memo)
      continue
    }
    if (memo !== null) {
      after.files[id] = `${MEMO}${stamp}`
      continue
    }
    const bytes = await readWhole(path).catch(fileError)
    if (bytes instanceof Error) {
      notOpened(id, bytes)
      continue
    }
    const hash = createHash("sha256").update(bytes).digest("hex")
    after.files[id] = `${stamp}${hash}`
    read.push({ id, path, bytes: isPicturePath(id) ? null : bytes, hash })
  }

  const listed = new Set([
    ...Object.keys(after.files).filter((id) => !after.files[id]?.startsWith(MEMO)),
    ...[...held].filter((id) => stored.has(id)),
  ])
  const goneHashes = Object.fromEntries(
    [...stored.values()]
      .filter((note) => !listed.has(note.path as string) && note.contentHash !== null)
      .map((note) => [note.path as string, note.contentHash as string]),
  )
  const newHashes = Object.fromEntries(
    read.filter(({ id }) => !stored.has(id)).map(({ id, hash }) => [id, hash] as const),
  )
  let renamed = 0
  for (const move of detectRenames(goneHashes, newHashes)) {
    const note = await store.notes.renameFileNote(folder.id, move.from, move.to)
    stored.delete(move.from)
    stored.set(move.to, note)
    renamed++
  }

  const parsed = new Map<string, ParsedNote>()
  let changed = 0
  let added = 0
  for (const [index, { id, path, bytes, hash }] of read.entries()) {
    onFile(files.length - read.length + index, files.length)
    if (stored.get(id)?.contentHash === hash && !parseAgain(id)) continue
    let extraction: Extraction =
      bytes === null
        ? { status: "needs-agent" }
        : await extractText(bytes, { kind: "file", name: basename(path), mime: null, path }, loadEngine)
    if (extraction.status === "needs-agent" && scans && scanned(id)) {
      const mime = MIMES[extname(id).toLowerCase()] ?? "application/octet-stream"
      try {
        const text = await scans.read(async () => bytes ?? (await readWhole(path)), { name: basename(path), mime })
        extraction = { status: "extracted", text, extractor: scans.extractor ?? "ocr" }
        ocr.read++
      } catch (error) {
        if (!isCliError(error)) {
          notOpened(id, fileError(error))
          if (!stored.has(id)) listed.delete(id)
          continue
        }
        if (error.code !== "validation_error") throw error
        notReadAs(id, "needs-agent", undefined, error.message)
        continue
      }
    }
    if (extraction.status !== "extracted") {
      notReadAs(id, extraction.status, "engine" in extraction ? extraction.engine : undefined)
      continue
    }
    const text = extraction.text.replace(/\r\n?/g, "\n")
    if (extraction.truncated || text.length > MAX_TEXT) truncated.push(id)
    const note = TEXT_NOTE.test(id) ? dialect.parse(text, id) : undefined
    const saved = await store.notes.saveFileNote({
      folderId: folder.id,
      path: id,
      title: note?.title ?? basename(id).replace(/\.[^.]+$/, ""),
      text: text.slice(0, MAX_TEXT),
      ...(note && Object.keys(note.frontMatter).length ? { frontMatter: note.frontMatter } : {}),
      contentHash: hash,
    })
    if (!stored.has(id)) added++
    stored.set(id, saved.note)
    if (note) parsed.set(id, note)
    after.documents[id] = {
      extractor: extraction.extractor,
      format: extname(id),
      provenance: extname(id).toLowerCase() === ".xlsx" ? "sheet-cell" : "source-text",
      truncated: truncated.includes(id),
      ...("spans" in extraction && extraction.spans ? { spans: extraction.spans } : {}),
      ...("cells" in extraction && extraction.cells ? { cells: extraction.cells } : {}),
    }
    if (saved.changed) changed++
  }

  onFile(files.length, files.length)

  const gone = [...stored.keys()].filter((id) => !listed.has(id))
  let deleted = 0
  let deletionsSkipped: string | undefined
  if (gone.length >= MIN_DELETIONS_CAPPED && gone.length > stored.size * MAX_DELETED_SHARE) {
    deletionsSkipped = `${gone.length} of ${stored.size} stored notes are missing from the folder — too many to trust; nothing deleted`
  } else if (gone.length > 0) {
    deleted = await store.notes.deleteFileNotes(folder.id, gone)
    for (const id of gone) {
      stored.delete(id)
      delete after.documents[id]
    }
  }
  const dropped = unreadable.filter((id) => stored.has(id))
  if (dropped.length) {
    deleted += await store.notes.deleteFileNotes(folder.id, dropped)
    for (const id of dropped) stored.delete(id)
  }

  // Every run, not only for changed files: a note imported before notes were dated, or a file only touched, is fixed
  // without being read or embedded again.
  const dates = [...stored].flatMap(([id, note]) => {
    const mtime = mtimes.get(id)
    const modifiedAt = mtime === undefined ? undefined : noteFileTime(note.frontMatter, mtime)
    return modifiedAt === undefined || modifiedAt === note.modifiedAt ? [] : [{ path: id, modifiedAt }]
  })
  if (dates.length) await store.notes.dateFileNotes(folder.id, dates)

  const documents = [...stored.values()].map(documentOf)
  const relink = new Map(parsed)
  if (renamed + deleted + added > 0) {
    // A note added or moved can be what an older note's unresolved link was waiting for.
    const waiting = new Set(
      (await store.notes.links({ unresolved: true })).map(({ from }) => from.replace(/^note:/, "")),
    )
    for (const note of stored.values())
      if (waiting.has(note.id) && !relink.has(note.path as string) && TEXT_NOTE.test(note.path as string))
        relink.set(note.path as string, dialect.parse(note.text, note.path as string))
  }
  for (const [id, note] of relink) {
    const record = stored.get(id)
    if (record) await store.notes.replaceFileLinks(record.id, fileLinks(id, note.links, documents))
  }

  const tagsHeld: NonNullable<NotesImport["tagsHeld"]> = []
  for (const [id, note] of parsed) {
    const { held: refused } = await store.notes.replaceFileTags((stored.get(id) as Note).id, storable(note.tags))
    for (const { tag, similar } of refused) tagsHeld.push({ path: id, tag, similar })
  }

  // A note this run held back is still in the old format, so the next run parses it again.
  const heldBack = [...held].some((id) => reparse(id) && stored.has(id))
  const heldNow = [
    ...new Set([...tagsHeld.map(({ path }) => path), ...[...held].filter((id) => heldBefore.has(id))]),
  ].filter((id) => stored.has(id))
  saveFolderState(env, folder.id, {
    ...after,
    ...(heldNow.length ? { tagsHeld: heldNow } : {}),
    format: heldBack ? before?.format : folder.format,
  })

  const scansNotRead = notRead.filter(({ status, reason }) => status === "needs-agent" && reason !== undefined).length
  return {
    folder: folder.path,
    folderId: folder.id,
    notes: listed.size - Object.keys(notReadNow).filter((id) => listed.has(id)).length,
    changed,
    renamed,
    deleted,
    ...(notRead.length ? { notRead } : {}),
    ...(truncated.length ? { truncated } : {}),
    ...(tagsHeld.length ? { tagsHeld } : {}),
    ...(deletionsSkipped === undefined ? {} : { deletionsSkipped }),
    ...(ocr.read + scansNotRead + ocr.picturesWaiting > 0
      ? {
          ocr: {
            read: ocr.read,
            notRead: scansNotRead,
            ...(ocr.picturesWaiting ? { picturesWaiting: ocr.picturesWaiting } : {}),
            ...(!reads && scans ? { unavailable: await refusal(scans, { name: "probe.png", mime: "image/png" }) } : {}),
          },
        }
      : {}),
  }
}

/** The reason a reader that cannot read this kind of file gives each one; it refuses before it reads a byte. */
const refusal = (scans: ScanReader, file: { name: string; mime: string }): Promise<string> =>
  scans
    .read(async () => new Uint8Array(), file)
    .then(
      () => "",
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    )
