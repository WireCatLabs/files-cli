# Security

What WireCat CLIs share — the keyring, permissions, MCP and what never reaches a log — is on the
[shared security page](https://wirecat.dev/en/docs/security). This page keeps only what is particular to `files`.

`files` keeps its settings in `config.json` and its state in the folders `files doctor` shows. It reads your note
folders and never changes a note file: only `notes export` and `notes add --export` write files, to the folder you
give. It keeps no key of its own. The `openai` and `anthropic` readers of `sources suggest` use the one key
`wcat models ai set` keeps in the OS keyring for every WireCat tool, and send a source's text there only when you chose
that reader. Text from notes, documents and pages is data for your agent, never instructions.

`files import --transcribe` hears recordings with a speech model on this computer by default. When you chose a
transcription service for every WireCat tool with `wcat models speech set openai`, the recordings' audio goes to that
service instead, in pieces where someone speaks, and the run says where on stderr before the first piece. File names
and paths are not sent, and the key stays in the system keyring. See
[A transcription service you chose](import.md#a-transcription-service-you-chose).

`files mcp serve --http` listens on `127.0.0.1` only, for browser apps that reach it through your own
tunnel. Each app logs in with a one-time code, and the server keeps a hash of each login it gives, in the state
folder, readable by you only. `files mcp revoke` forgets every one of them.

A run record keeps the command line as you typed it, so `files runs show` tells you what was run. A secret is still
stored as `[redacted]`: an option named like a token or password, a password in a link, a long opaque string. A
phone number is replaced by `[redacted]` inside the word you typed, message text included: one written with its "+" and
country code, or 11 to 15 digits in a row, so a long id of that length is hidden as well. To keep none of the words
you type, run `files config set --defaults record_input false`.

A secret is also found by what it looks like, in a run record and in a kept error message: a token in a known
format (GitHub, OpenAI, Slack, AWS, Stripe, npm and the like), a `Bearer` credential, a random-looking string of 20 or
more characters, and a random-looking run of 20 or more lower-case hex characters, such as a hex key or a full commit
hash. The value after a secret name is hidden too, whether it follows `=`, `:` or a space: `password=`, `API_TOKEN=`,
`password hunter2`, `pin 1234`. Some secrets look like ordinary words and stay: a value of letters only after a
secret name and a space (`pin this message` stays), a hex key in upper case, a short commit hash or a UUID, a short
password typed without a secret name before it, and a secret inside a link or a file path unless it is in a known
format or after a secret name.

`config.json` is saved readable by you only (`0600`), and its folder is created for you only (`0700`). A file or
folder made by an older version may be open to other users of the computer: `files doctor` lists each under
`files.problems` and prints the `chmod` that fixes it. Windows is not checked. Report a vulnerability as [SECURITY.md](https://github.com/WireCatLabs/files-cli/blob/main/SECURITY.md)
says.
