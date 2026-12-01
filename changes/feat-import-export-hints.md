### Added

- **`files import` names the command that reads a known export.** A Telegram Desktop `result.json`, an `.ics`
  calendar, a `.vcf` and LinkedIn's `Connections.csv` are skipped with `tg <profile> import <file>` or `wcat records
  import … --account import:<name>` as the reason, in place of "no reader" or a records file's refusal. files knows
  them by the start of the file, read on this computer. Other CSVs and a WhatsApp `.txt` are still documents.
  [Exports of other apps](../docs/import.md#exports-of-other-apps).
