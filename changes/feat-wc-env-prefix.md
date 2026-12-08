### Changed — may break callers

- **Rename `FILES_*` to `WCFILES_*`.** From this release files reads only the `WCFILES_` names (`WCFILES_PROFILE`,
  `WCFILES_CONFIG_DIR`, `WCFILES_STATE_DIR`, `WCFILES_CACHE_DIR`, `WCFILES_READ_ONLY`, `WCFILES_NO_UPDATE_CHECK`,
  `WCFILES_EMBEDDING_DIMS`); the old `FILES_*` names do nothing. Rename them in your shell profile, scripts, cron jobs
  and systemd units, and restart a running `mcp serve`.
