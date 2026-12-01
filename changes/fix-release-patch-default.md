### Fixed

- **`bin/release` follows a published version with a patch.** It stepped a published `x.y.0` to the next minor, so
  after one minor every release was a minor even with only `Added` and `Fixed` entries. Now `0.2.0` on npm is followed
  by `0.2.1`; a break still raises the minor. `bin/release --minor` raises the minor on purpose.
