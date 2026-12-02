### Fixed

- **Times show in your own time zone, with the offset** (cli-core 3.9.0, cli-base 3.2.1). Text lines print a time as
  `2026-01-15 00:30 +01:00` instead of UTC with no mark, and `--compact` rows give the whole date with its year. A
  `--json` answer keeps every UTC field and adds `<field>_local` beside it, with the zone in `meta.timezone`. The first
  `--help` screen is shorter and points agents to `files skill show` first.
