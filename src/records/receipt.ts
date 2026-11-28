import type { IngestError, TablePlace } from "@wirecat/cli-core"
import { placeText, type Receipt } from "./input.js"

/** The review kinds of what the import proposed, as `wcat review kind:` takes them: each ref's prefix. */
const kindsOf = (proposed: readonly string[]) => [...new Set(proposed.map((ref) => ref.slice(0, ref.indexOf(":"))))]

/** The envelope's root is `/`: an empty JSON pointer would break the answer's issue shape. */
const pointerOf = (pointer: string) => pointer || "/"

const refusedLine = (one: IngestError & { place?: TablePlace }) =>
  `refused ${one.place ? placeText(one.place) : pointerOf(one.pointer)} · ${one.message} (${one.code})`

export const receiptText = (receipt: Receipt): string =>
  [
    `${receipt.dryRun ? "would import" : "imported"} ${receipt.source?.batchId ?? "nothing"}: ` +
      `${receipt.created} created, ${receipt.updated} updated, ${receipt.unchanged} unchanged, ` +
      `${receipt.deleted} deleted, ${receipt.refused} refused`,
    ...(receipt.proposed.length
      ? [
          `proposed for your review (wcat review list kind:${kindsOf(receipt.proposed).join(",")}): ` +
            receipt.proposed.join(" "),
        ]
      : []),
    ...receipt.waiting.map((one) => `waiting ${one.key}: no entity yet for ${one.missing.join(", ")}`),
    ...receipt.unmatched.map(
      (one) =>
        `unmatched ${one.key}: ${one.candidates.length ? `could be ${one.candidates.join(" or ")}` : one.reason}; ` +
        "you say which with wcat records link",
    ),
    ...receipt.flagged.map((one) => `changed at the source ${one.key}: ${one.entity} kept as it was`),
    ...receipt.ignored.map((one) => `kept as data only ${one.key} ${one.pointer} (${one.reason})`),
    ...(receipt.vcard ?? []).map((one) => `notice card ${one.card}: ${one.message}`),
    ...receipt.errors.map(refusedLine),
    ...(receipt.truncated ? ["the lists stop at 1000 entries each; the counts are exact"] : []),
  ].join("\n")
