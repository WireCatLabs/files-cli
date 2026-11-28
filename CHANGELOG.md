# Changelog

Notable changes to `@wirecat/files-cli`. One section per version, newest first.

## Unreleased

### Added

- Started from `@wirecat/cli-template` 0.38.0.
- `notes`, `folders`, `sources`, `import`, `sync` and `search notes`, moved from memo (`@wirecat/cli-memo` 0.156.0).
- First start copies memo's notes and sources settings, its notes folder state, `people-notes.json` and the OpenAI or
  Anthropic key its sync enriched notes with, from `wcat` or else `cli-memo`, once.

### Changed — may break callers

- The readers `openai` and `anthropic` of `sources suggest` read the shared `models ai` key (service `WireCat`), not
  memo's own `embeddings:<provider>` entry.
- The reader's bot is `files-reader`, and a records import's batch id starts with `files-import-`.
