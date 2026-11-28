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
