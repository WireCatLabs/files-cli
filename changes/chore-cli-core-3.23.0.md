### Fixed

- **A question about a period finds what was edited after it** (cli-core 3.22.13 and 3.22.14). A `date:` window of up to
  400 days in `search notes` also keeps a note edited later when one of its lines is dated inside the window, and the hit
  shows those lines, with their number in `dated_inside`. A hit whose excerpt is only a part of the note says how long
  the text is, in `text_length`.
- Built on @wirecat/cli-core 3.23.0 and @wirecat/cli-base 3.9.0 (were 3.22.0 and 3.8.0).
