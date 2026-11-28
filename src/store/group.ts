import type { AccountKey, MessageStore } from "@wirecat/cli-core/store"

/**
 * The account files' reads run as: the owner's own notes. It names no stored account, so the list reader never adds
 * it to `held` as a new one.
 */
export const OWN_NOTES: AccountKey = { provider: "notes", account: "internal" }

/** Every stored account: files runs in no account group, which is the knowledge tool's. */
export const scopedAccounts = (store: MessageStore, _env: NodeJS.ProcessEnv): Promise<AccountKey[]> =>
  store.accounts.accounts()
