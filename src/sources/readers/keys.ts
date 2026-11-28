import { Credentials, isMovedRun, resolvePaths } from "@wirecat/cli-base"
import { APP } from "../../app.js"
import type { ReaderContext } from "./types.js"

/** Providers whose API a reader calls with the owner's own key. */
export const KEY_PROVIDERS = ["openai", "anthropic"] as const
export type KeyProvider = (typeof KEY_PROVIDERS)[number]

const ORIGIN: Readonly<Record<KeyProvider, string>> = {
  openai: "https://api.openai.com",
  anthropic: "https://api.anthropic.com",
}

/**
 * The owner's key for a provider, in the one entry every WireCat tool shares: service `WireCat`, account
 * `ai:<origin>`, which `wcat models ai set` writes. files keeps no key of its own. cli-core 2.0.0 does not export its
 * `aiKeys`, so the entry is named here the same way. No environment variable is read: a key in the environment may be
 * another tool's.
 */
export const providerKeys = ({ env, keyring }: Pick<ReaderContext, "env" | "keyring">) => {
  const shared = { appName: "WireCat", prefix: "WIRECAT", env }
  const credentials = new Credentials({
    configDir: resolvePaths(shared).config,
    service: "WireCat",
    isolated: isMovedRun(shared) || isMovedRun({ appName: APP.appName, prefix: APP.envPrefix, env }),
    env,
    ...(keyring ? { keyring } : {}),
    warn: (message) => process.stderr.write(`${message}\n`),
  })
  const account = (provider: KeyProvider) => `ai:${ORIGIN[provider]}`
  return {
    read: (provider: KeyProvider): string | undefined => credentials.read(account(provider))?.secret,
    write: (provider: KeyProvider, key: string) => credentials.write(account(provider), key, { signIn: true }),
  }
}
