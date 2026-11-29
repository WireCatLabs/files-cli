# Changelog

Notable changes to `@wirecat/files-cli`. One section per version, newest first.

## 0.3.0 — 29.11.2026

### Added

- **`notes show --max-chars <n>` reads only the start of a long note.** Without it the whole text comes, as before.
  A cut answer says so in `missing` and `meta.complete: false`, and gets a `show.whole` next step that reads the whole
  note. Over MCP it is `max_chars`.

### Changed — may break callers

- **cli-core 3.2.0.** `files_tools_search` gives at most 5 matches, with full arguments for the first 2 and no
  `output` schema (`schema: true` with an exact name gives it). A match shows `availability` only when the command is
  refused or asks first. An agent's read of notes over MCP leaves out empty fields.

## 0.2.0 — 29.11.2026

### Added

- `files sync` reads scans and pictures by OCR: JPEG, PNG and WebP pictures in a notes folder, and a PDF with no text
  in it once the optional package `@napi-rs/canvas` is installed next to files. The new setting `read_scans` chooses who reads them: `local` (the default, the `tesseract` program on this
  computer), `anthropic`, `openai` or `off`. A picture becomes a note only when OCR finds text in it. A scan kept as
  not read is read once tesseract is installed or another engine is chosen. The sync's report counts what OCR read,
  and `--json` adds `ocr` to each folder and `scans` to the sync
  ([Scans and pictures](docs/notes.md#scans-and-pictures)).
- Notes folders read `.rtf` and `.odp` files.
- `files import <folder>` reads the same documents as a notes folder: `.doc`, `.rtf`, `.odt`, `.odp`, `.pptx`,
  `.epub`, `.csv`, `.tsv`, `.xlsx`, `.ods`, `.html` and `.htm` besides `.pdf` and `.docx`.
- `notes links show|add|clear`: which imported note file is about a person, as memo had it. `wcat`'s person context
  shows that note.
- `doctor` checks the notes folders again, as memo's did: folders that overlap, a folder that is missing, and a folder
  with no ID. Each is listed under `problems` with the command that fixes it, and `doctor` exits 1.

### Fixed

- A link to a notes folder's sheet, slide deck, web page or picture by its name (`[[budget]]`) finds it, as a link to
  a Markdown note does.
- [Files it can read](docs/notes.md#files-it-can-read) no longer says search shows PDF page numbers: a hit shows its
  path and the line that holds the words.
- On Windows, `notes show`, `notes links` and the move of the old people-notes map found no note file: a path was
  compared with `/`, so every file was "in no configured folder of notes".
- `doctor` sees that two notes folders overlap also when one of them is missing from the disk and its path runs
  through a link, as `/var` does on macOS.

## 0.1.0 — 28.11.2026

### Added

- Started from `@wirecat/cli-template` 0.38.0.
- `notes`, `folders`, `sources`, `import`, `sync` and `search notes`, moved from memo (`@wirecat/cli-memo` 0.156.0).
- First start copies memo's notes and sources settings, its notes folder state, `people-notes.json` and the OpenAI or
  Anthropic key its sync enriched notes with, from `wcat` or else `cli-memo`, once.

### Changed — may break callers

- The readers `openai` and `anthropic` of `sources suggest` read the shared `models ai` key (service `WireCat`), not
  memo's own `embeddings:<provider>` entry.
- The reader's bot is `files-reader`, and a records import's batch id starts with `files-import-`.

### Fixed

- files no longer carries its own copy of cli-core: built on @wirecat/cli-core 3.0.0 and @wirecat/cli-base 2.1.0,
  needed for WireCat store version 79.
