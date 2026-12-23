import { closeSync, openSync, readdirSync, readSync } from "node:fs"
import { join, relative, sep } from "node:path"

export const NOTE_EXTENSIONS = [
  ".md",
  ".markdown",
  ".txt",
  ".csv",
  ".tsv",
  ".pdf",
  ".docx",
  ".xlsx",
  ".odt",
  ".ods",
  ".pptx",
  ".epub",
  ".odp",
  ".doc",
  ".rtf",
  // cli-core has no reader for it: listed so the sync names it as not read instead of passing it over.
  ".xls",
  ".html",
  ".htm",
]

/** Pictures OCR reads, as cli-core's scan reader takes them; a picture is a note only when OCR finds text in it. */
export const PICTURE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"]

export const isPicturePath = (path: string): boolean =>
  PICTURE_EXTENSIONS.some((extension) => path.toLowerCase().endsWith(extension))

const MEMO_ID = /^---\r?\n(?:[^\n]*\n)*?memo-id:[ \t]*["']?([^"'\s]+)/
const HEAD = 1024

/** The `memo-id` of a file files exported, read from the front matter at its start; `null` for any other file. */
export const readMemoId = (path: string): string | null => {
  const buffer = Buffer.alloc(HEAD)
  const descriptor = openSync(path, "r")
  try {
    const head = buffer.subarray(0, readSync(descriptor, buffer, 0, HEAD, 0)).toString("utf8")
    const end = head.indexOf("\n---", 3)
    return MEMO_ID.exec(end < 0 ? head : head.slice(0, end + 1))?.[1] ?? null
  } finally {
    closeSync(descriptor)
  }
}

const TEXT_NOTE = /\.(md|markdown)$/i

export const isExported = (path: string): boolean => TEXT_NOTE.test(path) && readMemoId(path) !== null

const pattern = (rule: string): RegExp => {
  const glob = rule.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")
  const body = glob
    .split(/(\*\*\/?|\*|\?)/)
    .map((part) =>
      part === "**/" || part === "**"
        ? ".*"
        : part === "*"
          ? "[^/]*"
          : part === "?"
            ? "[^/]"
            : part.replace(/[.+^${}()|[\]\\]/g, "\\$&"),
    )
    .join("")
  // A rule names a path inside the folder, and everything under it when it is a folder.
  return new RegExp(`^${body}(/.*)?$`, "i")
}

/** Whether a path inside the folder, `/`-separated, matches one of the ignore rules. */
export const matcher = (rules: string[]): ((inside: string) => boolean) => {
  const patterns = rules.map(pattern)
  return (inside) => patterns.some((rule) => rule.test(inside))
}

/**
 * Note files under `folder`, as absolute paths. Hidden entries (`.obsidian`, `.trash`) are skipped, and
 * so is whatever an `ignore` rule names — a path inside the folder (`Psychology/Personal Notes.md`,
 * `Archive`) or a glob (`**\/Private*`, `*.txt`). A note files exported is skipped too: it is already in
 * the store, and importing it would make it a second note.
 */
export const noteFiles = (
  folder: string,
  ignore: string[] = [],
  extensions = NOTE_EXTENSIONS,
  {
    skipExported = true,
    onUnreadable,
  }: {
    skipExported?: boolean
    /** A folder inside this one that could not be listed: what it holds is not known. Without it, the error is thrown. */
    onUnreadable?: (folder: string, error: unknown) => void
  } = {},
): string[] => {
  const matches = matcher(ignore)
  const ignored = (path: string) => matches(relative(folder, path).split(sep).join("/"))
  const entriesOf = (dir: string) => {
    try {
      return readdirSync(dir, { withFileTypes: true })
    } catch (error) {
      if (dir === folder || !onUnreadable) throw error
      onUnreadable(dir, error)
      return []
    }
  }
  const walk = (dir: string): string[] =>
    entriesOf(dir).flatMap((entry) => {
      if (entry.name.startsWith(".")) return []
      const path = join(dir, entry.name)
      if (ignored(path)) return []
      if (entry.isDirectory()) return walk(path)
      if (!entry.isFile() || !extensions.some((ext) => entry.name.toLowerCase().endsWith(ext))) return []
      return skipExported && isExported(path) ? [] : [path]
    })
  return walk(folder)
}
