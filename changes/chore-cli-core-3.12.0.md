### Fixed

- **Uses `@wirecat/cli-core` 3.12.0 and `@wirecat/cli-base` 3.2.5.** The store moves to version 89, which adds
  notifications, so `files` keeps reading a store that another WireCat tool on 3.12.0 has already moved. A sync run by
  WireCat Desktop prints its progress, which Desktop shows. A note has one more field.
