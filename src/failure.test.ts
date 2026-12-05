import { CommanderError } from "commander"
import * as v from "valibot"
import { expect, it } from "vitest"
import { errorObject } from "./failure.js"

it("turns a commander or valibot error into an input refusal", () => {
  expect(errorObject(new CommanderError(1, "commander.x", "error: too many arguments"))).toMatchObject({
    error: { code: "validation_error", message: "too many arguments" },
  })
  const invalid = v.safeParse(v.object({ folder: v.string() }), { folder: 1 })
  expect(invalid.success).toBe(false)
  if (invalid.success) return
  expect(errorObject(new v.ValiError(invalid.issues))).toMatchObject({ error: { code: "validation_error" } })
})

it("names a store another process held past the wait as store.busy, not as a crash", () => {
  const locked = Object.assign(new Error("database is locked"), { errcode: 5 })
  expect(errorObject(new Error("embedding failed", { cause: locked }))).toMatchObject({
    error: { code: "conflict", reason: "store.busy" },
  })
})
