### Changed — may break callers

- **A refused write names its fix.** A write that a permission level or a write switch refuses now carries the
  reason `permission.level` or `permission.ceiling` (before: no reason), and its message holds the line the owner
  runs, such as `files config set writes on`, instead of sending the owner to `files setup`. An agent shows that line
  and does not run it. A caller that matched the old message text sees new words (cli-core 3.17.1).

### Added

- **Write switches.** `files config set writes off` stops files' writes, `files config set writes.all off` stops
  every WireCat tool's. Both cap every profile, for the owner, scripts and agents alike, and need no profile.
  Turning one on works only at a terminal or from WireCat Desktop. `config show` lists both under `store_settings`.

### Fixed

- **No console windows flash on Windows.** The Claude Code and Codex readers files starts for a source, and every program cli-core starts
  (PowerShell for schedules and notifications, the embedding processes, a background server), now start hidden. A
  schedule's Task Scheduler task starts node through a hidden launcher, so a sync every few minutes no longer opens a
  console window (cli-core 3.16.5). A test fails when a new start leaves `windowsHide` out.
