import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"
import { captureStreams } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import { expect, it, vi } from "vitest"
import { envelopeOf } from "../testing/answer.js"
import { docxOf, pdfOf, xlsxOf } from "../testing/office.js"
import { programFor } from "../testing/program.js"
import type { Hear } from "./audio.js"
import { idOfPath } from "./external-id.js"

const ACCOUNT = ["--account", "import:my-notes"]

const setUp = () => {
  const dir = mkdtempSync(join(tmpdir(), "files-import-"))
  const env: NodeJS.ProcessEnv = { ...process.env, MESSAGING_STORE: join(dir, "s.db"), WCFILES_CONFIG_DIR: dir }
  const folder = join(dir, "transcripts")
  mkdirSync(join(folder, "2026"), { recursive: true })
  writeFileSync(
    join(folder, "2026", "call-1.md"),
    "---\nkind: call\n---\n# Call with the depot\n\nThe crane is due Friday.\n",
  )
  writeFileSync(join(folder, "notes.txt"), "Gate code changes on Monday.\n")
  const run = async (args: string[], extra: NodeJS.ProcessEnv = {}, hear?: Hear) => {
    const streams = captureStreams()
    await programFor({ streams, env: { ...env, ...extra }, ...(hear ? { hear } : {}) })
      .exitOverride()
      .parseAsync([...args, "--json"], { from: "user" })
    return envelopeOf(streams.stdout.join("")).item as Record<string, unknown>
  }
  const record = async (externalId: string, provider = "import", account = "my-notes") => {
    const store = await openStore({ env })
    try {
      return await store.records.get({ provider, account, type: "document", externalId })
    } finally {
      await store.close()
    }
  }
  return { dir, env, folder, run, record }
}

it("imports a folder once: a second run changes nothing, and an edited file updates its own document", async () => {
  const f = setUp()
  expect(await f.run(["import", f.folder, ...ACCOUNT, "--dry-run"])).toMatchObject({ dry_run: true, created: 2 })
  expect(await f.record(idOfPath("notes.txt"))).toBeUndefined()

  const first = await f.run(["import", f.folder, ...ACCOUNT])
  expect(first).toMatchObject({ created: 2, updated: 0, errors: [], files: 2, skipped: [], by: "owner" })
  const call = await f.record(idOfPath("2026/call-1.md"))
  expect(call?.fields).toMatchObject({
    title: "Call with the depot",
    text: expect.stringContaining("The crane is due Friday."),
    metadata: { path: "2026/call-1.md", format: "markdown", sha256: expect.stringMatching(/^[0-9a-f]{64}$/) },
    url: expect.stringMatching(/^file:\/\//),
  })
  expect((await f.record(idOfPath("notes.txt")))?.fields).toMatchObject({ title: "notes" })

  expect(await f.run(["import", f.folder, ...ACCOUNT])).toMatchObject({ created: 0, updated: 0, unchanged: 2 })

  const notes = join(f.folder, "notes.txt")
  writeFileSync(notes, "Gate code changes on Tuesday.\n")
  utimesSync(notes, new Date("2026-11-10T10:00:00Z"), new Date("2026-11-10T10:00:00Z"))
  expect(await f.run(["import", f.folder, ...ACCOUNT])).toMatchObject({ created: 0, updated: 1, unchanged: 1 })
  expect((await f.record(idOfPath("notes.txt")))?.fields).toMatchObject({
    text: "Gate code changes on Tuesday.",
    updated_at: "2026-11-10T10:00:00.000Z",
  })
})

it("keeps a document whose file is gone, and imports one file given alone", async () => {
  const f = setUp()
  await f.run(["import", f.folder, ...ACCOUNT])
  const alone = join(f.dir, "alone.md")
  writeFileSync(alone, "Just one file.\n")
  expect(await f.run(["import", alone, ...ACCOUNT])).toMatchObject({ created: 1, files: 1, deleted: 0 })
  expect(await f.record(idOfPath("notes.txt"))).toMatchObject({ deletedAt: null })
  expect(await f.record(idOfPath("alone.md"))).toMatchObject({ fields: { title: "alone" } })
})

it("refuses links, including one to the folder above, and files that are not UTF-8 text", async () => {
  const f = setUp()
  const outside = join(f.dir, "secret.txt")
  writeFileSync(outside, "Not for the import.\n")
  symlinkSync(outside, join(f.folder, "link.txt"))
  symlinkSync("..", join(f.folder, "up"))
  writeFileSync(join(f.folder, "cp1251.txt"), Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]))
  writeFileSync(join(f.folder, "photo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  const answer = await f.run(["import", f.folder, ...ACCOUNT])
  expect(answer).toMatchObject({ created: 2, files: 2 })
  expect(answer.skipped).toEqual(
    expect.arrayContaining([
      { path: "link.txt", reason: expect.stringContaining("symbolic link") },
      { path: "up", reason: expect.stringContaining("symbolic link") },
      { path: "cp1251.txt", reason: "not UTF-8 text" },
      { path: "photo.png", reason: "no reader for .png" },
    ]),
  )
  expect(await f.record(idOfPath("link.txt"))).toBeUndefined()
  expect(await f.record(idOfPath("up~2Fsecret.txt"))).toBeUndefined()
})

it("never picks an account: without one it lists those that hold imports", async () => {
  const f = setUp()
  await f.run(["import", f.folder, ...ACCOUNT])
  await expect(f.run(["import", f.folder])).rejects.toMatchObject({
    code: "validation_error",
    message: expect.stringContaining("import:my-notes"),
    details: expect.objectContaining({ param: "--account", choices: ["import:my-notes"] }),
  })
})

it("sends a records file to the records import, and records an agent's run as the agent's", async () => {
  const f = setUp()
  const file = join(f.dir, "calls.jsonl")
  const header = { schema_version: 1, source: { provider: "phone", account: "office-pbx", batch_id: "b1" } }
  const call = {
    key: "c1",
    type: "event",
    external_id: "1700000000.1",
    operation: "upsert",
    fields: { kind: "call", direction: "in", phone: "+34600000001", started_at: "2026-11-10T09:00:00Z", duration: 61 },
  }
  writeFileSync(file, `${JSON.stringify(header)}\n${JSON.stringify(call)}\n`)
  expect(await f.run(["import", file, "--account", "phone:office-pbx"], { AI_AGENT: "codex" })).toMatchObject({
    created: 1,
    errors: [],
    by: "codex",
  })
})

it("reads a whole JSON envelope, a vCard from stdin, and refuses a vCard under another provider", async () => {
  const f = setUp()
  const envelope = {
    schema_version: 1,
    source: { provider: "phone", account: "office-pbx", batch_id: "b2" },
    records: [
      {
        key: "c2",
        type: "event",
        external_id: "1700000000.2",
        operation: "upsert",
        fields: { kind: "call", direction: "out", phone: "+34600000003", started_at: "2026-11-11T09:00:00Z" },
      },
    ],
  }
  const file = join(f.dir, "calls.json")
  writeFileSync(file, `\n${JSON.stringify(envelope, null, 2)}\n`)
  expect(await f.run(["import", file, "--account", "phone:office-pbx"])).toMatchObject({ created: 1, errors: [] })

  const card = "BEGIN:VCARD\nVERSION:3.0\nFN:Kai Sample\nTEL:+34600000002\nEND:VCARD\n"
  const fromStdin = async (account: string) => {
    const streams = captureStreams()
    const program = programFor({ streams, env: f.env, stdin: Readable.from([card]) })
    await program.parseAsync(["import", "-", "--account", account, "--json"], { from: "user" })
    return envelopeOf(streams.stdout.join("")).item as Record<string, unknown>
  }
  expect(await fromStdin("phone:pixel")).toMatchObject({ errors: [] })
  await expect(fromStdin("import:my-notes")).rejects.toThrow(/--account phone:<device>/)
  await expect(f.run(["import", join(f.dir, "missing.jsonl"), "--account", "phone:office-pbx"])).rejects.toMatchObject({
    details: expect.objectContaining({ reason: "records.file-missing" }),
  })
  await expect(f.run(["import", join(f.dir, "nowhere"), ...ACCOUNT])).rejects.toMatchObject({ code: "not_found" })
  mkdirSync(join(f.dir, "folder.jsonl"))
  await expect(f.run(["import", join(f.dir, "folder.jsonl"), "--account", "phone:office-pbx"])).rejects.toMatchObject({
    details: expect.objectContaining({ reason: "records.file-unreadable" }),
  })
})

it("imports an agent's run as the owner's only from the app; --as-owner without a terminal answer is refused", async () => {
  const f = setUp()
  const agent = { AI_AGENT: "codex" }
  await expect(f.run(["import", f.folder, ...ACCOUNT, "--as-owner"], agent)).rejects.toMatchObject({
    details: { reason: "decision.owner-unconfirmed" },
  })
  expect(await f.record(idOfPath("notes.txt"))).toBeUndefined()
  expect(await f.run(["import", f.folder, ...ACCOUNT, "--from-app"], agent)).toMatchObject({ created: 2, by: "owner" })
})

it("reads PDF, Word and sheet files with the notes folder's readers, and skips a PDF with no text", async () => {
  const f = setUp()
  writeFileSync(join(f.folder, "delivery.pdf"), pdfOf("The crane is due Friday"))
  writeFileSync(join(f.folder, "plan.docx"), docxOf(["Delivery plan", "Two trucks on Monday"]))
  writeFileSync(join(f.folder, "scan.pdf"), pdfOf(""))
  writeFileSync(join(f.folder, "trucks.xlsx"), xlsxOf("Trucks", [["Truck"], ["Crane carrier"]]))
  writeFileSync(join(f.folder, "old.xls"), Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))
  const answer = await f.run(["import", f.folder, ...ACCOUNT])
  expect(answer).toMatchObject({ created: 5, files: 5 })
  expect(answer.skipped).toEqual([
    { path: "old.xls", reason: "no reader for .xls" },
    { path: "scan.pdf", reason: expect.stringContaining("no text") },
  ])
  expect((await f.record(idOfPath("trucks.xlsx")))?.fields).toMatchObject({
    text: expect.stringContaining("Row 2: Truck: Crane carrier"),
    metadata: { format: "xlsx" },
  })
  expect((await f.record(idOfPath("delivery.pdf")))?.fields).toMatchObject({
    title: "delivery",
    text: "The crane is due Friday",
    metadata: { format: "pdf", extractor: expect.stringMatching(/^pdf:/) },
  })
  expect((await f.record(idOfPath("plan.docx")))?.fields).toMatchObject({
    text: expect.stringContaining("Two trucks on Monday"),
    metadata: { format: "docx" },
  })
  expect(await f.run(["import", f.folder, ...ACCOUNT])).toMatchObject({ created: 0, unchanged: 5 })
})

it("keeps a WebVTT or SubRip transcript as turns, with its timings and speakers beside the text", async () => {
  const f = setUp()
  writeFileSync(
    join(f.folder, "standup.vtt"),
    "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Ana Example>The crane is due Friday.\n\n" +
      "00:00:04.500 --> 00:01:02.250\n<v Kai Sample>Then the gate code changes Monday.\n",
  )
  writeFileSync(join(f.folder, "call.srt"), "1\n00:00:00,500 --> 00:00:03,000\nOperator: Depot, good morning.\n")
  expect(await f.run(["import", f.folder, ...ACCOUNT])).toMatchObject({ created: 4, skipped: [] })
  expect((await f.record(idOfPath("standup.vtt")))?.fields).toMatchObject({
    title: "standup",
    text: "Ana Example: The crane is due Friday.\nKai Sample: Then the gate code changes Monday.",
    metadata: {
      format: "vtt",
      transcript: { cues: 2, start_seconds: 1, end_seconds: 62.25, speakers: ["Ana Example", "Kai Sample"] },
    },
  })
  expect((await f.record(idOfPath("call.srt")))?.fields).toMatchObject({
    metadata: { format: "srt", transcript: { cues: 1, start_seconds: 0.5, end_seconds: 3, speakers: ["Operator"] } },
  })
})

it("hears a recording only with --transcribe, once, and again only when its bytes change", async () => {
  const f = setUp()
  const recording = join(f.folder, "2026", "call-7.mp3")
  writeFileSync(recording, Buffer.from("synthetic recording one"))
  const hear = vi.fn<Hear>(async () => ({
    model: "parakeet-v3",
    seconds: 64.04,
    pieces: [
      { start: 0.5, end: 2, text: "Depot, good morning." },
      { start: 61, end: 64, text: " The crane is due Friday. " },
    ],
  }))

  const without = await f.run(["import", f.folder, ...ACCOUNT], {}, hear)
  expect(without.skipped).toEqual([{ path: "2026/call-7.mp3", reason: expect.stringContaining("--transcribe") }])
  expect(await f.run(["import", f.folder, ...ACCOUNT, "--transcribe", "--dry-run"], {}, hear)).toMatchObject({
    skipped: [{ path: "2026/call-7.mp3", reason: expect.stringContaining("dry run") }],
  })
  expect(hear).not.toHaveBeenCalled()

  expect(await f.run(["import", f.folder, ...ACCOUNT, "--transcribe"], {}, hear)).toMatchObject({ created: 1 })
  expect(hear).toHaveBeenCalledTimes(1)
  expect((await f.record(idOfPath("2026/call-7.mp3")))?.fields).toMatchObject({
    title: "call-7",
    text: "[00:00] Depot, good morning.\n[01:01] The crane is due Friday.",
    metadata: {
      format: "audio",
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      audio: { seconds: 64, model: "parakeet-v3", pieces: 2 },
    },
  })

  expect(await f.run(["import", f.folder, ...ACCOUNT, "--transcribe"], {}, hear)).toMatchObject({
    created: 0,
    updated: 0,
    unchanged: 3,
  })
  expect(hear).toHaveBeenCalledTimes(1)

  writeFileSync(recording, Buffer.from("synthetic recording two"))
  expect(await f.run(["import", f.folder, ...ACCOUNT, "--transcribe"], {}, hear)).toMatchObject({ updated: 1 })
  expect(hear).toHaveBeenCalledTimes(2)
})

it("stops before writing anything when the local speech model is not downloaded", async () => {
  const f = setUp()
  writeFileSync(join(f.folder, "call.wav"), Buffer.from("synthetic"))
  await expect(f.run(["import", f.folder, ...ACCOUNT, "--transcribe"])).rejects.toMatchObject({
    code: "not_found",
    details: expect.objectContaining({ reason: "model.not-downloaded" }),
  })
  expect(await f.record(idOfPath("notes.txt"))).toBeUndefined()
})

it("saves each transcript before it hears the next recording, and leaves the text files for after them", async () => {
  const f = setUp()
  for (const name of ["a.ogg", "b.ogg"]) writeFileSync(join(f.folder, name), Buffer.from(`synthetic ${name}`))
  const saved: unknown[] = []
  const hear: Hear = async () => {
    saved.push([(await f.record(idOfPath("a.ogg")))?.fields.text, (await f.record(idOfPath("notes.txt")))?.fields.text])
    return { model: "parakeet-v3", seconds: 3, pieces: [{ start: 0, end: 3, text: "Hello." }] }
  }
  const answer = await f.run(["import", f.folder, ...ACCOUNT, "--transcribe"], {}, hear)
  expect(saved).toEqual([
    [undefined, undefined],
    ["[00:00] Hello.", undefined],
  ])
  expect(answer).toMatchObject({ created: 4, files: 4, skipped: [] })
})

it("skips one recording that cannot be heard and imports the rest", async () => {
  const f = setUp()
  writeFileSync(join(f.folder, "good.ogg"), Buffer.from("synthetic good"))
  writeFileSync(join(f.folder, "broken.mp3"), Buffer.from("synthetic broken"))
  const hear: Hear = async (bytes) => {
    if (Buffer.from(bytes).toString().includes("broken")) throw new Error("the decoder could not read it")
    return { model: "parakeet-v3", seconds: 3, pieces: [{ start: 0, end: 3, text: "Hello." }] }
  }
  const answer = await f.run(["import", f.folder, ...ACCOUNT, "--transcribe"], {}, hear)
  expect(answer).toMatchObject({ created: 3, files: 3 })
  expect(answer.skipped).toEqual([{ path: "broken.mp3", reason: "could not be heard: the decoder could not read it" }])
})

it("cuts a text longer than a record holds the same way on every run", async () => {
  const f = setUp()
  writeFileSync(join(f.folder, "big.txt"), "Строка журнала поставки номер сорок два.\n".repeat(27_000))
  const first = await f.run(["import", f.folder, ...ACCOUNT])
  expect(first).toMatchObject({ created: 3, errors: [], cut: ["big.txt"] })
  const big = await f.record(idOfPath("big.txt"))
  expect(big?.fields).toMatchObject({ metadata: { truncated: true } })
  expect(Buffer.byteLength(JSON.stringify(big?.fields))).toBeLessThanOrEqual(1024 * 1024)
  expect(String(big?.fields.text).length).toBeLessThanOrEqual(1_000_000)
  expect(await f.run(["import", f.folder, ...ACCOUNT])).toMatchObject({ unchanged: 3, cut: ["big.txt"] })
})

it("refuses a file that holds a credential on its own and imports the rest", async () => {
  const f = setUp()
  writeFileSync(join(f.folder, "server.txt"), `Server notes\n${"-----BEGIN"} PRIVATE KEY-----\nMIIsynthetic\n`)
  const answer = await f.run(["import", f.folder, ...ACCOUNT])
  expect(answer).toMatchObject({ created: 2, files: 2, errors: [] })
  expect(answer.skipped).toEqual([{ path: "server.txt", reason: expect.stringContaining("record.secret-field") }])
  expect(await f.record(idOfPath("server.txt"))).toBeUndefined()
})

it("refuses an account whose provider is not import-only", async () => {
  const f = setUp()
  await expect(f.run(["import", f.folder, "--account", "telegram:1"])).rejects.toMatchObject({
    code: "validation_error",
    details: expect.objectContaining({ reason: "record.provider-not-imported" }),
  })
})

it("makes an imported transcript found by search notes, under its own account", async () => {
  const f = setUp()
  await f.run(["import", f.folder, "--account", "phone:office-pbx"])
  const own = join(f.dir, "own.txt")
  writeFileSync(own, "The gate repainting quote arrived.\n")
  await f.run(["import", own, ...ACCOUNT])
  const hits = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const streams = captureStreams()
    await programFor({ streams, env: { ...f.env, ...extra } })
      .exitOverride()
      .parseAsync([...args, "--json"], { from: "user" })
    return JSON.stringify(envelopeOf(streams.stdout.join("")).items)
  }
  const PBX = '"provider":"phone","account":"office-pbx"'
  const NOTES = '"provider":"import","account":"my-notes"'
  expect(await hits(["search", "notes", "crane"])).toContain(PBX)
  expect(await hits(["search", "notes", "crane", "--source", "phone:office-pbx"])).toContain("Call with the depot")
  const gate = await hits(["search", "notes", "gate", "--source", "phone:office-pbx"])
  expect(gate).toContain(PBX)
  expect(gate).not.toContain(NOTES)
  expect(await hits(["search", "notes", "gate"])).toContain(NOTES)
})

it("skips a file over 10 GiB by default and follows MESSAGING_ATTACHMENT_MAX_MIB", async () => {
  const f = setUp()
  const big = join(f.folder, "big.txt")
  writeFileSync(big, "")
  truncateSync(big, 10 * 1024 ** 3 + 1)
  writeFileSync(join(f.folder, "two-mib.txt"), "synthetic line\n".repeat(140_000))
  const first = await f.run(["import", f.folder, ...ACCOUNT])
  expect(first.skipped).toEqual([
    { path: "big.txt", reason: "larger than 10 GiB; configure MESSAGING_ATTACHMENT_MAX_MIB" },
  ])
  vi.stubEnv("MESSAGING_ATTACHMENT_MAX_MIB", "1")
  try {
    const lower = await f.run(["import", f.folder, ...ACCOUNT])
    expect(lower.skipped).toEqual(
      expect.arrayContaining([
        { path: "two-mib.txt", reason: "larger than 1 MiB; configure MESSAGING_ATTACHMENT_MAX_MIB" },
      ]),
    )
  } finally {
    vi.unstubAllEnvs()
  }
})

it("hears a recording up to 2 GiB and skips a larger one before reading it", async () => {
  const f = setUp()
  const recording = join(f.folder, "long.mp3")
  writeFileSync(recording, "")
  truncateSync(recording, 2 * 1024 ** 3 + 1)
  const hear = vi.fn<Hear>(async () => ({ model: "parakeet-v3", seconds: 1, pieces: [] }))
  const answer = await f.run(["import", f.folder, ...ACCOUNT, "--transcribe"], {}, hear)
  expect(answer.skipped).toEqual([{ path: "long.mp3", reason: "larger than 2 GiB" }])
  expect(hear).not.toHaveBeenCalled()
})

it("skips a known export with the command that reads it, and keeps WhatsApp and other CSVs as documents", async () => {
  const f = setUp()
  const exports = join(f.folder, "exports")
  mkdirSync(join(exports, "linkedin"), { recursive: true })
  const account = {
    about: "Here is the data you requested.",
    personal_information: { user_id: 1001, first_name: "Mira" },
    chats: { about: "This page lists all chats from this export.", list: [{ name: "Ivo Tamm", messages: [] }] },
  }
  writeFileSync(join(exports, "result.json"), JSON.stringify(account, null, 1))
  const chat = { name: "Ivo Tamm", type: "personal_chat", id: 4401, messages: [{ id: 1, type: "message" }] }
  writeFileSync(join(exports, "chat.json"), `﻿${JSON.stringify(chat, null, 1)}`)
  writeFileSync(
    join(exports, "envelope.json"),
    JSON.stringify({ schema_version: 1, source: { provider: "import", account: "x" }, records: [] }),
  )
  writeFileSync(join(exports, "team.ics"), "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n")
  writeFileSync(join(exports, "mira.vcf"), "BEGIN:VCARD\nVERSION:3.0\nFN:Mira Kask\nEND:VCARD\n")
  writeFileSync(
    join(exports, "linkedin", "Connections.csv"),
    'Notes:\n"When exporting your connection data, you may notice that some of the email addresses are missing."\n\n' +
      "First Name,Last Name,URL,Email Address,Company,Position,Connected On\n" +
      "Mira,Kask,https://www.linkedin.com/in/mira-kask,mira@acme-test.org,Acme,Buyer,01 Dec 2026\n",
  )
  writeFileSync(join(exports, "linkedin", "Invitations.csv"), "From,To,Sent At,Message\nMira Kask,Ivo Tamm,x,Hello\n")
  writeFileSync(join(exports, "WhatsApp Chat with Ivo.txt"), "[1/12/26, 09:00:00] Ivo Tamm: The crane is due Friday.\n")
  writeFileSync(join(exports, "app.json"), JSON.stringify({ settings: { chats: { about: "x", list: [] } } }))
  writeFileSync(join(exports, "minutes.csv"), "Notes: board meeting\nTopic,Owner\nBudget,Mira Kask\n")

  const answer = await f.run(["import", exports, ...ACCOUNT, "--dry-run"])
  expect(answer).toMatchObject({ created: 3, files: 3 })
  const hint = (name: string) => (answer.skipped as { path: string; reason: string }[]).find((one) => one.path === name)
  expect(hint("result.json")?.reason).toMatch(
    /^a Telegram Desktop export: tg <profile> import '?.*[\\/]result\.json'?$/,
  )
  expect(hint("chat.json")?.reason).toMatch(/^a Telegram Desktop export: tg <profile> import '?.*[\\/]chat\.json'?$/)
  expect(hint("envelope.json")?.reason).toContain("a records file is imported on its own")
  expect(hint("team.ics")?.reason).toMatch(
    /^a calendar: wcat records import '?.*[\\/]team\.ics'? --account import:<name>$/,
  )
  expect(hint("mira.vcf")?.reason).toMatch(
    /^contacts: wcat records import '?.*[\\/]mira\.vcf'? --account import:<name>$/,
  )
  expect(hint("linkedin/Connections.csv")?.reason).toMatch(
    /^LinkedIn connections: wcat records import '?.*[\\/]linkedin'? --account import:linkedin$/,
  )
  expect(hint("app.json")?.reason).toContain("a records file is imported on its own")
  expect(answer.skipped).toHaveLength(7)
})

// A Windows path holds backslashes, so the hint quotes it there and not on Linux or macOS.
const shellWord = (path: string) => (/^[\w@%+=:,./-]+$/.test(path) ? path : `'${path}'`)

it("skips a Telegram export or LinkedIn connections given alone instead of refusing them", async () => {
  const f = setUp()
  mkdirSync(join(f.dir, "Telegram Desktop"))
  const result = join(f.dir, "Telegram Desktop", "result.json")
  writeFileSync(result, JSON.stringify({ type: "saved_messages", id: 77, messages: [] }))
  const alone = await f.run(["import", result, ...ACCOUNT])
  expect(alone).toMatchObject({ created: 0, errors: [], files: 0 })
  expect(alone.skipped).toEqual([
    { path: "result.json", reason: `a Telegram Desktop export: tg <profile> import '${realpathSync.native(result)}'` },
  ])

  const connections = join(f.dir, "Connections.csv")
  writeFileSync(connections, "Notes:\nx\n\nFirst Name,Last Name,URL\nIvo,Tamm,https://www.linkedin.com/in/ivo\n")
  expect((await f.run(["import", connections, ...ACCOUNT])).skipped).toEqual([
    {
      path: "Connections.csv",
      reason: `LinkedIn connections: wcat records import ${shellWord(realpathSync.native(connections))} --account import:linkedin`,
    },
  ])

  const streams = captureStreams()
  await programFor({ streams, env: f.env })
    .exitOverride()
    .parseAsync(["import", result, ...ACCOUNT], { from: "user" })
  expect(streams.stdout.join("")).toContain("skipped result.json: a Telegram Desktop export: tg <profile> import '")
})

it("ties a company's folder to it with --subject: the owner's profile lists it with its path, once", async () => {
  const f = setUp()
  const store = await openStore({ env: f.env })
  const northwind = await store.knowledge.addOrganization({ kind: "company", name: "Northwind Test", scope: "work" })
  await store.knowledge.setOwnOrganization(northwind.ref, true)
  await store.close()

  expect(await f.run(["import", f.folder, ...ACCOUNT, "--subject", northwind.ref, "--dry-run"])).toMatchObject({
    dry_run: true,
    subject: northwind.ref,
  })
  const first = await f.run(["import", f.folder, ...ACCOUNT, "--subject", northwind.ref])
  expect(first).toMatchObject({ created: 2, subject: northwind.ref })
  await f.run(["import", f.folder, ...ACCOUNT, "--subject", northwind.ref])

  const after = await openStore({ env: f.env })
  try {
    const profile = await after.knowledge.ownerProfile()
    expect(profile.folders).toEqual([])
    expect(profile.companies).toEqual([
      expect.objectContaining({
        ref: northwind.ref,
        folders: [expect.objectContaining({ source: "import:my-notes", path: f.folder, documents: 2 })],
      }),
    ])
    const account = (await after.accounts.storedAccounts()).find(({ account }) => account === "my-notes")
    expect(account).toMatchObject({ scope: "work" })
    expect(await after.notes.links({ from: `folder:${account?.id}` })).toEqual([
      expect.objectContaining({ to: northwind.ref, kind: "about", role: "profile", confirmed: true }),
    ])
  } finally {
    await after.close()
  }
})

it("ties a folder about the owner to the owner, and keeps the account's scope", async () => {
  const f = setUp()
  const store = await openStore({ env: f.env })
  const me = (await store.knowledge.ownerProfile()).person.ref
  await store.close()
  await f.run(["import", f.folder, ...ACCOUNT, "--subject", me])
  const after = await openStore({ env: f.env })
  try {
    expect((await after.knowledge.ownerProfile()).folders).toEqual([
      expect.objectContaining({ source: "import:my-notes", path: f.folder, documents: 2 }),
    ])
    expect((await after.accounts.storedAccounts()).find(({ account }) => account === "my-notes")).toMatchObject({
      scope: "personal",
    })
  } finally {
    await after.close()
  }
})

it("records an agent's --subject as a proposal, which no profile shows and which moves no account", async () => {
  const f = setUp()
  const store = await openStore({ env: f.env })
  const northwind = await store.knowledge.addOrganization({ kind: "company", name: "Northwind Test" })
  await store.knowledge.setOwnOrganization(northwind.ref, true)
  await store.close()
  await f.run(["import", f.folder, ...ACCOUNT, "--subject", northwind.ref], { AI_AGENT: "codex" })
  const after = await openStore({ env: f.env })
  try {
    expect((await after.knowledge.ownerProfile()).companies).toEqual([expect.objectContaining({ folders: [] })])
    const account = (await after.accounts.storedAccounts()).find(({ account }) => account === "my-notes")
    expect(account).toMatchObject({ scope: "personal" })
    expect(await after.notes.links({ from: `folder:${account?.id}` })).toEqual([
      expect.objectContaining({ to: northwind.ref, role: "profile", confirmed: false }),
    ])
  } finally {
    await after.close()
  }
})

it("refuses --subject on a records file, and a subject that is no person or organization of the store", async () => {
  const f = setUp()
  const records = join(f.dir, "people.jsonl")
  writeFileSync(records, "")
  await expect(f.run(["import", records, ...ACCOUNT, "--subject", "person:me"])).rejects.toMatchObject({
    code: "validation_error",
  })
  await expect(f.run(["import", f.folder, ...ACCOUNT, "--subject", "organization:999"])).rejects.toMatchObject({
    code: "not_found",
  })
  await expect(f.run(["import", f.folder, ...ACCOUNT, "--subject", "project:1"])).rejects.toMatchObject({
    code: "validation_error",
  })
  await expect(
    f.run(["import", join(f.folder, "notes.txt"), ...ACCOUNT, "--subject", "person:me"]),
  ).rejects.toMatchObject({ code: "validation_error" })
  await expect(
    f.run(["import", f.folder, "--account", "phone:office-pbx", "--subject", "person:me"]),
  ).rejects.toMatchObject({ code: "validation_error" })
  expect(await f.record(idOfPath("notes.txt"))).toBeUndefined()
})

it("confirms the folder an agent proposed once the owner imports it himself", async () => {
  const f = setUp()
  const store = await openStore({ env: f.env })
  const northwind = await store.knowledge.addOrganization({ kind: "company", name: "Northwind Test" })
  await store.knowledge.setOwnOrganization(northwind.ref, true)
  await store.close()
  await f.run(["import", f.folder, ...ACCOUNT, "--subject", northwind.ref], { AI_AGENT: "codex" })
  await f.run(["import", f.folder, ...ACCOUNT, "--subject", northwind.ref])
  const after = await openStore({ env: f.env })
  try {
    expect((await after.knowledge.ownerProfile()).companies).toEqual([
      expect.objectContaining({ folders: [expect.objectContaining({ path: f.folder })] }),
    ])
    const account = (await after.accounts.storedAccounts()).find(({ account }) => account === "my-notes")
    expect(await after.notes.links({ from: `folder:${account?.id}` })).toEqual([
      expect.objectContaining({ to: northwind.ref, role: "profile", confirmed: true }),
    ])
  } finally {
    await after.close()
  }
})
