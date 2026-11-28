import type { Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import type { Missing } from "@wirecat/cli-base/standards"
import { LOCAL_READ, noteHitItem } from "@wirecat/cli-core/cli"
import { searchNotesOf } from "@wirecat/cli-core/services"
import { type Command, InvalidArgumentError } from "commander"
import { answers, listAnswer, withStore } from "./answer.js"
import { APP } from "./app.js"
import { searchText } from "./notes/search.js"
import { positive } from "./options.js"
import { OWN_NOTES } from "./store/group.js"

const meaningMissed = (why: string | undefined, exact = false): Missing[] =>
  why === undefined || exact ? [] : [{ field: "found_by", why }]

const notesAnswer = (
  found: Awaited<ReturnType<typeof searchNotesOf>>,
  limit: number,
  page: number,
  args: Record<string, unknown> = {},
) =>
  listAnswer("search notes", {
    items: found.items.map(noteHitItem),
    limit,
    has_more: found.hasMore && found.nextOffset !== undefined,
    page,
    ...(found.total ? { total: found.total } : {}),
    args,
    missing: meaningMissed(found.meaning_skipped, args.exact === true),
  })

interface NotesQuery {
  limit: number
  page: number
  filter?: string
  source?: string
  exact?: boolean
  timezone?: string
}

/** `files search notes`: the notes in the store, by words and, with the local model, by meaning. */
export const searchCommand = (program: Command, streams: Streams, env: NodeJS.ProcessEnv): void => {
  const { print } = answers(program, streams, env)
  const group = program.command("search").description("search the notes in the local store")
  annotate(group.command("notes"), { effects: LOCAL_READ, output: { entity: "note", view: "hit" } })
    .description("native notes by words and, with the local model, meaning")
    .argument("<query...>", "words, phrases, Boolean operators and field queries")
    .addHelpText(
      "after",
      "\nsource:internal keeps the notes you wrote with notes add, source:file the notes from a folder — 'budget source:internal'." +
        "\n--source notes:<folder id> is different: it chooses which notes accounts are read." +
        "\nFields in the query or in --filter (tag:, date:) hold for every hit, found by words or by meaning; a query of" +
        "\nfields alone lists the matching notes, newest first — 'budget tag:work', 'date:today'." +
        "\n--json: each note's reference is ref (note: or document:).",
    )
    .option(
      "--limit <n>",
      "most results, at most 100",
      (value: string) => {
        const limit = positive(value)
        if (limit > 100) throw new InvalidArgumentError("at most 100")
        return limit
      },
      20,
    )
    .option("--page <n>", "which page, from 1", positive, 1)
    .option("--exact", "words as written; skip meaning search")
    .option("--timezone <zone>", "IANA timezone for calendar date boundaries")
    .option("--filter <query>", "another query every note must match")
    .option(
      "--source <accounts>",
      "only these notes accounts, separated by commas: notes:internal for the notes you wrote, notes:<folder id> " +
        "as a hit shows it, or notes",
    )
    .action(async (words: string[], options: NotesQuery) => {
      const text = words.join(" ")
      const answer = await withStore(env, (store) =>
        searchNotesOf(store, OWN_NOTES, text, {
          limit: options.limit,
          offset: (options.page - 1) * options.limit,
          env,
          app: APP,
          ...(options.filter === undefined ? {} : { filter: options.filter }),
          ...(options.source === undefined ? {} : { accounts: options.source }),
          ...(options.exact ? { exact: true } : {}),
          ...(options.timezone === undefined ? {} : { timezone: options.timezone }),
        }),
      )
      if (answer.meaning_skipped && options.exact !== true)
        streams.diagnostic(`Searched by words only: ${answer.meaning_skipped}\n`)
      for (const { source, reason } of answer.skipped) streams.diagnostic(`${source} not searched: ${reason}\n`)
      const { limit, page, ...rest } = options
      print(true, notesAnswer(answer, limit, page, { query: text, ...rest }), searchText(answer, (page - 1) * limit))
    })
}
