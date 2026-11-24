/**
 * Shared MCP stdio transport startup helper used by both the standalone
 * `modie-mcp` binary and the `modie mcp` CLI subcommand.
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createModieMcpServer } from "./server.ts";

export interface StartMcpStdioServerOptions {
  /**
   * Explicit workspace root directory override (takes precedence over MODIE_CWD).
   */
  cwd?: string;

  /**
   * Fallback workspace directory used when neither `cwd` nor `MODIE_CWD` is set.
   */
  fallbackCwd?: string;

  /**
   * Optional stderr sink for diagnostics.
   */
  stderr?: (msg: string) => void;

  /**
   * Keep the returned promise pending after connecting (used by CLI subcommand runner).
   */
  keepAlive?: boolean;
}

/**
 * Initializes the Modie MCP server, binds stdio transport and lifecycle signal handlers,
 * and connects the server.
 */
export async function startMcpStdioServer(
  options: StartMcpStdioServerOptions = {},
): Promise<void> {
  const envCwd = process.env.MODIE_CWD?.trim();
  const resolvedCwd =
    options.cwd || (envCwd ? envCwd : options.fallbackCwd || process.cwd());
  const server = createModieMcpServer({
    cwd: resolvedCwd,
    stderr: options.stderr,
  });
  const transport = new StdioServerTransport();

  const cleanup = () => {
    process.exit(0);
  };

  transport.onclose = cleanup;
  process.stdin.on("close", cleanup);
  process.stdin.on("end", cleanup);
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);

  await server.connect(transport);
  if (options.keepAlive) {
    return new Promise<void>(() => {});
  }
}
