import { execFileSync, spawnSync } from "node:child_process"
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it as vitestIt } from "vitest"

const root = join(import.meta.dirname, "..")
const devBin = join(root, "node_modules/@wirecat/cli-base/dist/dev/bin.js")
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

// bin/release takes the release lock with flock, which macOS and Windows do not ship.
const it = vitestIt.skipIf(spawnSync("sh", ["-c", "command -v flock"]).status !== 0)

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" })

const stub = (dir: string, name: string, body: string) => {
  writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`)
  chmodSync(join(dir, name), 0o755)
}

// npm has 0.1.2, so bin/release raises the version through a pull request. gh refuses to open it, which stops the run
// right after the release branch is pushed, before anything could publish.
const raised = (
  fragment: string,
  dated = "",
  releaseCheck = "",
  liveChecked = false,
  { taken = "0.1.2", args = [] as string[], changedSince = false, ownLevel = "" } = {},
) => {
  const work = mkdtempSync(join(tmpdir(), "release-level-"))
  dirs.push(work)
  const origin = join(work, "origin.git")
  const repo = join(work, "repo")
  const stubs = join(work, "bin")
  mkdirSync(stubs)
  git(work, "init", "-q", "--bare", "-b", "main", origin)
  git(work, "clone", "-q", origin, repo)
  mkdirSync(join(repo, "bin"))
  mkdirSync(join(repo, "config/wirecat"), { recursive: true })
  cpSync(join(root, "bin/release"), join(repo, "bin/release"))
  for (const file of ["release-lock.sh", "release-lock-info.mjs"])
    cpSync(join(root, "config/wirecat", file), join(repo, "config/wirecat", file))
  if (!liveChecked) {
    mkdirSync(join(repo, "kit"))
    writeFileSync(join(repo, "kit/.keep"), "")
  }
  mkdirSync(join(repo, "src"))
  mkdirSync(join(repo, "changes"))
  writeFileSync(
    join(repo, "package.json"),
    `${JSON.stringify(
      {
        name: "@example/acme-cli",
        version: dated ? "0.1.3" : taken,
        scripts: {
          ...(releaseCheck && { "release:check": releaseCheck }),
          ...(ownLevel && { "version:check": "node --experimental-strip-types scripts/version-level.ts" }),
        },
      },
      null,
      2,
    )}\n`,
  )
  writeFileSync(join(repo, "src/version.ts"), `export const VERSION = "${dated ? "0.1.3" : taken}"\n`)
  writeFileSync(
    join(repo, "CHANGELOG.md"),
    `# Changelog\n\n${dated}## ${taken} — 19.11.2026\n\n### Fixed\n\n- **One.** A fix.\n`,
  )
  writeFileSync(join(repo, "changes/.keep"), "")
  if (fragment) writeFileSync(join(repo, "changes/feat-pages.md"), fragment)
  if (ownLevel) {
    mkdirSync(join(repo, "scripts"))
    writeFileSync(join(repo, "scripts/version-level.ts"), `console.log(${JSON.stringify(ownLevel)})\n`)
  }
  git(repo, "add", "-A")
  git(repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "init")
  if (liveChecked) {
    mkdirSync(join(repo, "docs/dev"), { recursive: true })
    execFileSync("node", [devBin, "live", "record", "--script", "bin/live"], { cwd: repo })
    git(repo, "add", "-A")
    git(repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "live check")
  }
  if (changedSince) {
    writeFileSync(join(repo, "src/index.ts"), "export const changed = 1\n")
    git(repo, "add", "-A")
    git(repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "change")
  }
  git(repo, "tag", `v${taken}`)
  git(repo, "push", "-q", "origin", "main", `v${taken}`)

  stub(
    stubs,
    "pnpm",
    `echo "$*" >> "${join(work, "pnpm.log")}"\n[ "$1" = install ] && exit 0\n[ "$1 $2" = "exec cli-dev" ] && shift 2 && exec node "${devBin}" "$@"\n[ -n "${releaseCheck}" ] && exit 0\nexit 1`,
  )
  stub(
    stubs,
    "npm",
    `case "$*" in\n  *" versions "*) echo '["${taken}"]' ;;\n  "view @example/acme-cli version "*|"view @example/acme-cli@${taken} version "*) echo ${taken} ;;\n  *) exit 1 ;;\nesac`,
  )
  // With a live record, gh lands the version pull request, so the run goes on to what follows the raise.
  stub(
    stubs,
    "gh",
    liveChecked
      ? `echo "$*" >> "${join(work, "gh.log")}"
case "$*" in
  "pr create "*) echo https://github.com/example/acme-cli/pull/1 ;;
  *mergeStateStatus*) echo CLEAN ;;
  "pr merge "*) git push -q origin "$(git for-each-ref --format='%(refname:short)' refs/heads/release/ | head -1):main" ;;
  *) exit 1 ;;
esac`
      : "exit 1",
  )
  mkdirSync(join(work, ".claude/bin"), { recursive: true })
  stub(join(work, ".claude/bin"), "wait-checks", "exit 0")
  const run = spawnSync("sh", ["bin/release", ...args], {
    cwd: repo,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${stubs}:${process.env.PATH}`,
      HOME: work,
      XDG_RUNTIME_DIR: work,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
    },
  })
  const branches = git(origin, "branch", "--format=%(refname:short)").split("\n").filter(Boolean)
  const ghCalls = () => readFileSync(join(work, "gh.log"), "utf8")
  const pnpmCalls = () => readFileSync(join(work, "pnpm.log"), "utf8").split("\n").filter(Boolean)
  return {
    run,
    branches,
    ghCalls,
    pnpmCalls,
    show: (branch: string, file: string) => git(origin, "show", `${branch}:${file}`),
  }
}

it("raises a taken version to the level its changes/ fragments need: a break is a minor", () => {
  const { run, branches, show } = raised("### Removed\n\n- **Pages.** Pages are no longer written.\n")
  expect(run.stdout).toContain("0.1.2 is already on npm — publishing 0.2.0 instead")
  expect(branches).toContain("release/0.2.0")
  expect(JSON.parse(show("release/0.2.0", "package.json")).version).toBe("0.2.0")
  expect(show("release/0.2.0", "src/version.ts")).toContain('VERSION = "0.2.0"')
  expect(show("release/0.2.0", "CHANGELOG.md")).toMatch(/## 0\.2\.0 — [\d.]+\n\n### Removed\n\n- \*\*Pages\.\*\*/)
})

it("keeps a patch for fragments that only fix", () => {
  const { run, branches } = raised("### Fixed\n\n- **Two.** Another fix.\n")
  expect(run.stdout).toContain("publishing 0.1.3 instead")
  expect(branches).toContain("release/0.1.3")
})

it("follows a taken x.y.0 with a patch when the fragments only add", () => {
  const { run, branches } = raised("### Added\n\n- **Pages.** Pages are written.\n", "", "", false, { taken: "0.2.0" })
  expect(run.stdout).toContain("0.2.0 is already on npm — publishing 0.2.1 instead")
  expect(branches).toContain("release/0.2.1")
})

it("raises the minor for an addition only with --minor", () => {
  const fragment = "### Added\n\n- **Pages.** Pages are written.\n"
  const { run, branches } = raised(fragment, "", "", false, { taken: "0.2.0", args: ["--minor"] })
  expect(run.stdout).toContain("0.2.0 is already on npm — publishing 0.3.0 instead")
  expect(branches).toContain("release/0.3.0")
})

it("raises a version dated by hand when the fragments merged since need more", () => {
  const { run, branches, show } = raised(
    "### Removed\n\n- **Pages.** Pages are no longer written.\n",
    "## 0.1.3 — 20.11.2026\n\n### Fixed\n\n- **Two.** Another fix.\n\n",
  )
  expect(run.stdout).toContain("the changes/ fragments need 0.2.0 — publishing it instead of 0.1.3")
  expect(branches).toContain("release/0.2.0")
  expect(JSON.parse(show("release/0.2.0", "package.json")).version).toBe("0.2.0")
  expect(show("release/0.2.0", "CHANGELOG.md")).toMatch(/## 0\.2\.0 — 20\.11\.2026\n\n### Fixed[\s\S]*### Removed/)
})

it("leaves the tests to release.yml and runs the other checks before it starts the release run", () => {
  const { run, pnpmCalls } = raised(
    "",
    "## 0.1.3 — 20.11.2026\n\n### Fixed\n\n- **Two.** Another fix.\n\n",
    "pnpm lint && pnpm test:coverage && pnpm test:matrix:check && pnpm docs:check",
  )
  expect(run.stdout).toContain("== checks for 0.1.3 ==")
  expect(pnpmCalls()).toEqual(expect.arrayContaining(["lint", "docs:check"]))
  expect(pnpmCalls()).not.toContain("test:coverage")
  expect(pnpmCalls()).not.toContain("test:matrix:check")
  expect(pnpmCalls()).not.toContain("release:check")
})

it("takes the level from the CLI's own scripts/version-level.ts when its version:check runs it", () => {
  const { run, branches } = raised("### Added\n\n- **Pages.** Pages are written.\n", "", "", false, {
    ownLevel: "0.2.0",
  })
  expect(run.stdout).toContain("0.1.2 is already on npm — publishing 0.2.0 instead")
  expect(branches).toContain("release/0.2.0")
})

it("lets a raise that changed only the number pass on the earlier version's live check", () => {
  const { run } = raised("### Removed\n\n- **Pages.** Pages are no longer written.\n", "", "pnpm lint", true)
  expect(run.stdout).toContain("publishing 0.2.0 instead")
  expect(run.stdout).toContain("by 0.1.2's record: only the version number changed since")
  expect(run.stdout).toContain("== checks for 0.2.0 ==")
})

it("stops a raised version whose code changed since its live check before it starts the release run", () => {
  const { run, ghCalls } = raised("### Removed\n\n- **Pages.** Pages are no longer written.\n", "", "pnpm lint", true, {
    changedSince: true,
  })
  expect(run.stdout).toContain("publishing 0.2.0 instead")
  expect(run.stderr).toContain("no live check recorded for 0.2.0")
  expect(run.status).not.toBe(0)
  expect(run.stdout).not.toContain("== checks for 0.2.0 ==")
  expect(ghCalls()).not.toMatch(/^(run|workflow) /m)
})
