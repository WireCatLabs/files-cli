import { expect, it } from "vitest"
import type { Receipt } from "./input.js"
import { receiptText } from "./receipt.js"

it("lists every kind of outcome a records import can have, one line each", () => {
  const receipt = {
    dryRun: true,
    source: { provider: "phone", account: "office-pbx", batchId: "b1" },
    created: 1,
    updated: 0,
    unchanged: 0,
    deleted: 0,
    refused: 1,
    proposed: ["payment:4", "invoice:2"],
    waiting: [{ key: "c1", pointer: "/fields/person", missing: ["person"] }],
    unmatched: [
      { key: "c2", reason: "no person has this phone", candidates: [] },
      { key: "c3", reason: "", candidates: ["person:1", "person:2"] },
    ],
    flagged: [{ key: "c4", entity: "event:9" }],
    ignored: [{ key: "c5", pointer: "/fields/extra", reason: "unknown field" }],
    vcard: [{ card: 2, message: "no name" }],
    errors: [{ pointer: "", message: "not an object", code: "invalid" }],
    truncated: true,
  } as unknown as Receipt
  expect(receiptText(receipt).split("\n")).toEqual([
    "would import b1: 1 created, 0 updated, 0 unchanged, 0 deleted, 1 refused",
    "proposed for your review (wcat review list kind:payment,invoice): payment:4 invoice:2",
    "waiting c1: no entity yet for person",
    "unmatched c2: no person has this phone; you say which with wcat records link",
    "unmatched c3: could be person:1 or person:2; you say which with wcat records link",
    "changed at the source c4: event:9 kept as it was",
    "kept as data only c5 /fields/extra (unknown field)",
    "notice card 2: no name",
    "refused / · not an object (invalid)",
    "the lists stop at 1000 entries each; the counts are exact",
  ])
})
