import { appendFileSync } from "node:fs"
import { createProgram as createSharedProgram, provide } from "@wirecat/cli-core/cli"
import type { Command } from "commander"
import { definition, type FilesEnvironment } from "../program.js"
import { provideTerminal } from "../terminal.js"

const GIVEN = new Set(["cli", "env", "config"])

/** The line cli-core's run() appends for the test matrix (its logParsedArgv, not exported): path and long options. */
const logParsedArgv = (file: string, action: Command): void => {
  const words: string[] = []
  const options: string[] = []
  for (let at: Command | null = action; at; at = at.parent) {
    if (at.parent) words.unshift(at.name())
    for (const option of at.options) {
      const key = option.attributeName()
      if (at.getOptionValueSource(key) !== "cli" || !option.long) continue
      if (option.negate === (at.getOptionValue(key) === false)) options.push(option.long)
    }
  }
  appendFileSync(file, `${JSON.stringify({ command: words.join(" "), options })}\n`)
}

/**
 * What cli-core's run() does before a command's action and a test that parses words itself would miss: a flag the root
 * and the command both declare (`--dry-run`, `--yes`) is the command's too. Copied from cli-core's
 * shareShadowedOptions, which it does not export.
 */
const shareShadowedOptions = (action: Command): void => {
  const ancestors: Command[] = []
  for (let at = action.parent; at; at = at.parent) ancestors.push(at)
  for (const option of action.options) {
    const key = option.attributeName()
    if (GIVEN.has(action.getOptionValueSource(key) ?? "")) continue
    const holder = ancestors.find((one) => GIVEN.has(one.getOptionValueSource(key) ?? ""))
    if (!holder) continue
    const value = holder.getOptionValue(key)
    if (typeof value === "boolean" && !option.required && !option.optional)
      action.setOptionValueWithSource(key, value, "cli")
    else if (typeof value === "string" && (option.required || option.optional))
      (action as unknown as NodeJS.EventEmitter).emit(`option:${option.name()}`, value)
  }
}

/**
 * The program as run() builds it, with the run's environment provided, for a test that parses words itself and sees a
 * failure as the error thrown, not as stderr and an exit code. Text unless --json, as at a terminal.
 */
export const programFor = (options: FilesEnvironment = {}): Command => {
  const program = createSharedProgram(definition(options))
  // Commander copies exitOverride only to a command made after it, and these were built on a root of their own.
  const throwing = (command: Command): void => {
    command.exitOverride()
    for (const child of command.commands) throwing(child)
  }
  throwing(program)
  program.hook("preAction", (_root, action) => {
    shareShadowedOptions(action)
    const log = (options.env ?? process.env).FILES_TEST_ARGV_LOG
    if (log) logParsedArgv(log, action)
  })
  provide(program, { tty: true, ...options })
  provideTerminal(program, options.terminal)
  const parse = program.parseAsync.bind(program)
  // run() reads `--json=a,b` as --json and the root's fields, before commander sees it.
  program.parseAsync = (argv, parseOptions) => {
    const words = [...(argv ?? [])].flatMap((word) => {
      if (!word.startsWith("--json=")) return [word]
      program.setOptionValueWithSource("fields", word.slice("--json=".length), "cli")
      return ["--json"]
    })
    return parse(words, parseOptions)
  }
  return program
}
