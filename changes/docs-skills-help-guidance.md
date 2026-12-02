### Fixed

- **The agent skill starts with `wcat search all`** and follows the typical flow, boundaries and common mistakes.
  Agents search with wcat first and use `files search notes` when wcat is not installed. It no longer sends agents
  to the whole `files commands --json` tree.
