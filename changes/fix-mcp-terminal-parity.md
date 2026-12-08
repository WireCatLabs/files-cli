### Changed — may break callers

- **`import` is no longer offered over MCP.** It reads a whole export folder the owner chose, so an agent cannot run
  it: a call answers that the owner runs `files <profile> import …` or `wcat records import` in a terminal.
- **Options that read or write a path, or speak for the owner, are terminal-only.** `notes add|edit --text-file` and
  `--export`, and `--from-app` and `--as-owner`, are not in the MCP tools' schemas; an agent passes the text itself.

### Fixed

- **An MCP call answers as the same command in a terminal** (cli-core 3.19.0): the same refusals with the owner's fix
  line, MCP field names in errors, and option defaults in the tool schemas.
