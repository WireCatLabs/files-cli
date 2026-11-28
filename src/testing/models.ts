import { Readable } from "node:stream"
import type { KeyringStore } from "@wirecat/cli-base"
import { modelCatalogueCommand } from "@wirecat/cli-core/cli"
import { Command } from "commander"
import { APP } from "../app.js"

/**
 * `wcat models …` as the owner runs it before files reads with the chosen model: cli-core's own command writes the
 * shared setting and key, so a test sets them the way the owner does, not by hand.
 */
export const runModels = async (
  args: string[],
  { env, keyring, stdin }: { env: NodeJS.ProcessEnv; keyring?: KeyringStore; stdin?: string },
): Promise<void> => {
  const root = new Command("wcat").exitOverride()
  root.addCommand(
    modelCatalogueCommand(APP, {
      kinds: ["text"],
      enrichment: true,
      jsonOption: true,
      env: () => env,
      ...(keyring ? { keyring } : {}),
      ...(stdin === undefined ? {} : { stdin: () => Readable.from([stdin]) }),
      output: () => undefined,
      diagnostic: () => undefined,
      offline: () => false,
    }),
  )
  for (const command of root.commands) command.exitOverride()
  await root.parseAsync(args, { from: "user" })
}
