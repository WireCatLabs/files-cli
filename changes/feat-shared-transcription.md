### Added

- **`files import --transcribe` follows WireCat's shared transcription setting.** With nothing set, recordings are
  still heard on this computer. If you already chose a service for every WireCat tool with
  `wcat models speech set openai`, files now sends recordings' audio there too, and the run says where on stderr
  before the first piece leaves. A refused key, no credit left or a service out of reach stops the import and names
  the fix, keeping the recordings already heard. `--dry-run` never calls the service; `--offline` is refused with the
  way back, `wcat models speech set local`. See
  [A transcription service you chose](../docs/import.md#a-transcription-service-you-chose).
