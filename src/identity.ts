import type { ManifestIdentity } from "@wirecat/cli-base/wcat/manifest"
import type { AppIdentity } from "@wirecat/cli-core"
import { REASONS } from "./reasons.js"
import { VERSION } from "./version.js"

export const PACKAGE = "@wirecat/files-cli"

export const IDENTITY: AppIdentity = {
  command: "files",
  appName: "files-cli",
  envPrefix: "FILES",
  description: "notes folders, documents and transcripts on this computer, in the shared local store",
  version: VERSION,
  issues: "https://github.com/WireCatLabs/files-cli/issues/new",
  messenger: false,
  contentLanguages: ["en", "ru", "es"],
  errors: { reasons: REASONS },
}

// The bin hands this to wcatStart before the program loads, so it must not import the command tree; src/wcat.ts adds
// the permission keys for the manifest.
export const DESKTOP = {
  ...IDENTITY,
  docs: "https://github.com/WireCatLabs/files-cli#readme",
  tagline: "Your notes, PDFs and transcripts for your agent",
  syncs: "notes folders",
  // The default endpoints of the readers and AI models; the owner may point either at another address.
  hosts: ["api.openai.com", "api.anthropic.com", "localhost", "127.0.0.1"],
  userHosts:
    "the web pages you add as sources, the address you set for a reader or an AI model, and the transcription " +
    "service you chose with wcat models speech",
} satisfies ManifestIdentity

export const SKILL = new URL("../skills/files-cli/SKILL.md", import.meta.url)
