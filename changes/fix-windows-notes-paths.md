### Fixed

- On Windows, `notes show`, `notes links` and the move of the old people-notes map found no note file: a path was
  compared with `/`, so every file was "in no configured folder of notes".
- `doctor` sees that two notes folders overlap also when one of them is missing from the disk and its path runs
  through a link, as `/var` does on macOS.
