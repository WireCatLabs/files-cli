import { CliError } from "@wirecat/cli-base"
import type { AccountKey, MessageStore } from "@wirecat/cli-core/store"
import type { Command } from "commander"

export const MEETING_WRITE_HELP = "the meeting account it acts as: provider:account, such as zoom:me@example.com"

const WRITE_HELP = "the account it acts as: provider:account, such as zoom:me@example.com"

const named = (keys: readonly AccountKey[]) => keys.map(({ provider, account }) => `${provider}:${account}`).join(", ")

/** The one stored account `provider:account` names; another is an error listing the ones the store holds. */
export const oneAccountOf = async (
  store: MessageStore,
  _env: NodeJS.ProcessEnv,
  value: string,
  option = "--account",
): Promise<AccountKey> => {
  const [provider = "", ...rest] = value.trim().split(":")
  const account = rest.join(":")
  const held = await store.accounts.accounts()
  const found = held.find((key) => key.provider === provider && key.account === account)
  if (found) return found
  throw new CliError(
    "not_found",
    `${option} ${value} names no stored account; the store holds ${named(held) || "none"}`,
  )
}

interface WriteOptions {
  account?: string
}

export const writeOptions = (command: Command, help = WRITE_HELP): Command =>
  command.option("--account <account>", help)

export const writeAccountOf = (options: WriteOptions, _warn: (text: string) => void): string | undefined => {
  const { account } = options
  if (account !== undefined && (!account.includes(":") || account.startsWith("group:")))
    throw new CliError("validation_error", `--account takes provider:account, such as zoom:${account}`)
  return account
}
