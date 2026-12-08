import { resolvePaths } from "@wirecat/cli-base"
import { IDENTITY } from "./identity.js"

/** files' own config, state and cache folders, with WCFILES_CONFIG_DIR and the others moving them. */
export const filesPaths = (env: NodeJS.ProcessEnv) =>
  resolvePaths({ appName: IDENTITY.appName, prefix: IDENTITY.envPrefix, env })
