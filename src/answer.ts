import type { Streams } from "@wirecat/cli-base"
import { type Body, itemOf, type ListInput, listOf, outputFor, renderAnswer, rootOf } from "@wirecat/cli-core/cli"
import { type MessageStore, openStore } from "@wirecat/cli-core/store"
import type { Command } from "commander"
import { STORE_CLIENT } from "./app.js"
import { decisionPolicy } from "./config.js"
import { snakeKeys } from "./output.js"

export const itemAnswer = <T>(value: T, extra?: Parameters<typeof itemOf>[1]) => itemOf(snakeKeys(value), extra)

/**
 * A list. One that takes neither `--cursor` nor `--page` shows more only by a higher `--limit`, so it names no
 * next page and no `page.next` step: both would point at a flag the command does not have.
 */
export const listAnswer = <T>(command: string, input: ListInput<T>) => {
  const body = listOf(command, { ...input, items: snakeKeys(input.items) as unknown[] })
  if (input.cursor !== undefined || input.page !== undefined) return body
  if (body.page.mode === "page") delete body.page.next_page
  const next = body.next?.filter(({ step }) => step !== "page.next") ?? []
  if (next.length > 0) body.next = next
  else delete body.next
  return body
}

export const wholeList = (command: string, items: unknown[]) =>
  listAnswer(command, { items, limit: Math.max(1, items.length), has_more: false })

export const openFilesStore = (env: NodeJS.ProcessEnv): Promise<MessageStore> =>
  openStore({ env, ...STORE_CLIENT, decisions: decisionPolicy(env) })

export const withStore = async <T>(env: NodeJS.ProcessEnv, work: (store: MessageStore) => Promise<T>): Promise<T> => {
  const store = await openFilesStore(env)
  try {
    return await work(store)
  } finally {
    await store.close()
  }
}

const running = new WeakMap<Command, Command>()

/**
 * The builders' root remembers the command that runs, so an answer is drawn for that command's own flags. The hook
 * sits on each group: the groups are moved under cli-core's program before they run.
 */
export const trackAnswers = (root: Command): void => {
  for (const group of root.commands)
    group.hook("preAction", (_group, leaf) => {
      running.set(root, leaf)
    })
}

/**
 * Prints answers through cli-core's renderer: the whole envelope for `--json`, one line per item for `--compact`,
 * otherwise `text`. The output flags are the program's own, so `json` is not read here.
 */
export const answers = (program: Command, _streams: Streams, env: NodeJS.ProcessEnv) => {
  const print = (_json: boolean | undefined, body: Body, text?: string): void => {
    const leaf = running.get(program) ?? rootOf(program)
    const output = outputFor(leaf)
    renderAnswer(leaf, output, body, text === undefined ? undefined : () => `${text}\n`)
  }
  return {
    print,
    run: async (json: boolean | undefined, work: (store: MessageStore) => Promise<Body>) =>
      print(json, await withStore(env, work)),
  }
}
