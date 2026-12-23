### Added

- `sources suggest` answers `read_chars` and `text_chars`, and says in words when the reader was given only the first
  120,000 characters of a longer source. Before, facts after that point were missing and nothing said why.

### Fixed

- **One file or folder that cannot be opened no longer stops the sync of a notes folder.** It is listed under
  `not_read` with the reason, the rest is synced, and its notes, tags and links stay as they were.
- **`import --transcribe` saves each transcript as soon as it is heard.** It saved them only after the last recording,
  so an import stopped after an hour kept nothing, and a paid service was paid again.
