import { existsSync } from "node:fs"
import type { AppDoctorLocal } from "@wirecat/cli-core"
import { loadConfig } from "./config.js"
import { noteFolders, overlapping } from "./notes/folders.js"

interface Problem {
  what: string
  fix: string
}

/** What `files doctor` reads of the notes folders, from the config and the disk only: no store is opened. */
export const notesFolderCheck = (env: NodeJS.ProcessEnv): AppDoctorLocal => {
  const configured = noteFolders(loadConfig(env).notes)
  const problems: Problem[] = []
  for (const [index, folder] of configured.entries())
    for (const other of overlapping(configured.slice(index + 1), folder.path))
      problems.push({
        what: `the notes folders ${folder.path} and ${other.path} overlap, so the files they share are read twice`,
        fix: `files folders remove "${other.path}" (or the other one)`,
      })
  const folders = configured.map(({ path, id }) => ({ path, exists: existsSync(path), bound: id !== null }))
  for (const folder of folders) {
    if (!folder.exists)
      problems.push({
        what: `the notes folder ${folder.path} is missing`,
        fix: "connect its disk; if it moved, files folders update <id> <new path>",
      })
    else if (!folder.bound)
      problems.push({
        what: `the notes folder ${folder.path} has no folder id`,
        fix: `files folders add "${folder.path}"`,
      })
  }
  return {
    fields: { notes_folders: folders, problems },
    notes: problems.map(({ what, fix }) => `${what} — ${fix}`),
    failing: problems.length > 0,
  }
}
