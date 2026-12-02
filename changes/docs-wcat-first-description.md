### Fixed

- **The agent skill's description sends reads to wcat.** It keeps adding, syncing and importing folders and writing
  the owner's notes for `files`, and says to find or read what a note or document says with `wcat search all` first;
  `files search` is the fallback when wcat is not installed.
