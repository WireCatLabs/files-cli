import { CliError } from "@wirecat/cli-base"

/** `sheet:rentals`: records are kept per source, so a read or a mapping names its provider and account. */
export const sourceOf = (account: string | undefined) => {
  const [provider = "", ...rest] = (account ?? "").trim().split(":")
  const name = rest.join(":")
  if (!provider || !name)
    throw new CliError("validation_error", "name the source as --account <provider>:<account>, such as sheet:rentals", {
      param: "--account",
    })
  return { provider, account: name }
}
