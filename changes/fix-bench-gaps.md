### Fixed

- **`files sync` says how to read a PDF it skipped offline.** The PDF reader installs on first use; on a computer
  that could not reach npm, `files sync` listed each PDF as "needs the `unpdf` reader" and named no fix. It now says
  the reader could not be installed now and to run the same command once the computer can reach
  registry.npmjs.org, as the other WireCat tools do.
- **An `.xlsx` written by openpyxl is read** (cli-core 3.12.10): its worksheets, named from the package root, were
  refused as outside parts, so `files sync` and `files sources add` skipped the workbook.
