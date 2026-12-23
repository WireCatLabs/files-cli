# Changelog

Notable changes to `@wirecat/files-cli`. One section per version, newest first.

## 0.11.0 — 23.12.2026

### Added

- `sources suggest` answers `read_chars` and `text_chars`, and says in words when the reader was given only the first
  120,000 characters of a longer source. Before, facts after that point were missing and nothing said why.

### Changed — may break callers

- **A locked or unreachable keyring is its own error, never "not signed in"** (cli-core 3.22.0, cli-base 3.8.0). The
  command fails with `provider_unavailable` and reason `credentials.unreachable` (exit 12) and asks to unlock the
  keyring. It was `configuration_error` with `keyring.unreachable` (exit 3). Watch for: a script that matched the old
  reason or exit 3 must match the new ones.

### Fixed

- **A question about a period finds what was edited after it** (cli-core 3.22.13 and 3.22.14). A `date:` window of up to
  400 days in `search notes` also keeps a note edited later when one of its lines is dated inside the window, and the hit
  shows those lines, with their number in `dated_inside`. A hit whose excerpt is only a part of the note says how long
  the text is, in `text_length`.
- Built on @wirecat/cli-core 3.23.0 and @wirecat/cli-base 3.9.0 (were 3.22.0 and 3.8.0).
- **One file or folder that cannot be opened no longer stops the sync of a notes folder.** It is listed under
  `not_read` with the reason, the rest is synced, and its notes, tags and links stay as they were.
- **`import --transcribe` saves each transcript as soon as it is heard.** It saved them only after the last recording,
  so an import stopped after an hour kept nothing, and a paid service was paid again.

## 0.10.0 — 13.12.2026

### Added

- **`--credential-storage` works on every command** (cli-core 3.21.6, cli-base 3.7.1), before or after the
  profile. `file` keeps sign-ins in the private file only, for a computer with no keyring such as a headless board
  reached over SSH. `keyring` keeps them in the keyring only: a locked keyring stops the command with an error that
  asks to unlock it, and nothing is written to the file. Left out, the keyring is tried first with the file behind
  it, as before. `WIRECAT_CREDENTIAL_STORAGE=file` or `=keyring` says the same for every WireCat CLI on the
  computer, and the option wins over the variable.

### Changed — may break callers

- **`mcp add` installs a profile that may write without `--allow-writes`** (cli-core 3.20.0). It no longer refuses
  such a profile: it installs the server and says on stderr how many tools may write and how to turn writes off.
  `--allow-writes` is still accepted and does nothing. A script that relied on the refusal reads
  `potential_writes` in the answer.

### Fixed

- **Search by meaning reads about a quarter of the bytes** (cli-core 3.21.1, store version 95). The store's
  migration is one way: on the first writable open the new index fills a few seconds per run while search keeps
  working. Other WireCat CLIs that open the same store need a version that knows store version 95 (`<cli> upgrade`).

## 0.9.0 — 08.12.2026

### Changed — may break callers

- **`import` is no longer offered over MCP.** It reads a whole export folder the owner chose, so an agent cannot run
  it: a call answers that the owner runs `files <profile> import …` or `wcat records import` in a terminal.
- **Options that read or write a path, or speak for the owner, are terminal-only.** `notes add|edit --text-file` and
  `--export`, and `--from-app` and `--as-owner`, are not in the MCP tools' schemas; an agent passes the text itself.
- **Rename `FILES_*` to `WCFILES_*`.** From this release files reads only the `WCFILES_` names (`WCFILES_PROFILE`,
  `WCFILES_CONFIG_DIR`, `WCFILES_STATE_DIR`, `WCFILES_CACHE_DIR`, `WCFILES_READ_ONLY`, `WCFILES_NO_UPDATE_CHECK`,
  `WCFILES_EMBEDDING_DIMS`); the old `FILES_*` names do nothing. Rename them in your shell profile, scripts, cron jobs
  and systemd units, and restart a running `mcp serve`.

### Fixed

- **An MCP call answers as the same command in a terminal** (cli-core 3.19.0): the same refusals with the owner's fix
  line, MCP field names in errors, and option defaults in the tool schemas.

## 0.8.0 — 08.12.2026

### Changed — may break callers

- **`readonly` stops only a change of your files, which `files` only reads.** Notes you write here, `notes export`,
  `import`, `sources remove` and `sources readers set` run under `readonly` and through `files_read` over MCP;
  `files_write` refuses them and names `files_read`. `folders add|update|remove` and `store migrate` stay writes.

## 0.7.1 — 08.12.2026

### Fixed

- **embeddinggemma-gpu is the default search model.** After `models download embeddinggemma-gpu`, a store moves to it
  one part per sync, and files no longer adds vectors of the old model to a store that wcat already moved. From
  cli-core 3.17.4.

## 0.7.0 — 08.12.2026

### Added

- **Write switches.** `files config set writes off` stops files' writes, `files config set writes.all off` stops
  every WireCat tool's. Both cap every profile, for the owner, scripts and agents alike, and need no profile.
  Turning one on works only at a terminal or from WireCat Desktop. `config show` lists both under `store_settings`.

### Changed — may break callers

- **A refused write names its fix.** A write that a permission level or a write switch refuses now carries the
  reason `permission.level` or `permission.ceiling` (before: no reason), and its message holds the line the owner
  runs, such as `files config set writes on`, instead of sending the owner to `files setup`. An agent shows that line
  and does not run it. A caller that matched the old message text sees new words (cli-core 3.17.3).

### Fixed

- **No console windows flash on Windows.** The Claude Code and Codex readers files starts for a source, and every program cli-core starts
  (PowerShell for schedules and notifications, the embedding processes, a background server), now start hidden. A
  schedule's Task Scheduler task starts node through a hidden launcher, so a sync every few minutes no longer opens a
  console window (cli-core 3.16.5). A test fails when a new start leaves `windowsHide` out.

## 0.6.11 — 07.12.2026

### Fixed

- **The package's manifest names files' MCP port, 8751.** Until now only WireCat Desktop's own list of tools had it,
  so a tool list read from the manifest gave files no fixed port.
- **The README installs from npm.** Its Quick start built from source and said "Once it is on npm". Its links point at
  GitHub, so they work on npmjs.com too.

## 0.6.10 — 05.12.2026

### Fixed

- **A busy store is reported as `store.busy`, not as a bug.** When another tool held the store past the 5 s wait, a
  step of `files sync` (such as "notes by meaning") failed as `command.crashed`, "this is a bug". It now fails as
  `store.busy`, so `wcat sync` can leave the step for its next timer run.

## 0.6.9 — 05.12.2026

### Fixed

- **`files sync` no longer fails on a tag too close to one you have.** A note tagged `#budgets` beside notes tagged
  `#budget` made the whole sync fail with `tag-review.required` and exit 1, on every later sync too, though the notes
  were stored; the tags of the notes after it were not stored at all. Now the note is stored with its other tags,
  the close tag is not created, and the sync succeeds. The report names it (`tag not added: budgets in … — too close to
  the tag budget`; `tags_held` with `--json`) on each sync until the file changes it. Tags that differ only by case,
  `#Budget` and `#budget`, were already one tag (cli-core 3.13.0, cli-base 3.2.8).

## 0.6.8 — 04.12.2026

### Fixed

- **`files sync` says how to read a PDF it skipped offline.** The PDF reader installs on first use; on a computer
  that could not reach npm, `files sync` listed each PDF as "needs the `unpdf` reader" and named no fix. It now says
  the reader could not be installed now and to run the same command once the computer can reach
  registry.npmjs.org, as the other WireCat tools do.
- **An `.xlsx` written by openpyxl is read** (cli-core 3.12.10): its worksheets, named from the package root, were
  refused as outside parts, so `files sync` and `files sources add` skipped the workbook.

## 0.6.7 — 04.12.2026

### Added

- **`files import --transcribe` follows WireCat's shared transcription setting.** With nothing set, recordings are
  still heard on this computer. If you already chose a service for every WireCat tool with
  `wcat models speech set openai`, files now sends recordings' audio there too, and the run says where on stderr
  before the first piece leaves. A refused key, no credit left or a service out of reach stops the import and names
  the fix, keeping the recordings already heard. `--dry-run` never calls the service; `--offline` is refused with the
  way back, `wcat models speech set local`. See
  [A transcription service you chose](docs/import.md#a-transcription-service-you-chose).

## 0.6.6 — 03.12.2026

### Fixed

- **Uses `@wirecat/cli-core` 3.12.0 and `@wirecat/cli-base` 3.2.5.** The store moves to version 89, which adds
  notifications, so `files` keeps reading a store that another WireCat tool on 3.12.0 has already moved. A sync run by
  WireCat Desktop prints its progress, which Desktop shows. A note has one more field.

## 0.6.5 — 03.12.2026

### Fixed

- **`files sync` no longer fails after 30 s on a fresh store.** Its default limit is now 5 minutes, and embedding stops
  before the limit (or before `--timeout`), keeps what it did and leaves the rest for the next sync.

## 0.6.4 — 03.12.2026

### Fixed

- **The agent skill's description sends reads to wcat.** It keeps adding, syncing and importing folders and writing
  the owner's notes for `files`, and says to find or read what a note or document says with `wcat search all` first;
  `files search` is the fallback when wcat is not installed.

## 0.6.3 — 02.12.2026

### Fixed

- **Times show in your own time zone, with the offset** (cli-core 3.9.0, cli-base 3.2.1). Text lines print a time as
  `2026-01-15 00:30 +01:00` instead of UTC with no mark, and `--compact` rows give the whole date with its year. A
  `--json` answer keeps every UTC field and adds `<field>_local` beside it, with the zone in `meta.timezone`. The first
  `--help` screen is shorter and points agents to `files skill show` first.

## 0.6.2 — 02.12.2026

### Added

- **`files import <folder> --subject <ref>`** ties a folder of documents to you (`person:me`) or to a company
  (`organization:<id>`): it shows in `wcat owner show` with its path and document count, the account keeps the
  folder's path so it can be read again, and a company's folder becomes a work account of that company. An agent's
  `--subject` is a proposal. See [A folder about you or your company](docs/import.md#a-folder-about-you-or-your-company).

### Fixed

- **The agent skill starts with `wcat search all`** and follows the typical flow, boundaries and common mistakes.
  Agents search with wcat first and use `files search notes` when wcat is not installed. It no longer sends agents
  to the whole `files commands --json` tree.

## 0.6.1 — 01.12.2026

### Added

- **`files import` names the command that reads a known export.** A Telegram Desktop `result.json`, an `.ics`
  calendar, a `.vcf` and LinkedIn's `Connections.csv` are skipped with `tg <profile> import <file>` or `wcat records
  import … --account import:<name>` as the reason, in place of "no reader" or a records file's refusal. files knows
  them by the start of the file, read on this computer. Other CSVs and a WhatsApp `.txt` are still documents.
  [Exports of other apps](docs/import.md#exports-of-other-apps).

### Fixed

- **Built on @wirecat/cli-core 3.8.10** (was 3.8.7).
- **`bin/release` follows a published version with a patch.** It stepped a published `x.y.0` to the next minor, so
  after one minor every release was a minor even with only `Added` and `Fixed` entries. Now `0.2.0` on npm is followed
  by `0.2.1`; a break still raises the minor. `bin/release --minor` raises the minor on purpose.

### Security

- **Built on @wirecat/cli-core 3.8.7 and @wirecat/cli-base 3.1.7** (were 3.6.3 and 3.1.4). cli-base 3.1.7's
  cross-spawn 7.1.0 is past GHSA-ghv9-86vm-4v8m (critical). The release audit installs the packed package with npm,
  where a pnpm override does not reach. `files --help` now lists HubSpot among the tools it works with.

## 0.6.0 — 30.11.2026

### Added

- **`files store migrate`, `files store info` and `files store recover`.** A search that finds the local store behind
  this build says to run `files store migrate`, and this CLI had no such command. A damaged store now names `files
  store recover`.

### Fixed

- **Built on @wirecat/cli-core 3.6.3 and @wirecat/cli-base 3.1.4** (were 3.5.1 and 2.1.0).
- **A search never writes to the local store**, so a store this CLI may not write is searched too. A command that
  writes indexes what it stored when it closes the store.
- **The release checks keep passing after 2026-12-11.** cli-base 2.x's audit named shared differences due on
  2026-11-27, which cli-base 3.1.4 has reviewed.
- **Built on @wirecat/cli-core 3.6.3** (was 3.6.0). A read-only open no longer builds indexes, so the first search
  after an upgrade reads the store as it is.

## 0.5.0 — 30.11.2026

### Fixed

- **An agent can open a note by the `ref` a search hit gave it.** Over MCP, `notes show` now takes `ref` in place of
  `note`, as the show commands of cli-core already do. The command line keeps its plain argument. Built on
  @wirecat/cli-core 3.5.1 (was 3.4.0), whose `takesRef` makes this possible.

## 0.4.0 — 29.11.2026

### Fixed

- **Built on cli-core 3.3.0** (was 3.2.0). files' commands, help and answers are the same; the changes in 3.3.0 are
  in messengers, meetings and `search all`, which files does not have. Details in
  [cli-core's changelog](https://github.com/WireCatLabs/cli-core/blob/main/CHANGELOG.md).

### Security

- **Search by meaning no longer lets ONNX Runtime report to Microsoft** (cli-core 3.4.0, was 3.3.0). Microsoft's ONNX
  Runtime runs the meaning models once a meaning model is downloaded (`wcat models download`, for example). Its usage
  telemetry is on by default: on Linux and macOS it kept a device id and an event queue in
  `~/.cache/Microsoft/DeveloperTools/.onnxruntime/` (macOS: `~/Library/Application
  Support/Microsoft/DeveloperTools/.onnxruntime/`) and sent usage events to Microsoft. files now turns it off before
  the runtime loads. A folder written before this release stays until you delete it. Measured before and after in
  [cli-testing](https://github.com/WireCatLabs/cli-testing/blob/main/performance/search/onnx-telemetry/README.md).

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
