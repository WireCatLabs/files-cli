import { tmpdir } from "node:os"
import { join } from "node:path"
import { placeEngines } from "@wirecat/cli-core/testing"
import { afterAll } from "vitest"
import { assumeTerminal } from "../terminal.js"
import { ARGV_LOG } from "./argv-log.js"

const saved = { ...process.env }

// cli-base's setup already gave this file a fresh TMPDIR and HOME, a keyring that throws and no network, and points
// every folder and store variable at them (WC-TEST-1, WC-STORE-14). The config folder is set only because tests
// write into it by name.
process.env.WCFILES_CONFIG_DIR = join(tmpdir(), "config")
process.env.WCFILES_NO_UPDATE_CHECK = "1"
process.env.WCFILES_TEST_ARGV_LOG = ARGV_LOG
delete process.env.WCFILES_PROFILE
delete process.env.WCFILES_READ_ONLY
delete process.env.AI_AGENT
delete process.env.CLAUDECODE
// cli-core installs its PDF and web-page readers on first use, and tests have no network.
placeEngines(process.env, ["unpdf", "defuddle"])
// The suite's runs stand for the owner at a terminal unless a test hands in another.
assumeTerminal({ present: true })

afterAll(() => {
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]
  Object.assign(process.env, saved)
})
