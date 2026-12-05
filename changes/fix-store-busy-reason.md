### Fixed

- **A busy store is reported as `store.busy`, not as a bug.** When another tool held the store past the 5 s wait, a
  step of `files sync` (such as "notes by meaning") failed as `command.crashed`, "this is a bug". It now fails as
  `store.busy`, so `wcat sync` can leave the step for its next timer run.
