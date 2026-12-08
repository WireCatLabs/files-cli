import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams, memoryKeyring } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import { expect, it, vi } from "vitest"
import { envelopeOf } from "../testing/answer.js"
import { runModels } from "../testing/models.js"
import { programFor } from "../testing/program.js"
import type { SpeechSeams } from "./audio.js"
import { idOfPath } from "./external-id.js"

const INVENTED_KEY = "invented-speech-key-for-tests"
const SERVICE = "https://speech.example.com"

const setUp = ({ answers = [], detector = true }: { answers?: number[]; detector?: boolean } = {}) => {
  const root = mkdtempSync(join(tmpdir(), "files-speech-"))
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: root,
    MESSAGING_STORE: join(root, "m.db"),
    WCFILES_CONFIG_DIR: join(root, "config"),
    WCFILES_STATE_DIR: join(root, "state"),
    WCFILES_NO_UPDATE_CHECK: "1",
    WIRECAT_CONFIG_DIR: join(root, "wirecat"),
  }
  const folder = join(root, "recordings")
  mkdirSync(folder)
  writeFileSync(join(folder, "call.wav"), Buffer.from("synthetic recording"))
  const keyring = memoryKeyring()
  const sent: { url: string; authorization: string | undefined }[] = []
  const speech: SpeechSeams = {
    fetch: vi.fn(async (url: string, init: RequestInit) => {
      sent.push({ url, authorization: new Headers(init.headers).get("authorization") ?? undefined })
      const status = answers.shift() ?? 200
      return status === 200
        ? Response.json({ text: "The crane is due Friday." })
        : Response.json({ error: { code: "invalid_api_key" } }, { status })
    }),
    ...(detector ? { cutter: () => ({ cut: () => [{ start: 0.5, end: 2.5 }], free: () => {} }) } : {}),
    ffmpeg: async () => [{ samples: new Float32Array(16_000 * 3), rate: 16_000 }],
  }
  const run = async (args: string[]) => {
    const streams = captureStreams()
    await programFor({ streams, env, keyring, speech }).parseAsync([...args, "--json"], { from: "user" })
    return {
      item: envelopeOf(streams.stdout.join("")).item as Record<string, unknown>,
      err: streams.stderr.join(""),
      all: streams.stdout.join("") + streams.stderr.join(""),
    }
  }
  const owner = (args: string[], stdin?: string) =>
    runModels(args, { env, keyring, ...(stdin === undefined ? {} : { stdin }) })
  const record = async (name = "call.wav") => {
    const store = await openStore({ env })
    try {
      return await store.records.get({
        provider: "import",
        account: "voice",
        type: "document",
        externalId: idOfPath(name),
      })
    } finally {
      await store.close()
    }
  }
  return { folder, run, owner, record, sent }
}

const IMPORT = (folder: string) => ["import", folder, "--account", "import:voice", "--transcribe"]

it("sends the audio to the service the shared speech setting chose, says where first, and keeps the transcript", async () => {
  const f = setUp()
  await f.owner(["models", "speech", "set", "openai", "--base-url", `${SERVICE}/v1`])
  await f.owner(["models", "ai", "keys", "set", SERVICE], INVENTED_KEY)

  const preview = await f.run([...IMPORT(f.folder), "--dry-run"])
  expect(preview.item.skipped).toEqual([{ path: "call.wav", reason: expect.stringContaining("dry run") }])
  expect(f.sent).toEqual([])

  const done = await f.run(IMPORT(f.folder))

  expect(done.item).toMatchObject({ created: 1 })
  expect(f.sent).toEqual([{ url: `${SERVICE}/v1/audio/transcriptions`, authorization: `Bearer ${INVENTED_KEY}` }])
  expect(done.err).toContain("the recordings' audio leaves this computer: it goes to speech.example.com")
  expect(done.all).not.toContain(INVENTED_KEY)
  expect((await f.record())?.fields).toMatchObject({
    text: "[00:00] The crane is due Friday.",
    metadata: { format: "audio", audio: { engine: "speech.example.com", model: "gpt-transcribe", pieces: 1 } },
  })
})

it("refuses --offline when the shared speech setting sends recordings to a service, and names the way back", async () => {
  const f = setUp()
  await f.owner(["models", "speech", "set", "openai", "--base-url", `${SERVICE}/v1`])
  await f.owner(["models", "ai", "keys", "set", SERVICE], INVENTED_KEY)

  await expect(f.run([...IMPORT(f.folder), "--offline"])).rejects.toMatchObject({
    code: "permission_error",
    message: expect.stringContaining("`wcat models speech set local`"),
    details: expect.objectContaining({ reason: "offline.refused" }),
  })
  expect(f.sent).toEqual([])
  expect(await f.record()).toBeUndefined()
})

it("keeps the recordings heard before a refused key stops the run, and leaves the rest for the next import", async () => {
  const f = setUp({ answers: [200, 401] })
  writeFileSync(join(f.folder, "later.wav"), Buffer.from("another synthetic recording"))
  await f.owner(["models", "speech", "set", "openai", "--base-url", `${SERVICE}/v1`])
  await f.owner(["models", "ai", "keys", "set", SERVICE], INVENTED_KEY)

  const done = await f.run(IMPORT(f.folder))

  expect(done.item).toMatchObject({ created: 1 })
  expect(done.item.skipped).toEqual([
    { path: "later.wav", reason: expect.stringContaining(`not heard: speech.example.com (gpt-transcribe) refused`) },
  ])
  expect(await f.record("call.wav")).toBeDefined()
  expect(await f.record("later.wav")).toBeUndefined()
})

it("names a command that exists when the voice detector is missing, and sends nothing", async () => {
  const f = setUp({ detector: false })
  await f.owner(["models", "speech", "set", "openai", "--base-url", `${SERVICE}/v1`])
  await f.owner(["models", "ai", "keys", "set", SERVICE], INVENTED_KEY)

  await expect(f.run(IMPORT(f.folder))).rejects.toMatchObject({
    message: expect.stringContaining("`tg models download parakeet-v3`"),
    details: expect.objectContaining({ reason: "model.not-downloaded" }),
  })
  expect(f.sent).toEqual([])
})

it("says in --transcribe's help that a chosen service receives the audio", () => {
  const help = programFor()
    .commands.find((command) => command.name() === "import")
    ?.helpInformation()
  expect(help?.replace(/\s+/g, " ")).toContain("(wcat models speech set openai), send their audio to that service")
})
