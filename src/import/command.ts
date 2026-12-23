import { stat } from "node:fs/promises"
import { resolve } from "node:path"
import { CliError, type KeyringStore, type Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import { environmentOf, ingestLines, LOCAL_WRITE, type MessageStore, providerNamed } from "@wirecat/cli-core"
import type { Command } from "commander"
import { answers, itemAnswer, withStore } from "../answer.js"
import { byOption, isMcpRun, whoRuns } from "../author.js"
import { subjectOf } from "../people/subject.js"
import { importRecords, type Receipt } from "../records/input.js"
import { receiptText } from "../records/receipt.js"
import { sourceOf } from "../records/source.js"
import { AUDIO_EXTENSIONS, type Hear, type Hearing, hearShared, recordingsHeard, type SpeechSeams } from "./audio.js"
import {
  DOCUMENT_TYPE,
  documentFields,
  documentRecord,
  MOST_FILES,
  type Skipped,
  TooMany,
  unreadable,
  walk,
} from "./files.js"
import { exportHintOf, RECORDS_FILES, readerOf, shellWord } from "./readers.js"

const errnoOf = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error ? String(error.code) : undefined

/** The accounts an import may name: those holding records already, and every account of an import-only provider. */
const importAccounts = async (store: MessageStore): Promise<string[]> => {
  const found: string[] = []
  for (const { provider, account } of await store.accounts.accounts()) {
    const imported = providerNamed(provider)?.imported === true
    if (imported || (await store.records.list({ provider, account, limit: 1 })).items.length > 0)
      found.push(`${provider}:${account}`)
  }
  return found
}

const noAccount = async (env: NodeJS.ProcessEnv): Promise<never> => {
  const choices = await withStore(env, importAccounts)
  throw new CliError(
    "validation_error",
    `name the account to import into: --account <provider>:<account>. ${
      choices.length ? `Accounts that hold imports: ${choices.join(", ")}.` : "No account holds imports yet."
    } A new one is made on first use: import:<name> for documents and notes, phone:<exchange> for call transcripts`,
    { param: "--account", choices },
  )
}

export interface ImportReceipt extends Receipt {
  /** `owner`, or the agent the import is recorded as. */
  by: string
  /** Files read into records; a records file counts as one. */
  files: number
  skipped: Skipped[]
  /** Files whose text was longer than a record holds: only its start is kept. */
  cut: string[]
  /** The person or organization the folder is about (`--subject`), or `null`. */
  subject: string | null
}

const PROFILE_ROLE = "profile"

const isFile = (path: string) =>
  stat(path).then(
    (found) => !found.isDirectory(),
    () => false,
  )

/** The person or organization `--subject` names, checked before any file is read: a folder tells about no other kind. */
const folderSubject = async (store: MessageStore, given: string): Promise<string> => {
  const { ref, person } = await subjectOf(store, given)
  const known = ref.startsWith("person:")
    ? person !== undefined
    : ref.startsWith("organization:") && (await store.knowledge.organizations()).some((one) => one.ref === ref)
  if (known) return ref
  if (/^(person|organization):/u.test(ref))
    throw new CliError("not_found", `no ${ref} in the store`, { param: "--subject" })
  throw new CliError("validation_error", `a folder tells about a person or an organization, not ${ref}`, {
    param: "--subject",
    reason: "input.invalid",
  })
}

/**
 * An agent's tie is a proposal: it moves no account and keeps no path until the owner runs the import. The owner's run
 * replaces such a proposal, since the store answers an identical link instead of confirming it.
 */
const tieFolder = async (
  store: MessageStore,
  { key, path, subject, by }: { key: { provider: string; account: string }; path: string; subject: string; by: string },
) => {
  const id = await store.accounts.saveAccount(key, { name: null })
  const link = { from: `folder:${id}`, to: subject, kind: "about", role: PROFILE_ROLE } as const
  if (by !== "owner") {
    await store.notes.addLink({ ...link, origin: "suggested", confirmed: false, provenance: "files import" })
    return
  }
  for (const proposed of await store.notes.links({ from: link.from, kind: "about" }))
    if (proposed.to === subject && !proposed.confirmed) await store.notes.removeLink(proposed.id, "owner")
  await store.notes.addLink({ ...link, origin: "owner", by: "owner" })
  await store.accounts.setPath(key, resolve(path))
  if (subject.startsWith("organization:")) await store.accounts.setOrganization(key, subject)
}

/** Every file's record, one JSONL line at a time, so a large folder is never held in memory whole. */
const folderImport = async (
  store: MessageStore,
  {
    path,
    provider,
    account,
    dryRun,
    by,
    onIssue,
    transcribe,
    hear,
    env,
  }: {
    path: string
    provider: string
    account: string
    dryRun: boolean
    by: string
    onIssue: Parameters<typeof ingestLines>[2]["onIssue"]
    transcribe: boolean
    hear: Hear
    env: NodeJS.ProcessEnv
  },
): Promise<Omit<ImportReceipt, "subject">> => {
  if (providerNamed(provider)?.imported !== true)
    throw new CliError(
      "validation_error",
      `files are imported only into an account of an import-only provider, which no sync owns: ${provider} is not ` +
        "one. Use import:<name> for documents and notes, or phone:<exchange> for call transcripts",
      { param: "--account", reason: "record.provider-not-imported" },
    )
  let found: Awaited<ReturnType<typeof walk>>
  try {
    found = await walk(path)
  } catch (error) {
    if (error instanceof TooMany)
      throw new CliError("validation_error", `${path} holds more than ${MOST_FILES} files: import them by folder`, {
        reason: "import.too-many-files",
        path,
      })
    if (errnoOf(error) === "ENOENT") throw new CliError("not_found", `no file or folder ${path}`, { path })
    throw error
  }
  const hearOne = recordingsHeard(store, {
    provider,
    account,
    type: DOCUMENT_TYPE,
    transcribe,
    dryRun,
    hear,
    env,
  })
  const recordings = found.files.filter((file) => AUDIO_EXTENSIONS.has(file.extension))
  const others = found.files.filter((file) => !AUDIO_EXTENSIONS.has(file.extension))
  const heard = new Map<string, Hearing>()
  // A dry run holds the store for its length, so its recordings are looked at before it starts.
  if (dryRun) for (const file of recordings) heard.set(file.path, await hearOne(file))
  const skipped = [...found.skipped]
  const cut: string[] = []
  const fileOf = new Map<string, string>()
  let files = 0
  const batch = `files-import-${new Date().toISOString()}${by === "owner" ? "" : `-by-${by}`}`
  async function* lines(): AsyncIterable<string> {
    yield JSON.stringify({ schema_version: 1, source: { provider, account, batch_id: batch } })
    // Recordings first: a model that is missing stops the import before any record is written.
    for (const file of [...recordings, ...others]) {
      const reader = AUDIO_EXTENSIONS.has(file.extension)
        ? async () => heard.get(file.path) ?? (await hearOne(file))
        : await readerOf(file).catch(unreadable)
      if (typeof reader === "string") {
        skipped.push({ path: file.relative, reason: reader })
        continue
      }
      const read = await reader(file).catch((error: unknown) => {
        if (AUDIO_EXTENSIONS.has(file.extension)) throw error
        return { refused: unreadable(error) }
      })
      if ("refused" in read) {
        skipped.push({ path: file.relative, reason: read.refused })
        continue
      }
      const { fields, cut: wasCut } = documentFields(file, read)
      if (wasCut) cut.push(file.relative)
      files++
      const record = documentRecord(file, fields, DOCUMENT_TYPE)
      fileOf.set(record.key, file.relative)
      yield JSON.stringify(record)
    }
  }
  const receipt = await ingestLines(store, lines(), {
    account,
    dryRun,
    // Each transcript is saved before the next recording is heard: hearing takes minutes and may be paid for.
    ...(transcribe && recordings.length ? { chunk: 1 } : {}),
    ...(onIssue ? { onIssue } : {}),
  })
  // A file whose text looks like a credential is refused alone; the owner sees it beside the other skipped files.
  const secret = (one: (typeof receipt.errors)[number]) =>
    one.code === "record.secret-field" && one.key !== undefined && fileOf.has(one.key)
  for (const one of receipt.errors.filter(secret)) {
    skipped.push({ path: fileOf.get(one.key as string) as string, reason: `${one.message} (${one.code})` })
    files--
  }
  return { ...receipt, errors: receipt.errors.filter((one) => !secret(one)), by, files, skipped, cut }
}

/** A known export given alone takes the folder path, which skips it with the command that reads it. */
const isKnownExport = async (path: string) => {
  const found = await walk(path).catch(() => {
    // The import that follows walks the same path and names what it cannot read.
    return undefined
  })
  const [file] = found?.files ?? []
  return (
    file !== undefined &&
    (await exportHintOf(file).catch(() => {
      // A file that cannot be opened is no known export; the import that follows says why it was not read.
      return undefined
    })) !== undefined
  )
}

export const importText = (receipt: ImportReceipt): string =>
  [
    receiptText(receipt),
    `${receipt.files} ${receipt.files === 1 ? "file" : "files"} read${receipt.by === "owner" ? "" : `, recorded as ${receipt.by}`}`,
    ...receipt.cut.map((path) => `only the start kept of ${path}: its text is longer than a record holds`),
    ...receipt.skipped.map((one) => `skipped ${one.path}: ${one.reason}`),
  ].join("\n")

export const importCommand = (
  program: Command,
  streams: Streams,
  env: NodeJS.ProcessEnv,
  { hear, keyring, speech }: { hear?: Hear; keyring?: KeyringStore | undefined; speech?: SpeechSeams } = {},
): void => {
  const { print } = answers(program, streams, env)
  byOption(
    // An agent hands records over with `wcat records import`, never a path of this computer.
    annotate(program.command("import"), { effects: LOCAL_WRITE, output: { entity: "import_receipt" }, mcp: false })
      .summary("bring a folder of documents or a records file into files' search")
      .description(
        "bring a folder of text, Markdown, PDF and Word files, .vtt or .srt transcripts and, with --transcribe, " +
          "recordings, one such file, or a records file (JSON or JSONL) into the store, under the account you name. " +
          "Each file is a document keyed by its path in the folder: the same folder twice changes nothing, an " +
          "edited file updates its document, and a file gone from the folder is kept. Links are not followed and " +
          "nothing leaves this computer, except recordings' audio when you chose a transcription service with " +
          "wcat models speech set openai; the text is kept as data, never run",
      ),
  )
    .argument(
      "<path>",
      "a folder, a .txt, .md, .pdf, .docx, .vtt, .srt or audio file, or a records file (.json, .jsonl; - for stdin)",
    )
    .option(
      "--account <account>",
      "the source the files belong to: import:<name> (import:handbook), or phone:<exchange> for call transcripts; " +
        "never chosen for you",
    )
    .option(
      "--transcribe",
      "hear recordings (.wav, .mp3, .m4a, .ogg, .opus, .flac) with the local speech model, or, if you chose a " +
        "service for every WireCat tool (wcat models speech set openai), send their audio to that service, saying " +
        "where first; a recording heard before and unchanged is not heard again, and without it recordings are skipped",
    )
    .option(
      "--subject <ref>",
      "who the folder tells about: person:<id> (person:me for you) or organization:<id>. It shows in their profile " +
        "with its path, and a company's folder becomes a work account of that company",
    )
    .option("--dry-run", "read every file and plan the import; write nothing. Holds the store's write lock meanwhile")
    .action(
      async (
        path: string,
        given: {
          account?: string
          subject?: string
          dryRun?: boolean
          json?: boolean
          asOwner?: boolean
          transcribe?: boolean
        },
        command: Command,
      ) => {
        if (isMcpRun(command, env))
          throw new CliError(
            "permission_error",
            "an agent over MCP hands records over with `wcat records import`, not a path",
          )
        if (!given.account?.trim()) await noAccount(env)
        const { provider, account } = sourceOf(given.account)
        const who = await whoRuns(command, env, { asOwner: given.asOwner, question: "import these files as yours?" })
        const by = who === "owner" ? "owner" : who.bot
        const dryRun = given.dryRun === true
        const onIssue = (issue: Parameters<typeof receiptText>[0]["errors"][number]) =>
          streams.diagnostic(`refused ${issue.pointer || "/"} · ${issue.message} (${issue.code})\n`)
        const lower = path.toLowerCase()
        const records =
          path === "-" ||
          ([...RECORDS_FILES].some((extension) => lower.endsWith(extension)) && !(await isKnownExport(path)))
        if (given.subject !== undefined && (records || provider !== "import" || (await isFile(path))))
          throw new CliError(
            "validation_error",
            "--subject ties a folder of documents, imported into an import:<name> account, to who it tells about",
            { param: "--subject", reason: "input.invalid" },
          )
        const receipt: ImportReceipt = await withStore(env, async (store) => {
          const subject = given.subject === undefined ? null : await folderSubject(store, given.subject)
          const read: Omit<ImportReceipt, "subject"> = records
            ? {
                ...(await importRecords(store, {
                  file: path,
                  stdin: environmentOf(command).stdin ?? process.stdin,
                  account: `${provider}:${account}`,
                  dryRun,
                  onIssue,
                })),
                by,
                files: 1,
                skipped: [],
                cut: [],
              }
            : await folderImport(store, {
                path,
                provider,
                account,
                dryRun,
                by,
                onIssue,
                transcribe: given.transcribe === true,
                hear:
                  hear ??
                  hearShared({
                    keyring,
                    offline: command.optsWithGlobals().offline === true,
                    notify: (line) => streams.diagnostic(`${line}\n`),
                    rerun: [
                      `import ${shellWord(path.startsWith("-") ? `./${path}` : path)} --account ${shellWord(`${provider}:${account}`)} --transcribe`,
                      ...(given.subject === undefined ? [] : [`--subject ${shellWord(given.subject)}`]),
                      ...(given.asOwner ? ["--as-owner"] : []),
                    ].join(" "),
                    speech,
                  }),
                env,
              })
          if (subject !== null && !dryRun) await tieFolder(store, { key: { provider, account }, path, subject, by })
          return { ...read, subject }
        })
        const issues = receipt.errors.map((one) => ({
          code: "validation_error" as const,
          source: one.pointer || "/",
          reason: one.code,
        }))
        print(
          given.json,
          itemAnswer(receipt, issues.length ? { meta: { complete: false, issues } } : undefined),
          importText(receipt),
        )
      },
    )
}
