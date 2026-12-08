import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { memoryKeyring } from "@wirecat/cli-base"
import { changesAuthorityAt, readsOverMcpAt } from "@wirecat/cli-core"
import { mcpOverStdio, ownCatalogue } from "@wirecat/cli-core/testing"
import { expect, it } from "vitest"
import { permissions } from "./config.js"
import { IDENTITY } from "./identity.js"
import { createProgram, run } from "./program.js"
import { runCli } from "./testing/harness.js"

it("mcp serve offers search, read and write, and runs a command through the CLI", async () => {
  const mcp = await mcpOverStdio((streams) =>
    run(["personal", "mcp", "serve"], { tty: false, keyring: memoryKeyring(), ...streams }),
  )
  try {
    expect((await mcp.tools()).sort()).toEqual(["files_read", "files_tools_search", "files_write"])
    const doctor = await mcp.call("files_read", { command: "doctor" })
    expect(doctor.body).toMatchObject({ item: { version: IDENTITY.version } })
  } finally {
    expect(await mcp.close()).toBe(0)
  }
})

it("pins this CLI's own commands an agent can find, as reads or writes", async () => {
  const program = createProgram()
  const options = {
    includeUnavailable: true,
    exclude: [["mcp"]],
    authority: changesAuthorityAt(program),
    fetchOnly: readsOverMcpAt(program),
    permissions,
  }
  await expect(`${JSON.stringify(ownCatalogue(program, options), null, 2)}\n`).toMatchFileSnapshot(
    "../contracts/mcp-catalogue.json",
  )
})

it("mcp serve refuses a --permission that names no command, and a --profiles this computer lacks", async () => {
  const unknown = await runCli(["personal", "mcp", "serve", "--permission", "notes.nope=deny"])
  expect(unknown.code).toBe(2)
  expect(unknown.err).toContain("notes.nope")
  const missing = await runCli(["mcp", "serve", "--profiles", "nope"])
  expect(missing.code).toBe(2)
  expect(missing.err).toContain("nope")
})

it("mcp config prints an entry that serves the named profile, or every profile only when told", async () => {
  const one = await runCli(["personal", "mcp", "config", "--permission", "notes.add=deny", "--json"])
  const entry = one.json().item as { config: { mcpServers: Record<string, { args: string[] }> } }
  expect(entry.config.mcpServers["files-personal"]?.args.slice(-5)).toEqual([
    "personal",
    "mcp",
    "serve",
    "--permission",
    "notes.add=deny",
  ])
  const all = await runCli(["mcp", "config", "--profiles", "all", "--json"])
  expect(JSON.stringify(all.json())).toContain('"--profiles","all"')
})

it("mcp revoke answers for the profile it names", async () => {
  const revoked = await runCli(["personal", "mcp", "revoke", "--json"])
  expect(revoked.code).toBe(0)
  expect(revoked.json().item).toMatchObject({ profile: "personal" })
})

it("doctor --online answers even when npm cannot be reached", async () => {
  const online = await runCli(["doctor", "--online", "--json"])
  expect(online.code).toBe(0)
  expect(online.json().item).toMatchObject({ version: IDENTITY.version, online: expect.any(Object) })
})

it("a denied command is offered as unavailable and refused before any request (WC-PERM-23)", async () => {
  const file = join(process.env.WCFILES_CONFIG_DIR ?? "", "config.json")
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, JSON.stringify({ profiles: { personal: { permissions: { "notes.list": "deny" } } } }))
  const options = { tty: false, keyring: memoryKeyring() }
  const mcp = await mcpOverStdio((streams) => run(["personal", "mcp", "serve"], { ...options, ...streams }))
  try {
    const found = await mcp.call("files_tools_search", { query: "notes list" })
    expect(found.body).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          command: "notes list",
          availability: expect.objectContaining({ available: false }),
        }),
      ]),
    })
    const listed = await mcp.call("files_read", { command: "notes list" })
    expect(listed.isError).toBe(true)
    expect(JSON.stringify(listed.body)).toContain("permission_error")
  } finally {
    expect(await mcp.close()).toBe(0)
    rmSync(file, { force: true })
  }
})

it("cuts a note's text at max_chars over MCP, says so, and steps to the whole text", async () => {
  const added = await runCli(["personal", "notes", "add", "--text", "Harbour budget review. ".repeat(20), "--json"])
  const ref = (added.json().item as { ref: string }).ref
  const mcp = await mcpOverStdio((streams) =>
    run(["personal", "mcp", "serve"], { tty: false, keyring: memoryKeyring(), ...streams }),
  )
  try {
    const cut = await mcp.call("files_read", { command: "notes show", arguments: { note: ref, max_chars: 30 } })
    expect(cut.isError).not.toBe(true)
    expect(cut.body).toMatchObject({
      item: { ref, text: "Harbour budget review. Harbour" },
      missing: [{ field: "text", why: "cut at 30 of 459 characters by --max-chars" }],
      meta: { complete: false },
      next: [{ step: "show.whole", command: "notes show", args: { note: ref } }],
    })
    const whole = await mcp.call("files_read", { command: "notes show", arguments: { note: ref } })
    expect(whole.body).toMatchObject({ item: { text: "Harbour budget review. ".repeat(20).trimEnd() } })
    expect(whole.body).not.toHaveProperty("missing")
    const byRef = await mcp.call("files_read", { command: "notes show", arguments: { ref } })
    expect(byRef.body).toMatchObject({ item: { ref } })
  } finally {
    expect(await mcp.close()).toBe(0)
  }
})

it("offers an agent no path import and no owner's option: import answers who runs it, notes add takes text only", async () => {
  const mcp = await mcpOverStdio((streams) =>
    run(["personal", "mcp", "serve"], { tty: false, keyring: memoryKeyring(), ...streams }),
  )
  try {
    const imported = await mcp.call("files_read", { command: "import", arguments: { path: "/tmp/x" } })
    expect(imported.isError).toBe(true)
    expect(JSON.stringify(imported.body)).toContain('\\"import\\" is not offered over MCP')
    const add = await mcp.call("files_tools_search", { query: "notes add", schema: true })
    const schema = JSON.stringify(add.body)
    expect(schema).toContain('"text"')
    for (const field of ["text_file", "export", "as_owner", "from_app"]) expect(schema).not.toContain(`"${field}"`)
  } finally {
    expect(await mcp.close()).toBe(0)
  }
})
