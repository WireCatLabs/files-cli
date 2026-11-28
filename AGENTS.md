# Working rules for agents

The [WireCat CLI standards](node_modules/@wirecat/cli-base/docs/standards/README.md) apply here and win over this
file and over every other document in this repository. The handbook ships inside `@wirecat/cli-base`; run
`pnpm install` first. Read the page for the area you change before changing it, and cite the rule ids the change
touches (`WC-<AREA>-<n>`) in the commit message and the pull request. The rules of this CLI alone are in
[CLAUDE.md](CLAUDE.md).

## Design

[docs/dev/DESIGN.md](docs/dev/DESIGN.md) holds the owner's answers to the
[design interview](docs/dev/skills/design-interview/SKILL.md) and the decisions made since. Read it before changing
what a command does, and write a new decision there. See "How files is built" below for the layout,
and the domain, the store and its commands from the reference CLI.

<!-- cli-template:reference-cli:start -->
## Reference CLI

Learn from [cli-memo](https://github.com/WireCatLabs/cli-memo).
<!-- cli-template:reference-cli:end -->

## How files is built

files was extracted from cli-memo (the memo split, cli-core PR #3443): memo's `notes`, `folders`, `sources`,
`import` and the notes part of `sync`, with their tests. The cli-template sample is removed.

- **The program**, `src/program.ts`: cli-core's shared program. memo's builders take `(program, streams, env)`, so
  `fileCommands` builds them per run on a root of their own and hands the groups to cli-core.
- **Answers**, `src/answer.ts`: drawn by cli-core's `renderAnswer` with the program's own `--json`. A command that
  answers one of files' own entities gets its fields in `src/entities.ts`, so `--json=<field>` is checked.
- **Keys**, `src/sources/readers/keys.ts`: files keeps none. The API readers read the shared `models ai` key
  (service `WireCat`).
- **First start**, `src/migrate.ts`: copies memo's notes settings and folder state once. It never writes memo's
  folders or the owner's notes.
- **Tests**: `src/testing/program.ts` parses words through the program as cli-core's `run()` builds it, for tests that
  expect a thrown error. `src/testing/harness.ts` runs `run()` itself. Synthetic data and `memoryKeyring()` only.

## Template-owned files

This CLI was made from [cli-template](https://github.com/WireCatLabs/cli-template). `template.json` names the files
`npx @wirecat/cli-template upgrade` keeps in step with the template. Change one of them here only when this CLI needs
to differ; `upgrade` asks before it touches your change. Text that holds for this CLI alone goes into the pages it
owns, such as `DESIGN.md`, `CLAUDE.md` and `README.md`, not into a template-owned page.
