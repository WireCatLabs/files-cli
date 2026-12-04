import { CliError, isCliError, type KeyringStore } from "@wirecat/cli-base"
import {
  DEFAULT_ORDER,
  decodeAudio,
  installedBytes,
  isInstalled,
  type MessageStore,
  megabytes,
  modelsDirectory,
  recognizeLocalPieces,
  runFfmpeg,
  sharedTranscribeEngine,
  speechModel,
  type TimedText,
  type TranscriptionEngine,
  type TranscriptionEngineDeps,
  transcriptionEngine,
} from "@wirecat/cli-core"
import { IDENTITY } from "../identity.js"
import { idOfPath } from "./external-id.js"
import { type FoundFile, type ReadDocument, readBytes, sha256Of, titleOfName, unreadable } from "./files.js"

export const AUDIO_EXTENSIONS = new Set([".wav", ".mp3", ".m4a", ".ogg", ".oga", ".opus", ".flac", ".aac", ".webm"])

/** An hour of WAV at 16 kHz is about 115 MB; cli-core's decoder stops at an hour anyway. */
const AUDIO_BYTES = 2 * 1024 ** 3

export interface Heard {
  pieces: TimedText[]
  /** The speech model that heard it. */
  model: string
  /** The service that heard it, `openai` or a compatible service's host; absent for the local model. */
  engine?: string
  seconds: number
}

/** How a recording becomes text; a test hands in its own, so no model is ever run there. */
export type Hear = (bytes: Uint8Array, env: NodeJS.ProcessEnv) => Promise<Heard>

/** Parakeet first: it hears 25 languages. */
const MODEL = DEFAULT_ORDER[0] ?? "parakeet-v3"

/** The model on this computer, never a service: a model that is not downloaded is refused, never fetched. */
export const hearLocally: Hear = async (bytes, env) => {
  const model = speechModel(MODEL)
  const directory = modelsDirectory(env)
  if (!isInstalled(model, directory))
    throw new CliError(
      "not_found",
      `the speech model ${MODEL} is not on this computer; a WireCat CLI that transcribes downloads it once, such as ` +
        `\`tg models download ${MODEL}\` (${megabytes(installedBytes(model))})`,
      { reason: "model.not-downloaded", model: MODEL },
    )
  const pcm = await decodeAudio(bytes, runFfmpeg)
  const pieces = await recognizeLocalPieces(MODEL, pcm, { env, directory })
  return { pieces, model: MODEL, seconds: pcm.samples.length / pcm.rate }
}

/** A test's network, voice detector and decoder in place of the real ones. */
export interface SpeechSeams {
  fetch?: TranscriptionEngineDeps["fetch"]
  cutter?: TranscriptionEngineDeps["cutter"]
  ffmpeg?: typeof runFfmpeg
}

/** Failures that stop the import: every other recording would fail the same way. */
const STOPS_RUN = new WeakSet<object>()

const stopping = (error: unknown): never => {
  if (error instanceof Error) STOPS_RUN.add(error)
  throw error
}

const isMissingModel = (error: unknown) => isCliError(error) && error.details.reason === "model.not-downloaded"

/** cli-core names `files models download`, which files does not have: the model comes from a CLI that transcribes. */
const detectorMissing = () =>
  new CliError(
    "not_found",
    "the voice detector that finds the speech before it goes to the service is not on this computer; it comes " +
      `with any local speech model, which a WireCat CLI that transcribes downloads once, such as ` +
      `\`tg models download ${MODEL}\``,
    { reason: "model.not-downloaded", model: "silero_vad" },
  )

const hearWith =
  (engine: TranscriptionEngine, rerun: string, ffmpeg: typeof runFfmpeg): Hear =>
  async (bytes) => {
    const pcm = await decodeAudio(bytes, ffmpeg)
    let pieces: TimedText[]
    try {
      pieces = await engine.recognize(pcm)
    } catch (error) {
      if (isMissingModel(error)) return stopping(detectorMissing())
      const failed = engine.failure(error, rerun)
      if (!failed || !isCliError(error)) throw error
      const told = new CliError(error.code, failed.message, { ...error.details, reason: failed.reason })
      throw failed.stopsRun ? stopping(told) : told
    }
    const { engine: service, model } = engine.recognition
    return { pieces, model, engine: service, seconds: pcm.samples.length / pcm.rate }
  }

/**
 * The engine `wcat models speech set` chose for every WireCat tool: the local model when unset. files keeps no
 * profiles, so nothing overrides it here. Chosen at the first recording heard, so a dry run or a folder without
 * recordings never needs a key.
 */
export const hearShared = (given: {
  keyring: KeyringStore | undefined
  offline: boolean
  /** Shown once, before the first audio leaves the computer. */
  notify: (line: string) => void
  /** The command's words that import this folder again, for a failure's fix. */
  rerun: string
  speech?: SpeechSeams | undefined
}): Hear => {
  let chosen: Promise<Hear> | undefined
  const choose = async (env: NodeJS.ProcessEnv): Promise<Hear> => {
    if ((await sharedTranscribeEngine(env)) === "local") return hearLocally
    if (given.offline)
      throw new CliError(
        "permission_error",
        "--offline keeps files from connecting, and the shared speech setting sends recordings to a transcription " +
          "service (`wcat models speech show`); leave out --offline, or transcribe on this computer: " +
          "`wcat models speech set local`",
        { reason: "offline.refused" },
      )
    const { fetch, cutter, ffmpeg = runFfmpeg } = given.speech ?? {}
    const engine = await transcriptionEngine({
      app: IDENTITY,
      profile: undefined,
      env,
      keyring: given.keyring,
      configured: {},
      model: MODEL,
      notify: given.notify,
      ...(fetch ? { fetch } : {}),
      ...(cutter ? { cutter } : {}),
    }).catch((error: unknown) => {
      throw isMissingModel(error) ? detectorMissing() : error
    })
    return hearWith(engine, given.rerun, ffmpeg)
  }
  return async (bytes, env) => {
    chosen ??= choose(env).catch(stopping)
    return (await chosen)(bytes, env)
  }
}

const stampOf = (seconds: number) => {
  const whole = Math.floor(seconds)
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor((whole % 3600) / 60), whole % 60]
  const two = (n: number) => String(n).padStart(2, "0")
  return h ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`
}

/** One line per piece the voice detector cut, with where it starts, so a passage found in search can be played. */
export const timedText = (pieces: readonly TimedText[]) =>
  pieces
    .filter((piece) => piece.text.trim())
    .map((piece) => `[${stampOf(piece.start)}] ${piece.text.trim()}`)
    .join("\n")

/** What a recording became, or why it was not heard. */
export type Hearing = ReadDocument | { refused: string }

/**
 * Hears every recording before the import writes anything: a dry run holds the store for its length, and a model
 * that is missing stops the import before any record is written. A recording whose bytes match the hash its
 * document keeps is not heard again; its stored text is sent unchanged, so a stopped run resumes where it stopped.
 */
export const hearAll = async (
  store: Pick<MessageStore, "records">,
  files: readonly FoundFile[],
  {
    provider,
    account,
    type,
    transcribe,
    dryRun,
    hear,
    env,
  }: {
    provider: string
    account: string
    type: string
    transcribe: boolean
    dryRun: boolean
    hear: Hear
    env: NodeJS.ProcessEnv
  },
): Promise<Map<string, Hearing>> => {
  const heard = new Map<string, Hearing>()
  let heardNow = 0
  let stopped: string | undefined
  for (const file of files) {
    if (!AUDIO_EXTENSIONS.has(file.extension)) continue
    if (!transcribe) {
      heard.set(file.path, { refused: "a recording: add --transcribe to hear it" })
      continue
    }
    if (file.stat.size > AUDIO_BYTES) {
      heard.set(file.path, { refused: `larger than ${AUDIO_BYTES / 1024 ** 3} GiB` })
      continue
    }
    const bytes = await readBytes(file.path).catch((error: unknown) => unreadable(error))
    if (typeof bytes === "string") {
      heard.set(file.path, { refused: bytes })
      continue
    }
    const sha256 = sha256Of(bytes)
    const stored = await store.records.get({ provider, account, type, externalId: idOfPath(file.relative) })
    const fields = stored?.deletedAt === null ? (stored.fields as Partial<ReadDocument>) : undefined
    const kept = (fields?.metadata as { sha256?: unknown } | undefined)?.sha256
    if (fields && kept === sha256 && typeof fields.text === "string" && typeof fields.title === "string") {
      heard.set(file.path, { title: fields.title, text: fields.text, metadata: fields.metadata ?? {} })
      continue
    }
    if (dryRun) {
      heard.set(file.path, { refused: "a dry run does not transcribe; the import hears it" })
      continue
    }
    if (stopped) {
      heard.set(file.path, { refused: `not heard: ${stopped}` })
      continue
    }
    let result: Heard
    try {
      result = await hear(bytes, env)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      // Every other recording would fail the same way. Before any was heard, nothing is written; after, what was heard
      // (and paid for, with a service) is kept and the rest wait for the next import.
      if ((error instanceof Error && STOPS_RUN.has(error)) || isMissingModel(error)) {
        if (heardNow === 0) throw error
        stopped = message
        heard.set(file.path, { refused: `not heard: ${stopped}` })
        continue
      }
      heard.set(file.path, { refused: `could not be heard: ${message}` })
      continue
    }
    heardNow++
    const { pieces, model, engine, seconds } = result
    const text = timedText(pieces)
    if (!text) {
      heard.set(file.path, { refused: "no speech was heard in it" })
      continue
    }
    heard.set(file.path, {
      title: titleOfName(file.relative),
      text,
      metadata: {
        format: "audio",
        sha256,
        audio: { seconds: Math.round(seconds * 10) / 10, model, ...(engine ? { engine } : {}), pieces: pieces.length },
      },
    })
  }
  return heard
}
