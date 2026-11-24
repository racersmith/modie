#!/usr/bin/env node
/**
 * Standalone executable entrypoint for the Modie Model Context Protocol (MCP) server.
 * Communicates via JSON-RPC over standard input/output (stdio) transport.
 */

import { startMcpStdioServer } from "./stdio.ts";

export async function runMcpServer(cwd?: string): Promise<void> {
  await startMcpStdioServer({ cwd });
}

if (
  import.meta.main ||
  process.argv[1]?.endsWith("mcp.js") ||
  process.argv[1]?.endsWith("bin.ts")
) {
  runMcpServer().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Modie MCP Server Error: ${message}\n`);
    process.exit(1);
  });
}
