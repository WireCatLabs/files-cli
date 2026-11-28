### Added

- `files sync` reads scans and pictures by OCR: JPEG, PNG and WebP pictures in a notes folder, and a PDF with no text
  in it once the optional package `@napi-rs/canvas` is installed next to files. The new setting `read_scans` chooses who reads them: `local` (the default, the `tesseract` program on this
  computer), `anthropic`, `openai` or `off`. A picture becomes a note only when OCR finds text in it. A scan kept as
  not read is read once tesseract is installed or another engine is chosen. The sync's report counts what OCR read,
  and `--json` adds `ocr` to each folder and `scans` to the sync
  ([Scans and pictures](../docs/notes.md#scans-and-pictures)).
- Notes folders read `.rtf` and `.odp` files.
- `files import <folder>` reads the same documents as a notes folder: `.doc`, `.rtf`, `.odt`, `.odp`, `.pptx`,
  `.epub`, `.csv`, `.tsv`, `.xlsx`, `.ods`, `.html` and `.htm` besides `.pdf` and `.docx`.

### Fixed

- A link to a notes folder's sheet, slide deck, web page or picture by its name (`[[budget]]`) finds it, as a link to
  a Markdown note does.
- [Files it can read](../docs/notes.md#files-it-can-read) no longer says search shows PDF page numbers: a hit shows its
  path and the line that holds the words.
