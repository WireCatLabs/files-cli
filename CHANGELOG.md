# Changelog

Notable changes to `@wirecat/files-cli`. One section per version, newest first.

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
