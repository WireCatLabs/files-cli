# files — design

Written by `npx @wirecat/cli-template new`. The agent reads it first, asks the further questions the reference CLI
does not answer, and starts building only after the owner has read it.

## Where it comes from

Extracted from cli-memo in the memo split (plan in cli-core `docs/dev/plans/2026-11-28-memo-split-wirecat.md`, PR
WireCatLabs/cli-core#3443). memo's `notes`, `folders`, `sources`, `import` and the notes part of `sync` moved here,
with their tests. `search notes` is mounted too. `tags` and `tasks` stay in `wcat` (decided 2026-11-28): cli-core's
shared builders for them are made for messengers.

memo's command builders take `(program, streams, env)`. They are mounted in cli-core's shared program, built for each
run with that run's streams, environment and keyring (`src/program.ts`). Answers are drawn by cli-core's
`renderAnswer`, with the program's own `--json`.

## Answers

- **Category:** notes
- **Content languages:** en, ru, es
- **Sign-in:** none. The readers that call a model use the shared `models ai` key of every WireCat tool.
- **How people filter:** by time, by words in the text
- **Never in the store, a log or the output:** tokens and passwords
- **Untrusted input:** files and attachments, names and titles set by others, links

## Reference CLI

Learn from [cli-memo](https://github.com/WireCatLabs/cli-memo).

## Content languages

Languages: en, ru, es.

## Further answers

## Open questions for the owner
