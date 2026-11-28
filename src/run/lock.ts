import { join } from "node:path"
import { CliError } from "@wirecat/cli-base"
import { releaseLock, takeLock } from "@wirecat/cli-core/background"
import { filesPaths } from "../paths.js"

/** Runs one sync at a time: `files sync` by hand and from the timer share this lock. */
export const withImportLock = async <T>(env: NodeJS.ProcessEnv, work: () => Promise<T>): Promise<T> => {
  const lock = join(filesPaths(env).state, "import.lock")
  const holder = takeLock(lock, { pid: process.pid, startedAt: new Date().toISOString() })
  if (holder !== undefined)
    throw new CliError(
      "rate_limited",
      `another files sync is running (process ${holder.pid}); try again when it ends`,
      {
        reason: "sync.running",
        pid: holder.pid,
      },
    )
  try {
    return await work()
  } finally {
    releaseLock(lock, process.pid)
  }
}
