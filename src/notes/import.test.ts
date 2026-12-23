import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { chosenTextModel, type Message, openStore, sharedModelsDirectory, textModels } from "@wirecat/cli-core"
import { beforeEach, describe, expect, it } from "vitest"
import { configPath } from "../config.js"
import { subjectOf } from "../people/subject.js"
import { answerOf, envelopeOf } from "../testing/answer.js"
import { runCli } from "../testing/harness.js"
import { programFor } from "../testing/program.js"

let env: NodeJS.ProcessEnv
let root: string
let vault: string

const write = (path: string, text: string) => {
  mkdirSync(join(vault, path, ".."), { recursive: true })
  writeFileSync(join(vault, path), text)
}

const run = async (...args: string[]) => {
  const streams = captureStreams()
  await programFor({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
  return streams.stdout.join("")
}

const json = async (...args: string[]) => answerOf(await run(...args, "--json"))

const message = (id: string, senderId: string, senderName: string): Message => ({
  id,
  chatId: `chat-${senderId}`,
  senderId,
  senderName,
  timestamp: "2026-09-10T08:00:00Z",
  editedAt: null,
  text: "synthetic",
  outgoing: false,
  attachments: [],
  replyTo: null,
  forwardedFrom: null,
  reactions: null,
})

const telegramPeople = async (...people: [string, string][]) => {
  const store = await openStore({ env })
  for (const [id, name] of people)
    await store.messages.saveMessages({ provider: "telegram", account: "1" }, `chat-${id}`, [message(id, id, name)], {
      via: "test",
    })
  await store.close()
}

const paths = (hits: { path: string }[]) => hits.map(({ path }) => path).sort()

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "notes-store-"))
  vault = join(root, "vault")
  env = {
    ...process.env,
    MESSAGING_STORE: join(root, "messages.db"),
    WCFILES_CONFIG_DIR: join(root, "config"),
    WCFILES_STATE_DIR: join(root, "state"),
  }
  write("People/Rin Example.md", "---\naliases: [Rin]\n---\nWorks on the lighthouse project.\n")
  write("Projects/Lighthouse.md", "Kickoff with [[Rin Example]] and [[Kai Sample]].\nBudget is open. #work\n")
  write("Projects/Harbour.md", "Harbour plan, with [[Kai Sample]].\n")
  write("Psychology/Private Notes.md", "lighthouse dreams\n")
  mkdirSync(join(vault, ".obsidian"))
  await run("folders", "add", vault)
})

const idOf = async (path: string) => {
  const store = await openStore({ env })
  try {
    const { items } = await store.notes.notes({ source: "file", limit: 100, offset: 0 })
    return items.find((note) => note.path === path)?.id as string
  } finally {
    await store.close()
  }
}

describe("files sync", () => {
  it("refuses a folder with no id, naming both ways to give it one", async () => {
    writeFileSync(configPath(env), JSON.stringify({ defaults: { notes: { folders: [join(root, "elsewhere")] } } }))
    const answer = envelopeOf(await run("sync", "--json"))
    const synced = answer.item
    process.exitCode = 0

    expect(answer.meta).toMatchObject({
      complete: false,
      issues: [{ code: "configuration_error", source: `notes ${join(root, "elsewhere")}` }],
    })

    expect(synced.failed).toEqual([
      {
        source: `notes ${join(root, "elsewhere")}`,
        code: "configuration_error",
        reason_id: "folder.unbound",
        reason: expect.stringMatching(/files folders add .*files folders update/),
      },
    ])
  })

  it("leaves embedding for the next sync when its time is nearly up, and does not fail", async () => {
    env = { ...env, WIRECAT_STATE_DIR: join(root, "wirecat") }
    const { id } = chosenTextModel(env)
    for (const { name, bytes } of textModels(env).find((model) => model.id === id)?.files ?? []) {
      const file = join(sharedModelsDirectory("text", env), id, name)
      mkdirSync(join(file, ".."), { recursive: true })
      writeFileSync(file, "")
      truncateSync(file, bytes)
    }
    const streams = captureStreams()
    const deadline = () => ({ endsAt: Date.now() + 1_000, ms: 30_000 })
    await programFor({ streams, env, deadline }).parseAsync(["sync", "--json"], { from: "user" })
    const { item } = envelopeOf(streams.stdout.join(""))
    expect(item.failed).toEqual([])
    expect(item.notes_embedded).toEqual({ chunks: 0, left: true })
  })

  it("finds stored notes by their words and lists what they link", async () => {
    await run("sync")

    const result = await json("search", "notes", "lighthouse")

    expect(paths(result.items)).toEqual([
      "People/Rin Example.md",
      "Projects/Lighthouse.md",
      "Psychology/Private Notes.md",
    ])
    const text = await run("search", "notes", "lighthouse")
    expect(text).toContain("Linked from these notes")
    expect(text).toMatch(/ {2}Rin Example {2}\S+ {2}\(1\)/)
    expect(text).toContain("  Kai Sample  (nobody by that name yet)  (1)")
  })

  it("reads a web page saved in the folder as HTML", async () => {
    write(
      "Saved/page.html",
      "<html><head><title>Saved page</title></head><body><main><p>The saltmarsh survey starts in spring.</p></main></body></html>",
    )
    write("Saved/old.htm", "<html><body><p>An older saltmarsh page.</p></body></html>")
    await run("sync")
    expect(paths((await json("search", "notes", "saltmarsh")).items)).toEqual(["Saved/old.htm", "Saved/page.html"])
  })

  it("never stores a note the config ignores, and drops one ignored after it was stored", async () => {
    await run("sync")
    const config = JSON.parse(readFileSync(configPath(env), "utf8"))
    config.defaults.notes.ignore = ["Psychology/Private Notes.md"]
    writeFileSync(configPath(env), JSON.stringify(config))

    await run("sync")

    expect((await json("search", "notes", "dreams")).items).toEqual([])
  })

  it("reports a missing folder as not found, not as a bug", async () => {
    rmSync(vault, { recursive: true })

    const answer = envelopeOf(await run("sync", "--json"))
    process.exitCode = 0

    expect(answer.item.failed).toEqual([
      {
        source: `notes ${vault}`,
        code: "not_found",
        reason_id: "notes.folder-missing",
        reason: `the notes folder ${vault} is missing — connect its disk; if it moved, files folders update <id> <new path>`,
      },
    ])
  })

  it("leaves a stored note alone for a run that --ignore skips it", async () => {
    await run("sync")

    const skipped = await json("sync", "--ignore", "Psychology")
    const next = await json("sync")

    expect(skipped.notes[0]).toMatchObject({ notes: 4, deleted: 0 })
    expect(next.notes[0]).toMatchObject({ notes: 4, changed: 0, deleted: 0 })
    expect(paths((await json("search", "notes", "dreams")).items)).toEqual(["Psychology/Private Notes.md"])
  })

  // Windows has no read permission bit to take away, and root reads whatever the bits say.
  const withPermissions = it.skipIf(process.platform === "win32" || process.getuid?.() === 0)

  withPermissions("goes on past a file and a folder it may not open, and keeps their notes", async () => {
    await run("sync")
    const before = await idOf("Projects/Harbour.md")
    write("People/Rin Example.md", "Changed, and then locked.\n")
    write("Zoo.md", "written after the locked ones\n")
    const locked = [join(vault, "Projects"), join(vault, "People/Rin Example.md")]
    for (const path of locked) chmodSync(path, 0)
    let synced: Record<string, unknown>
    try {
      synced = (await json("sync")).notes[0]
    } finally {
      for (const path of locked) chmodSync(path, 0o755)
    }
    expect(synced).toMatchObject({ deleted: 0, changed: 1, notes: 5 })
    expect(synced.not_read).toEqual([
      { path: "Projects", status: "unreadable", reason: "no permission to read it" },
      { path: "People/Rin Example.md", status: "unreadable", reason: "no permission to read it" },
    ])
    expect(synced.ocr).toBeUndefined()

    const after = (await json("sync")).notes[0]
    expect(after).toMatchObject({ deleted: 0, changed: 1, notes: 5 })
    expect(after.not_read).toBeUndefined()
    expect(await idOf("Projects/Harbour.md")).toBe(before)
  })

  it("reports a file an older state file left unmarked as not read", async () => {
    write("Old/legacy.doc", "synthetic")
    await run("sync")
    const [stateFile] = readdirSync(join(root, "state", "folders"))
    const state = join(root, "state", "folders", stateFile as string)
    const { notRead: _, ...older } = JSON.parse(readFileSync(state, "utf8"))
    writeFileSync(state, JSON.stringify(older))

    const answer = await json("sync")

    expect(answer.notes[0]).toMatchObject({ notes: 4, not_read: [{ path: "Old/legacy.doc", status: "unsupported" }] })
  })

  it("reports a file it cannot read on every run, not only the first", async () => {
    write("Old/legacy.doc", "synthetic")

    const first = await json("sync")
    const second = await json("sync")
    const text = await run("sync")

    for (const answer of [first, second])
      expect(answer.notes[0]).toMatchObject({ notes: 4, not_read: [{ path: "Old/legacy.doc", status: "unsupported" }] })
    expect(text).toContain("4 notes, 0 changed, 0 moved, 0 gone, 1 not read")
    expect(text).toContain("  not read: Old/legacy.doc — this file type cannot be read")
  })

  it("names the fix for a PDF it could not read because its reader could not be installed offline", async () => {
    write("Bank/statement.pdf", "%PDF-1.4\nsynthetic\n%%EOF\n")
    // cli-core's reader installs into the data folder of the process, not of the run.
    const placed = process.env.WIRECAT_STATE_DIR
    process.env.WIRECAT_STATE_DIR = join(root, "no-engines")
    const text = await run("sync").finally(() => {
      process.env.WIRECAT_STATE_DIR = placed
    })

    expect(text).toContain(
      "  not read: Bank/statement.pdf — the reader unpdf installs on first use and could not be installed now — run " +
        "the same command, once this computer can reach registry.npmjs.org",
    )
  })

  it("keeps an edited note's new text searchable, and drops a deleted one", async () => {
    await run("sync")
    write("Projects/Harbour.md", "Harbour plan moved to the quay.\n")
    utimesSync(join(vault, "Projects/Harbour.md"), new Date("2030-01-01"), new Date("2030-01-01"))
    rmSync(join(vault, "Psychology/Private Notes.md"))

    const second = await json("sync")

    expect(second.notes[0]).toMatchObject({ changed: 1, deleted: 1 })
    expect(paths((await json("search", "notes", "quay")).items)).toEqual(["Projects/Harbour.md"])
    expect((await json("search", "notes", "dreams")).items).toEqual([])
  })

  it("saves only what changed since the last run", async () => {
    expect((await json("sync")).notes[0]).toMatchObject({ notes: 4, changed: 4 })
    expect((await json("sync")).notes[0]).toMatchObject({ notes: 4, changed: 0 })
  })

  it("refuses to drop most notes at once, and weighs them again next run", async () => {
    for (const name of ["a", "b", "c", "d", "e", "f"]) write(`Bulk/${name}.md`, `bulk ${name}\n`)
    await run("sync")
    rmSync(join(vault, "Bulk"), { recursive: true })
    rmSync(join(vault, "Projects"), { recursive: true })

    const refused = await json("sync")

    expect(refused.notes[0].deletions_skipped).toMatch(/too many to trust/)
    expect(paths((await json("search", "notes", "bulk")).items)).toHaveLength(6)
    expect((await json("sync")).notes[0].deletions_skipped).toMatch(/too many to trust/)
  })

  it("names a link that leads nowhere by its text in notes show", async () => {
    await run("sync")

    const text = await run("notes", "show", join(vault, "Projects/Harbour.md"))

    expect(text).toContain("links: Kai Sample (not found)\n")
    write("Projects/New.md", "Written after the sync.")
    await expect(run("notes", "show", join(vault, "Projects/New.md"))).rejects.toMatchObject({
      details: { reason: "note.not-imported" },
    })
  })

  it("keeps a moved note's id, its links and its tags", async () => {
    await telegramPeople(["101", "Owner Example"])
    await run("sync")
    const before = await json("notes", "show", join(vault, "Projects/Lighthouse.md"))
    renameSync(join(vault, "Projects/Lighthouse.md"), join(vault, "Projects/Beacon.md"))

    expect((await json("sync")).notes[0]).toMatchObject({ renamed: 1, deleted: 0 })

    const after = await json("notes", "show", before.ref)
    expect(after).toMatchObject({ path: "Projects/Beacon.md", tags: ["work"] })
    expect(after.links).toHaveLength(2)
  })

  it("stores a file's tags and drops one the file no longer has", async () => {
    await run("sync")
    expect((await json("search", "notes", "budget", "--filter", "tag:work")).items).toHaveLength(1)

    write("Projects/Lighthouse.md", "Kickoff with [[Rin Example]].\nBudget is open.\n")
    utimesSync(join(vault, "Projects/Lighthouse.md"), new Date("2030-01-01"), new Date("2030-01-01"))
    await run("sync")

    expect((await json("search", "notes", "budget", "--filter", "tag:work")).items).toEqual([])
  })

  it("stores a note whose tag is too close to another, reports the tag and still succeeds", async () => {
    write("Budget/A.md", "one #Budget\n")
    write("Budget/B.md", "---\ntags: [BUDGET]\n---\ntwo #budget\n")
    await run("sync")
    write("Budget/C.md", "three #budgets #work\n")

    const { item, meta } = envelopeOf(await run("sync", "--json"))
    expect(process.exitCode ?? 0).toBe(0)
    expect(meta.complete).toBe(true)
    expect(item.failed).toEqual([])
    const held = [{ path: "Budget/C.md", tag: "budgets", similar: ["budget"] }]
    expect(item.notes[0].tags_held).toEqual(held)
    expect((await json("notes", "show", join(vault, "Budget/C.md"))).tags).toEqual(["work"])
    expect((await json("search", "notes", "three", "--filter", "tag:work")).items).toHaveLength(1)

    expect(envelopeOf(await run("sync", "--json")).item.notes[0].tags_held).toEqual(held)
    expect(await run("sync")).toContain("tag not added: budgets in Budget/C.md — too close to the tag budget")

    write("Budget/C.md", "three #budget #work\n")
    utimesSync(join(vault, "Budget/C.md"), new Date("2030-01-01"), new Date("2030-01-01"))
    expect(envelopeOf(await run("sync", "--json")).item.notes[0].tags_held).toBeUndefined()
    expect((await json("notes", "show", join(vault, "Budget/C.md"))).tags).toEqual(["budget", "work"])
  })

  it("parses every note again after the folder's format changes, so a #word read as a tag is dropped", async () => {
    const tagged = async () => (await json("search", "notes", "budget", "--filter", "tag:work")).items
    await run("sync")
    expect(await tagged()).toHaveLength(1)

    expect(await json("folders", "add", vault, "--format", "markdown")).toMatchObject({
      format: "markdown",
      format_from: "option",
    })
    await run("sync")
    expect(await tagged()).toEqual([])

    await run("sync")
    expect(await tagged()).toEqual([])
    const id = (await json("folders", "list")).items[0].id
    await run("folders", "update", id, vault, "--format", "obsidian")
    await run("sync")
    expect(await tagged()).toHaveLength(1)
  })

  it("parses the notes again after a format change even when the state file predates formats", async () => {
    await run("sync")
    const id = (await json("folders", "list")).items[0].id
    const stateFile = join(root, "state", "folders", `${id}.json`)
    const { format: _, ...older } = JSON.parse(readFileSync(stateFile, "utf8"))
    writeFileSync(stateFile, JSON.stringify(older))

    await run("folders", "add", vault, "--format", "markdown")
    await run("sync")
    expect((await json("search", "notes", "budget", "--filter", "tag:work")).items).toEqual([])
  })

  it("a folders update that changes the format reads the notes again, also with a state file that predates formats", async () => {
    await run("sync")
    const id = (await json("folders", "list")).items[0].id
    const stateFile = join(root, "state", "folders", `${id}.json`)
    const { format: _, ...older } = JSON.parse(readFileSync(stateFile, "utf8"))
    writeFileSync(stateFile, JSON.stringify(older))

    await run("folders", "update", id, vault, "--format", "markdown")
    await run("sync")
    expect((await json("search", "notes", "budget", "--filter", "tag:work")).items).toEqual([])
  })

  it("a file skipped after a format change that was never stored does not make every later sync read all again", async () => {
    await run("sync")
    const id = (await json("folders", "list")).items[0].id
    write("Drafts/New.md", "A new draft. #idea\n")
    await run("folders", "add", vault, "--format", "markdown")
    await run("sync", "--ignore", "Drafts")

    const state = JSON.parse(readFileSync(join(root, "state", "folders", `${id}.json`), "utf8"))
    expect(state.format).toBe("markdown")
  })

  it("keeps a tag the owner added when the file stops stating it", async () => {
    await run("sync")
    const ref = (await json("notes", "show", join(vault, "Projects/Lighthouse.md"))).ref
    // `wcat tags add` is wcat's; the owner's tag is stored as it stores it.
    const [type, id] = ref.split(":") as ["document" | "note", string]
    const store = await openStore({ env })
    await store.knowledge.addTags(null, { type, id }, ["work"]).finally(() => store.close())

    write("Projects/Lighthouse.md", "Kickoff with [[Rin Example]].\nBudget is open.\n")
    utimesSync(join(vault, "Projects/Lighthouse.md"), new Date("2030-01-01"), new Date("2030-01-01"))
    await run("sync")

    expect((await json("notes", "show", ref)).tags).toEqual(["work"])
  })

  it("syncs one folder by id, and searches by words as written in a timezone", async () => {
    const [folder] = (await json("folders", "list")).items
    const synced = await json("sync", "--folder", folder.id)
    expect(synced.notes).toHaveLength(1)
    const found = await json("search", "notes", "budget", "--exact", "--timezone", "Europe/Madrid")
    expect(paths(found.items)).toEqual(["Projects/Lighthouse.md"])
    expect(found.missing ?? []).toEqual([])
  })

  it("moves the old people-notes.json map into the store as an about link, once", async () => {
    await telegramPeople(["101", "Rin Example"])
    await run("sync")
    const store = await openStore({ env })
    const person = (await subjectOf(store, "telegram:101").finally(() => store.close())).ref
    const uid = person.slice("person:".length)
    writeFileSync(
      join(root, "config", "people-notes.json"),
      JSON.stringify({ [uid]: join(vault, "People/Rin Example.md"), "999": join(vault, "Projects/Harbour.md") }),
    )

    await run("sync")
    const about = async () =>
      (await json("notes", "list", `about:"telegram:101"`)).items.filter(({ via }: { via: string }) => via === "about")
    expect(paths(await about())).toEqual(["People/Rin Example.md"])
    expect(JSON.parse(readFileSync(join(root, "state", "people-notes-imported.json"), "utf8"))).toEqual([uid])

    await run("sync")
    expect(await about()).toHaveLength(1)
  })

  it("searches by words alone when the model is not downloaded, and says why", async () => {
    await run("sync")
    const found = await json("search", "notes", "budget")
    expect(found.items).toMatchObject([{ path: "Projects/Lighthouse.md", found_by: ["words"] }])
    expect(found.missing).toEqual([{ field: "found_by", why: expect.stringMatching(/not downloaded/) }])
  })

  it("names the downloader when search skips meaning", async () => {
    await run("sync")
    const found = await json("search", "notes", "budget")
    expect(found.missing).toEqual([{ field: "found_by", why: expect.stringContaining("models download") }])
  })

  it("names the person a found note links", async () => {
    await run("sync")
    await telegramPeople(["102", "Kai Sample"])

    expect(await run("search", "notes", "harbour")).toMatch(/ {2}Kai Sample {2}person:\S+ {2}\(1\)/)
  })

  it("does not import a note memo exported", async () => {
    write("Inbox/From memo.md", "---\nmemo-id: 01SYNTHETIC\nmemo-hash: x\n---\nexported lighthouse\n")

    await run("sync")

    expect(paths((await json("search", "notes", "exported")).items)).toEqual([])
  })

  it("links a name no note has to the person, the moment someone by that name appears", async () => {
    await run("sync")
    expect((await json("notes", "list", `about:"person:nobody"`)).items).toEqual([])

    await telegramPeople(["102", "Kai Sample"])

    const { items } = await json("notes", "list", `about:"telegram:Kai Sample"`)
    expect(paths(items)).toEqual(["Projects/Harbour.md", "Projects/Lighthouse.md"])
    expect(items.map(({ via }: { via: string }) => via)).toEqual(["link", "link"])
  })

  it("lists the note about a person, and the notes linking that note", async () => {
    await telegramPeople(["101", "Rin Example"])
    await run("sync")

    const file = join(vault, "People/Rin Example.md")
    expect(await json("notes", "links", "add", "telegram:101", file, "--from-app")).toMatchObject({
      name: "Rin Example",
      files: [file],
    })

    const { items } = await json("notes", "list", `about:"telegram:Rin Example"`)
    expect(items.map(({ path, via }: { path: string; via: string }) => [path, via]).sort()).toEqual([
      ["People/Rin Example.md", "about"],
      ["Projects/Lighthouse.md", "through"],
    ])
  })

  it("leaves the note about a person to the owner: an agent is refused, --as-owner asks at a terminal", async () => {
    await telegramPeople(["101", "Rin Example"])
    await run("sync")
    env = { ...env, AI_AGENT: "claude-code" }
    const file = join(vault, "People/Rin Example.md")

    await expect(json("notes", "links", "add", "telegram:101", file)).rejects.toMatchObject({
      code: "permission_error",
    })
    for (const words of [
      ["add", "telegram:101", file],
      ["clear", "telegram:101"],
    ])
      await expect(json("notes", "links", ...words, "--as-owner")).rejects.toMatchObject({
        code: "confirmation_required",
      })
  })

  it("shows and clears the note files about a person, and refuses a file not imported yet", async () => {
    await telegramPeople(["101", "Rin Example"])
    await run("sync")
    await run("notes", "links", "add", "telegram:Rin Example", join(vault, "People/Rin Example.md"), "--from-app")

    expect(await run("notes", "links", "show", "telegram:101")).toBe(
      `Rin Example: ${join(vault, "People/Rin Example.md")}\n`,
    )
    expect((await json("notes", "links", "clear", "telegram:101", "--from-app")).files).toEqual([])
    expect((await json("notes", "links", "show", "telegram:101")).files).toEqual([])

    write("People/New.md", "not synced yet\n")
    await expect(
      run("notes", "links", "add", "telegram:101", join(vault, "People/New.md"), "--from-app"),
    ).rejects.toMatchObject({ code: "not_found", message: expect.stringContaining("files sync") })
  })

  it("lists the notes naming a person in a link two people's names fit", async () => {
    await telegramPeople(["102", "Kai Sample"], ["103", "Kai Sample"])
    await run("sync")

    const kai = await json("notes", "list", `about:"telegram:102"`)
    expect(kai.items.map(({ link_text }: { link_text: string }) => link_text)).toEqual(["Kai Sample", "Kai Sample"])
    expect(kai.items.map(({ path, via }: { path: string; via: string }) => [path, via]).sort()).toEqual([
      ["Projects/Harbour.md", "name"],
      ["Projects/Lighthouse.md", "name"],
    ])
  })

  it("names every heading a note links the subject under", async () => {
    write("Projects/Harbour.md", "Harbour plan, with [[Kai Sample#Budget]] and [[Kai Sample#Dates]].\n")
    await telegramPeople(["102", "Kai Sample"])
    await run("sync")

    const { items } = await json("notes", "list", `about:"telegram:102"`)
    expect(items.find(({ path }: { path: string }) => path === "Projects/Harbour.md").anchors).toEqual([
      "#Budget",
      "#Dates",
    ])
  })

  it("pages the notes linking a subject like any other list, and refuses a filter beside about:", async () => {
    await telegramPeople(["102", "Kai Sample"])
    await run("sync")

    await expect(json("notes", "list", 'about:"telegram:102"', "text:BUDGET")).rejects.toMatchObject({
      code: "validation_error",
    })
    expect(paths((await json("notes", "list", "text:BUDGET")).items)).toContain("Projects/Lighthouse.md")
    const first = await json("notes", "list", 'about:"telegram:102"', "--limit", "1")
    const second = await json("notes", "list", 'about:"telegram:102"', "--limit", "1", "--page", "2")
    expect([first.page, second.page.has_more]).toEqual([
      { mode: "page", limit: 1, has_more: true, next_page: 2 },
      false,
    ])
    expect(first.next[0]).toMatchObject({
      step: "page.next",
      args: { query: 'about:"telegram:102"', page: 2, limit: 1 },
    })
    expect(paths([...first.items, ...second.items])).toEqual(["Projects/Harbour.md", "Projects/Lighthouse.md"])
  })
})

describe("notes written in files", () => {
  it("adds, edits, lists and removes a note about a person, and exports it once", async () => {
    await telegramPeople(["101", "Rin Example"])
    const out = join(root, "exported")
    const ref = (await run("notes", "add", "Prefers mornings", "--subject", "telegram:Rin Example")).trim()
    const id = ref.slice("note:".length)

    expect((await json("notes", "list", `about:"telegram:101"`)).items.map((note: { id: string }) => note.id)).toEqual([
      id,
    ])
    const edited = await json(
      "notes",
      "edit",
      ref,
      "--revision",
      "1",
      "--text",
      "Prefers early mornings",
      "--export",
      out,
    )
    expect(edited).toMatchObject({ id, revision: 2, text: "Prefers early mornings" })
    expect(edited.export_path).toBe(join(out, "Prefers early mornings.md"))
    expect((await json("notes", "export", "--output-dir", out)).unchanged).toHaveLength(1)
    await expect(run("notes", "edit", ref, "--revision", "1", "--text", "stale")).rejects.toThrow(/changed/)

    await run("notes", "remove", ref)
    expect((await json("notes", "list", `about:"telegram:101"`)).items).toEqual([])
  })

  it("takes the text from --text or --text-file, and exports in either --format the same for links by reference", async () => {
    await telegramPeople(["101", "Rin Example"], ["102", "Kai Sample"])
    const about = ["--subject", "telegram:Rin Example", "--subject", "telegram:Kai Sample"]
    const plain = join(root, "plain")
    const added = await json("notes", "add", "--text", "Call Rin", "--title", "Call", ...about, "--export", plain)
    const markdown = await json(
      "notes",
      "add",
      "--text",
      "Call Rin",
      "--title",
      "Call",
      ...about,
      "--export",
      join(root, "md"),
      "--format",
      "markdown",
    )
    expect(added.text).toBe("Call Rin")
    const body = (path: string) => readFileSync(path, "utf8").replace(/memo-(id|hash): .*\n/g, "")
    expect(body(markdown.export_path)).toBe(body(added.export_path))
    expect(body(added.export_path)).toMatch(/\n- \[person:\d+\]\(person:\d+\)\n$/)

    const file = join(root, "edit.txt")
    writeFileSync(file, "Call Rin on Monday")
    const edited = await json(
      ...[
        "notes",
        "edit",
        added.ref,
        "--revision",
        "1",
        "--text-file",
        file,
        "--export",
        plain,
        "--format",
        "obsidian",
      ],
    )
    expect(edited).toMatchObject({ revision: 2, text: "Call Rin on Monday" })
    expect(readFileSync(edited.export_path, "utf8")).toContain("Call Rin on Monday")
  })

  it("notes export --format writes every note in the format given", async () => {
    await run("notes", "add", "Call Rin", "--title", "Call")
    const markdown = await json("notes", "export", "--output-dir", join(root, "md"), "--format", "markdown")
    const obsidian = await json("notes", "export", "--output-dir", join(root, "vault"), "--format", "obsidian")
    expect(markdown.written).toHaveLength(1)
    expect(obsidian.written).toHaveLength(1)
    expect(readFileSync(markdown.written[0], "utf8")).toContain("Call Rin")
  })

  it("every export writes the note's first --subject as a link too, as it does every later one", async () => {
    await telegramPeople(["101", "Rin Example"], ["102", "Kai Sample"])
    const about = ["--subject", "telegram:Rin Example", "--subject", "telegram:Kai Sample"]
    const added = await json("notes", "add", "Call Rin", ...about, "--export", join(root, "first"))
    const store = await openStore({ env })
    const people = await Promise.all(
      ["telegram:Rin Example", "telegram:Kai Sample"].map(async (name) => (await subjectOf(store, name)).ref),
    ).finally(() => store.close())
    const links = (path: string) => readFileSync(path, "utf8").match(/^- \[person:\d+\]/gm)
    const expected = people.map((ref) => `- [${ref}]`)
    expect(links(added.export_path)).toEqual(expected)
    const edited = await json(
      "notes",
      "edit",
      added.ref,
      "--revision",
      "1",
      "--text",
      "Call Rin back",
      "--export",
      join(root, "edited"),
    )
    expect(links(edited.export_path)).toEqual(expected)
    const exported = await json("notes", "export", "--output-dir", join(root, "all"))
    expect(links(exported.written[0])).toEqual(expected)
  })

  it("answers the note itself, so --json picks its fields, and refuses a field a note search lacks", async () => {
    const added = JSON.parse(await run("notes", "add", "Prefers tea", "--json=id,ref"))
    expect(added.item).toEqual({ id: expect.any(String), ref: `note:${added.item.id}` })
    // A field the answer lacks is refused by cli-core's run(), so these go through it.
    const unknown = await runCli(["notes", "show", added.item.ref, "--json=labels"], { env })
    expect(unknown.code).not.toBe(0)
    expect(unknown.err).toContain("output.unknown-field")
    const searched = JSON.parse(await run("search", "notes", "tea", "--json"))
    for (const { why } of searched.missing ?? []) expect(why).not.toMatch(/`tg models/)
    const text = await runCli(["search", "notes", "tea", "--json=text"], { env })
    expect(text.json()).toMatchObject({ error: { code: "validation_error", reason: "output.unknown-field" } })
  })

  it("reads a note from a file, and ties --account to --meeting only", async () => {
    const text = join(root, "note.txt")
    writeFileSync(text, "Bring the harbour keys\n")
    const added = await json("notes", "add", "--text-file", text)
    expect(added.text).toBe("Bring the harbour keys")
    await expect(run("notes", "add", "x", "--account", "telegram:1")).rejects.toThrow(/--account selects the account/)
    await expect(run("notes", "add", "x", "--meeting", "7")).rejects.toThrow(/give --account/)
    await expect(run("notes", "add", "x", "--meeting", "7", "--account", "zoom:me")).rejects.toMatchObject({
      code: "not_found",
    })
    await telegramPeople(["101", "Rin Example"])
    await expect(run("notes", "add", "x", "--meeting", "seven", "--account", "telegram:1")).rejects.toThrow(
      /the meeting's id/,
    )
    await expect(run("notes", "add", "x", "--meeting", "999", "--account", "telegram:1")).rejects.toThrow(
      /holds no meeting 999/,
    )
    await expect(run("notes", "add", "x", "--meeting", "7", "--account", "telegram")).rejects.toThrow(
      /provider:account/,
    )
  })

  it("refuses person:me while no person is marked as the owner", async () => {
    await expect(run("notes", "add", "x", "--subject", "person:me")).rejects.toMatchObject({
      details: { reason: "person.no-owner" },
    })
  })

  it("refuses to edit a file's note, which is edited in its file", async () => {
    await run("sync")
    const note = await json("notes", "show", join(vault, "Projects/Harbour.md"))
    await expect(run("notes", "edit", note.ref, "--revision", "1", "--text", "x")).rejects.toThrow(/edited in its file/)
  })
})
