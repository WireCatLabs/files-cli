### Fixed

- **`files sync` no longer fails after 30 s on a fresh store.** Its default limit is now 5 minutes, and embedding stops
  before the limit (or before `--timeout`), keeps what it did and leaves the rest for the next sync.
