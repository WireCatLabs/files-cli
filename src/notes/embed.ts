import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { isCliError, type KeyringStore } from "@wirecat/cli-base"
import {
  chosenTextModel,
  embedNotes as embedNoteChunksOf,
  type MessageStore,
  sharedModelsDirectory,
  textModels,
} from "@wirecat/cli-core"
import { APP } from "../app.js"

/** About three chunks a second with e5-small on this laptop (2026-10-06): a run stays near three minutes, under a five-minute timer, and the next resumes. */
const EMBED_PER_RUN = 600

/** The model EMBED_PER_RUN was measured with; no longer the default, so it is named here. */
const MEASURED_WITH = "e5-small"

/** A model of unknown speed is taken to be as slow as EmbeddingGemma, so a timer run still ends in time. */
const SLOWEST_KNOWN = 2

/** The run's bound for the chosen model: a slower model embeds fewer chunks in the same three minutes. */
const embedPerRun = (env: NodeJS.ProcessEnv = process.env): number => {
  const models = textModels(env)
  const speed = (id: string) => models.find((model) => model.id === id)?.chunksPerSecond ?? SLOWEST_KNOWN
  const ratio = speed(chosenTextModel(env).id) / speed(MEASURED_WITH)
  return Math.max(8, Math.min(EMBED_PER_RUN, Math.round(EMBED_PER_RUN * ratio)))
}

/** The model the error names, and the exact command that downloads it. */
const missingModel = (error: unknown, env: NodeJS.ProcessEnv | undefined): string => {
  const named = isCliError(error) ? error.details.model : undefined
  const id = typeof named === "string" ? named : chosenTextModel(env).id
  return `the ${id} model is not downloaded — wcat models download ${id}`
}

/** Whether the chosen text model is downloaded; an unreadable model choice counts as missing, and doctor names it. */
export const searchModelPresent = (env: NodeJS.ProcessEnv): boolean => {
  try {
    const path = join(sharedModelsDirectory("text", env), chosenTextModel(env).id)
    return existsSync(path) && readdirSync(path).length > 0
  } catch {
    return false
  }
}

const isMissingModel = (error: unknown): boolean => isCliError(error) && error.details.reason === "model.not-downloaded"

/** What the owner's enrichment sent before the chunks were embedded; absent when enrichment is off. */
export interface EnrichmentReport {
  status: "done" | "stopped" | "failed"
  provider?: string
  model?: string
  /** Records sent to the provider this run; `enriched` came back, `failed` stay for the next sync. */
  sent: number
  enriched: number
  failed: number
  /** Records still without an enrichment of their current text. */
  left: number
  inputTokens: number
  outputTokens: number
  /** `null` when the model has no known price. */
  costUsd: number | null
  reason?: string
  /** `reason` as an id from cli-core's ENRICHMENT_REASON_IDS, for a window to word it. */
  reasonId?: string
}

export interface NoteChunksEmbedded {
  chunks: number
  /** Chunks left for the next run, when the run's bound stopped it. */
  left: boolean
  /** Why nothing was embedded, when nothing could be. */
  notEmbedded?: string
  enrichment?: EnrichmentReport
}

type Enriched = Awaited<ReturnType<typeof embedNoteChunksOf>>["enrichment"]

const reportOf = (run: Enriched): EnrichmentReport | undefined => {
  if (run === undefined) return undefined
  if (!("provider" in run))
    return {
      status: "failed",
      sent: 0,
      enriched: 0,
      failed: 0,
      left: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      reason: run.reason,
      reasonId: run.reason_id,
    }
  return {
    status: run.status,
    provider: run.provider,
    model: run.model,
    sent: run.enriched + run.failed,
    enriched: run.enriched,
    failed: run.failed,
    left: run.left,
    inputTokens: run.usage.input,
    outputTokens: run.usage.output,
    costUsd: run.cost_usd,
    ...(run.reason === undefined ? {} : { reason: run.reason }),
    ...(run.reason_id === undefined ? {} : { reasonId: run.reason_id }),
  }
}

/**
 * Embeds the notes' chunks that have no vector yet, for search by meaning. Bounded like mail, so a
 * timer run stays short and the next continues. A missing model is reported, never downloaded.
 */
export const embedNoteChunks = async (
  store: MessageStore,
  {
    embed = true,
    env,
    maxChunks = embedPerRun(env),
    keyring,
    deadline,
    signal,
  }: {
    maxChunks?: number
    embed?: boolean
    env?: NodeJS.ProcessEnv
    keyring?: KeyringStore
  } & Pick<NonNullable<Parameters<typeof embedNoteChunksOf>[1]>, "deadline" | "signal"> = {},
): Promise<NoteChunksEmbedded> => {
  if (!embed) return { chunks: 0, left: true, notEmbedded: "embedding is off" }
  try {
    const done = await embedNoteChunksOf(store, {
      maxChunks,
      command: APP.command,
      app: APP,
      ...(env === undefined ? {} : { env }),
      ...(keyring ? { keyring } : {}),
      ...(deadline ? { deadline } : {}),
      ...(signal ? { signal } : {}),
    })
    const enrichment = reportOf(done.enrichment)
    return { chunks: done.embedded, left: done.left, ...(enrichment ? { enrichment } : {}) }
  } catch (error) {
    if (!isMissingModel(error)) throw error
    const enrichment = isCliError(error) ? reportOf(error.details.enrichment as Enriched) : undefined
    return {
      chunks: 0,
      left: true,
      notEmbedded: missingModel(error, env),
      ...(enrichment ? { enrichment } : {}),
    }
  }
}
