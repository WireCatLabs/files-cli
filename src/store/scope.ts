import { CliError } from "@wirecat/cli-base"
import type { AccountKey, MessageStore } from "@wirecat/cli-core/store"
import { scopedAccounts } from "./group.js"

interface AccountScope {
  provider?: string
  account?: string
}
const choices = (keys: AccountKey[]) =>
  keys.length ? `; choose one of ${keys.map(({ provider, account }) => `${provider}:${account}`).join(", ")}` : ""

const selectAccount = async (store: MessageStore, env: NodeJS.ProcessEnv, scope: AccountScope): Promise<AccountKey> => {
  const held = await scopedAccounts(store, env)
  if (!scope.provider) throw new CliError("validation_error", `give --account <provider>:<account>${choices(held)}`)
  const matches = held.filter(
    (key) => key.provider === scope.provider && (scope.account === undefined || key.account === scope.account),
  )
  if (matches.length !== 1)
    throw new CliError(
      matches.length ? "validation_error" : "not_found",
      matches.length
        ? `several accounts match; give one${choices(matches)}`
        : `the store holds no ${scope.provider} account matching this selection${choices(held)}`,
    )
  return matches[0] as AccountKey
}

/** The `meeting:<account id>/<meeting id>` reference for a meeting the selected account holds. */
export const meetingReference = async (
  store: MessageStore,
  env: NodeJS.ProcessEnv,
  id: string,
  scope: AccountScope,
): Promise<string> => {
  if (!/^\d+$/.test(id)) throw new CliError("validation_error", "--meeting takes the meeting's id in the store")
  const account = await store.accounts.storedAccount(await selectAccount(store, env, scope))
  const found = await store.meetings.meeting(Number(id))
  if (found === null || found.meeting.accountId !== account.id)
    throw new CliError("not_found", `the ${account.provider} account ${account.account} holds no meeting ${id}`)
  return `meeting:${account.id}/${found.meeting.id}`
}
