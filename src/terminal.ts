import type { Command } from "commander"

/** Whether a person is at the terminal, and how files asks them; a test hands both in through `createProgram`. */
export interface Terminal {
  present: boolean
  answer?: (question: string) => Promise<string | null> | string | null
}

const terminals = new WeakMap<Command, Terminal>()
let processTerminal = (): Terminal => ({ present: Boolean(process.stdin.isTTY && process.stdout.isTTY) })

/** The test sandbox's: a suite's runs stand for the owner at a terminal unless a test hands in another. */
export const assumeTerminal = (terminal: Terminal): void => {
  processTerminal = () => terminal
}

export const provideTerminal = (program: Command, terminal: Terminal | undefined): void => {
  terminals.set(program, terminal ?? processTerminal())
}

export const terminalOf = (command: Command): Terminal => {
  let root = command
  while (root.parent) root = root.parent
  return terminals.get(root) ?? { present: false }
}
