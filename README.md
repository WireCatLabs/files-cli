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
state, see [Moving from memo](https://github.com/WireCatLabs/files-cli/blob/main/docs/configuration.md#moving-from-memo).

## Quick start

In [WireCat Desktop](https://wirecat.dev/en/download), add Files from the tool list and choose your notes folders when
it asks. Or in a terminal:

```sh
pnpm add -g @wirecat/files-cli   # or: npm install -g @wirecat/files-cli
files skill install                 # the agent skill, for Claude Code, Codex, Gemini CLI and OpenClaw
files folders add /path/to/notes    # a folder of notes, an Obsidian vault or a folder of documents
files sync                          # read what changed
files search notes "budget"
```

files needs no sign-in and no profile. You need Node.js 22.16 or a later 22.x, or Node.js 24 or later. `files doctor`
needs no network and shows what is set up.

More: [install and set up](https://github.com/WireCatLabs/files-cli/blob/main/docs/installation.md).

## Use it with your agent

```sh
files mcp add claude-code
files skill install
```

`files mcp check` shows the tools your agent gets. `mcp add` refuses tools that may write
until you review its permissions and pass `--allow-writes`. `files mcp config` prints the setup for
any other MCP client.

## What it can do

[docs/commands.md](https://github.com/WireCatLabs/files-cli/blob/main/docs/commands.md) lists every command, and `--help` after any of them shows its flags.

## Settings and permissions

`files config show` prints the settings. See [docs/configuration.md](https://github.com/WireCatLabs/files-cli/blob/main/docs/configuration.md).

## Security

See [docs/security.md](https://github.com/WireCatLabs/files-cli/blob/main/docs/security.md), and [SECURITY.md](https://github.com/WireCatLabs/files-cli/blob/main/SECURITY.md) to report a problem.

## When something goes wrong

Run `files doctor` and see [docs/troubleshooting.md](https://github.com/WireCatLabs/files-cli/blob/main/docs/troubleshooting.md). Report a bug on
[GitHub](https://github.com/WireCatLabs/files-cli/issues).

## Development

Started from [cli-template](https://github.com/WireCatLabs/cli-template). Its design is in
[docs/dev/DESIGN.md](https://github.com/WireCatLabs/files-cli/blob/main/docs/dev/DESIGN.md), and the working rules are in [AGENTS.md](https://github.com/WireCatLabs/files-cli/blob/main/AGENTS.md). Published as
[@wirecat/files-cli](https://www.npmjs.com/package/@wirecat/files-cli).
