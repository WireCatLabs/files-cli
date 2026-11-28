import type { AgentRun } from "@wirecat/cli-core/cli"

/** The agent a test names in AI_AGENT to stand for a command an MCP server runs for an agent. */
export const MCP_AGENT = "files-mcp-test"

/** What an MCP server hands the command it runs for an agent: the run is the agent's, whatever the environment says. */
export const overMcp = (env: NodeJS.ProcessEnv): { agent?: AgentRun } =>
  env.AI_AGENT === MCP_AGENT ? { agent: { result: () => undefined, failure: () => undefined } } : {}
