### Changed — may break callers

- **`readonly` stops only a change of your files, which `files` only reads.** Notes you write here, `notes export`,
  `import`, `sources remove` and `sources readers set` run under `readonly` and through `files_read` over MCP;
  `files_write` refuses them and names `files_read`. `folders add|update|remove` and `store migrate` stay writes.
