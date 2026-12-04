# files: your notes folders and documents for AI agents

The WireCat CLI for the files on your computer: folders of Markdown notes, Obsidian vaults, PDF and Word documents,
spreadsheets, scans and pictures read by OCR, transcripts and recordings. It brings them into the shared local store, so your agent finds them and `wcat` reads them
next to your messages and mail. Nothing leaves your computer unless you choose a reader or a transcription service
that does (`wcat models speech set openai`), and your note files are only read.

<p align="center">
  <a href="https://github.com/WireCatLabs/files-cli/blob/main/docs/index.md">Docs</a> ·
  <a href="https://github.com/WireCatLabs/files-cli/blob/main/docs/installation.md">Install</a> ·
  <a href="https://github.com/WireCatLabs/files-cli/blob/main/docs/usage.md">Usage</a>
</p>

- **Notes folders stay in sync.** `files folders add <path>` once, then `files sync` reads only what changed.
- **Search by words and by meaning.** `files search notes "budget"` finds notes, PDFs, sheets, scans and transcripts.
- **Your agent gets the same commands as tools.** An MCP server and an agent skill come with it.
- **You decide what it may change.** Each command can be allowed, asked or denied.

It was part of memo until memo became `wcat`. On its first start it takes over memo's notes settings and folder
state, see [Moving from memo](docs/configuration.md#moving-from-memo).

## Quick start

```sh
pnpm install
pnpm build
node dist/bin/files.js doctor
```

Once it is on npm: `npm install -g @wirecat/files-cli`, then:

```sh
files folders add /path/to/notes
files sync
files search notes "budget"
```

## Use it with your agent

```sh
files mcp add claude-code
files skill install
```

`files mcp check` shows the tools your agent gets. `mcp add` refuses tools that may write
until you review its permissions and pass `--allow-writes`. `files mcp config` prints the setup for
any other MCP client.

## What it can do

[docs/commands.md](docs/commands.md) lists every command, and `--help` after any of them shows its flags.

## Settings and permissions

`files config show` prints the settings. See [docs/configuration.md](docs/configuration.md).

## Security

See [docs/security.md](docs/security.md), and [SECURITY.md](SECURITY.md) to report a problem.

## When something goes wrong

Run `files doctor` and see [docs/troubleshooting.md](docs/troubleshooting.md). Report a bug on
[GitHub](https://github.com/WireCatLabs/files-cli/issues).

## Development

Started from [cli-template](https://github.com/WireCatLabs/cli-template). Its design is in
[docs/dev/DESIGN.md](docs/dev/DESIGN.md), and the working rules are in [AGENTS.md](AGENTS.md). Published as
[@wirecat/files-cli](https://www.npmjs.com/package/@wirecat/files-cli).
