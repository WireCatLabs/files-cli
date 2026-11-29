### Added

- **`notes show --max-chars <n>` reads only the start of a long note.** Without it the whole text comes, as before.
  A cut answer says so in `missing` and `meta.complete: false`, and gets a `show.whole` next step that reads the whole
  note. Over MCP it is `max_chars`.

### Changed — may break callers

- **cli-core 3.2.0.** `files_tools_search` gives at most 5 matches, with full arguments for the first 2 and no
  `output` schema (`schema: true` with an exact name gives it). A match shows `availability` only when the command is
  refused or asks first. An agent's read of notes over MCP leaves out empty fields.
