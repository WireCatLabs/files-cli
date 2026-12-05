import { CliError, errorObjectOf, type FailureContext } from "@wirecat/cli-base"
import { failureContext, storeBusy, storeDamaged } from "@wirecat/cli-core"
import { CommanderError } from "commander"
import { ValiError } from "valibot"
import { APP } from "./app.js"

const context: FailureContext = failureContext(APP.errors ?? { reasons: [] })

const recognisable = (error: unknown): unknown => {
  if (error instanceof CommanderError)
    return new CliError("validation_error", error.message.replace(/^error: /, ""), { reason: "input.invalid" })
  if (error instanceof ValiError) {
    const [issue] = error.issues
    const param = issue?.path?.map((item: { key: unknown }) => String(item.key)).join(".")
    return new CliError("validation_error", issue?.message ?? "the input is not valid", {
      reason: "input.invalid",
      ...(param ? { param } : {}),
    })
  }
  return storeBusy(storeDamaged(error, `${APP.command} store recover`))
}

export const errorObject = (error: unknown) => errorObjectOf(recognisable(error), context)
