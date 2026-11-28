import { type GroupContext, keyOf, listContextOf } from "@wirecat/cli-core/services"
import type { AccountKey, MessageStore } from "@wirecat/cli-core/store"
import { APP } from "../app.js"

/**
 * The account files' reads run as: the owner's own notes. It names no stored account, so the list reader never adds
 * it to `held` as a new one.
 */
export const OWN_NOTES: AccountKey = { provider: "notes", account: "internal" }

/** Who runs, as cli-core's source lists see it, so `group:` and profiles resolve as every app saved them. */
export const listContext = async (store: MessageStore, env: NodeJS.ProcessEnv): Promise<GroupContext> => {
  const held = await store.accounts.storedAccounts()
  const context = await listContextOf(store, OWN_NOTES, APP, held, env)
  return { ...context, held: context.held.filter((one) => one.id !== 0 || keyOf(one) !== keyOf(OWN_NOTES)) }
}

/** Every stored account: files runs in no account group, which is the knowledge tool's. */
export const scopedAccounts = (store: MessageStore, _env: NodeJS.ProcessEnv): Promise<AccountKey[]> =>
  store.accounts.accounts()
