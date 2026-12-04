import { constants, existsSync } from "node:fs"
import { open } from "node:fs/promises"
import { dirname, join } from "node:path"
import { isCliError } from "@wirecat/cli-base"
import { NOTE_EXTENSIONS } from "../notes/files.js"
import { readFile } from "../sources/read.js"
import type { Hearing } from "./audio.js"
import {
  type FoundFile,
  type ReadDocument,
  readBytes,
  readTextFile,
  sha256Of,
  TEXT_CHARS,
  TEXT_EXTENSIONS,
  titleOfName,
} from "./files.js"

export const RECORDS_FILES = new Set([".json", ".jsonl"])

/**
 * Read on this computer by the readers of a notes folder, less what `TEXT_EXTENSIONS` reads and `.xls`, which no
 * reader takes; an image is never among them, so nothing is sent to a model.
 */
const DOCUMENT_EXTENSIONS: Readonly<Record<string, string>> = Object.fromEntries(
  NOTE_EXTENSIONS.filter((extension) => !TEXT_EXTENSIONS[extension] && extension !== ".xls").map((extension) => [
    extension,
    extension.slice(1),
  ]),
)

const TRANSCRIPT_EXTENSIONS: Readonly<Record<string, string>> = { ".vtt": "vtt", ".srt": "srt" }

export type Refused = { refused: string }

export type Reader = (file: FoundFile) => Promise<ReadDocument | Refused>

/** A document, sheet or web page through files' document readers, which run on this computer. */
const readDocument: Reader = async (file) => {
  try {
    const read = await readFile(file.path, { maxChars: TEXT_CHARS })
    if (read.read !== "extracted" || !read.text.trim())
      return { refused: "holds no text files can read, such as a scanned PDF" }
    return {
      title: read.title ?? titleOfName(file.relative),
      text: read.text.trim(),
      metadata: {
        format: DOCUMENT_EXTENSIONS[file.extension],
        sha256: sha256Of(read.bytes ?? new Uint8Array()),
        extractor: read.extractor,
      },
    }
  } catch (error) {
    return { refused: isCliError(error) ? error.message : "its reader could not read it" }
  }
}

const CUE = /((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/

const secondsOf = (stamp: string) =>
  stamp
    .replace(",", ".")
    .split(":")
    .reduce((total, part) => total * 60 + Number(part), 0)

/** Where the talk starts and ends, in seconds, and who speaks: what `transcriptText` leaves out of the text. */
export const transcriptTimings = (raw: string, text: string) => {
  let cues = 0
  let start: number | undefined
  let end = 0
  for (const line of raw.split(/\r?\n/)) {
    const cue = CUE.exec(line)
    if (!cue?.[1] || !cue[2]) continue
    cues++
    start ??= secondsOf(cue[1])
    end = Math.max(end, secondsOf(cue[2]))
  }
  const speakers = [...new Set(text.split("\n").flatMap((line) => /^([^:\n]{1,60}):\s/.exec(line)?.[1] ?? []))]
  return { cues, start_seconds: start ?? 0, end_seconds: end, speakers: speakers.slice(0, 50) }
}

/** A WebVTT or SubRip file as `sources add` keeps it, one `Name: text` line per turn, with its timings beside it. */
const readTranscript: Reader = async (file) => {
  const read = await readDocument(file)
  if ("refused" in read) return read
  const raw = new TextDecoder().decode(await readBytes(file.path))
  return {
    ...read,
    title: titleOfName(file.relative),
    metadata: {
      ...read.metadata,
      format: TRANSCRIPT_EXTENSIONS[file.extension],
      transcript: transcriptTimings(raw, read.text),
    },
  }
}

const SNIFFED = new Set([".json", ".ics", ".vcf", ".csv"])

/** A Telegram Desktop `result.json` can be gigabytes; its shape shows in the first lines. */
const headOf = async (file: FoundFile) => {
  const bytes = Math.min(64 * 1024, file.stat.size)
  const handle = await open(file.path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const buffer = new Uint8Array(bytes)
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0)
    return new TextDecoder()
      .decode(buffer.subarray(0, bytesRead))
      .replace(/^\uFEFF/, "")
      .replace(/\r\n?/g, "\n")
  } finally {
    await handle.close()
  }
}

const STRING = String.raw`"(?:[^"\\]|\\.)*"`
const TELEGRAM_CHAT = new RegExp(
  String.raw`^\{\s*(?:"name"\s*:\s*(?:${STRING}|null)\s*,\s*)?"type"\s*:\s*"[a-z_]+"\s*,\s*"id"\s*:\s*-?\d+\s*,\s*"messages"\s*:\s*\[`,
)
/** A whole account's export opens with `about`, then its first section, whichever the owner chose to export. */
const TELEGRAM_ACCOUNT = new RegExp(
  String.raw`^\{\s*"about"\s*:\s*${STRING}\s*,\s*"(?:personal_information|profile_pictures|stories|contacts|` +
    String.raw`frequent_contacts|sessions|web_sessions|other_data|chats|left_chats)"\s*:`,
)

const isTelegramExport = (head: string) => TELEGRAM_CHAT.test(head) || TELEGRAM_ACCOUNT.test(head)

/** Pasted into a shell as is: Telegram Desktop saves exports under `Telegram Desktop/`, with a space. */
export const shellWord = (path: string) =>
  /^[\w@%+=:,./][\w@%+=:,./-]*$/.test(path) ? path : `'${path.replaceAll("'", `'\\''`)}'`

/** The archive's folder when the connections sit in one, so its messages come along; else the file alone. */
const linkedInSource = (path: string) => {
  const folder = dirname(path)
  return ["messages.csv", "Profile.csv", "Invitations.csv"].some((name) => existsSync(join(folder, name)))
    ? folder
    : path
}

const isLinkedInConnections = (head: string) => {
  const lines = head.split("\n").slice(0, 10)
  return lines[0]?.startsWith("Notes:") === true && lines.some((line) => line.startsWith("First Name,Last Name,URL"))
}

/**
 * The command that reads an export files has no place for, judged by the start of the file on this computer. A miss
 * leaves the file to the rules below, as before.
 */
export const exportHintOf = async (file: FoundFile): Promise<string | undefined> => {
  if (!SNIFFED.has(file.extension)) return undefined
  const head = (await headOf(file)).trimStart()
  const wcat = (path: string, account: string) => `wcat records import ${shellWord(path)} --account import:${account}`
  if (file.extension === ".json" && isTelegramExport(head))
    return `a Telegram Desktop export: tg <profile> import ${shellWord(file.path)}`
  if (file.extension === ".ics" && /^BEGIN:VCALENDAR\b/i.test(head)) return `a calendar: ${wcat(file.path, "<name>")}`
  if (file.extension === ".vcf" && /^BEGIN:VCARD\b/i.test(head)) return `contacts: ${wcat(file.path, "<name>")}`
  if (file.extension === ".csv" && isLinkedInConnections(head))
    return `LinkedIn connections: ${wcat(linkedInSource(file.path), "linkedin")}`
  return undefined
}

/** The reader of a file found in a folder, or why it is skipped; recordings were heard before, in `heard`. */
export const readerOf = async (file: FoundFile, heard: ReadonlyMap<string, Hearing>): Promise<Reader | string> => {
  const recording = heard.get(file.path)
  if (recording) return async () => recording
  const hint = await exportHintOf(file)
  if (hint) return hint
  if (TEXT_EXTENSIONS[file.extension]) return readTextFile
  if (DOCUMENT_EXTENSIONS[file.extension]) return readDocument
  if (TRANSCRIPT_EXTENSIONS[file.extension]) return readTranscript
  if (RECORDS_FILES.has(file.extension)) return "a records file is imported on its own: files import <file> --account …"
  return `no reader for ${file.extension || "a file without an extension"}`
}
