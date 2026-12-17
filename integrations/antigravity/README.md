# Modie Antigravity Plugin Integration

First-class Antigravity plugin bundle providing ambient architectural governance and task lifecycle tools to Google Antigravity agents.

## Architecture

- Executes the compiled standalone MCP bundle (`dist/bin/mcp.js`) using environment-resolved `node`.
- Contains no hardcoded static host paths or forced `MODIE_CWD` working directory overrides.
- Ships a zero-dependency `PreToolUse` hook (`hooks.json` -> `hooks/resolve-workspace.mjs`) that injects the active conversation's workspace into Modie MCP tool calls and dynamic `modie://` resource reads per call, enabling deterministic multi-repository and multi-window usage without shared mutable state or altering permission handling for non-Modie MCP servers.

## Development & Dogfooding Workflow

By default, running `bun run install:global` from the repository root symlinks the global Antigravity plugin (`~/.gemini/config/plugins/modie`) to the stable `main` worktree (`~/.local/share/modie-main/integrations/antigravity`) so all other repositories stay on release builds.

To temporarily dogfood MCP or hook changes from your active development checkout:

```bash
# Rebuild dist/bin/ and point the global Antigravity plugin at this checkout
bun run build:bundle
bun run plugin:link
```

Then restart or reload the Modie MCP server from the Antigravity Customizations panel or session controls.

After editing sources, recompile before restarting the MCP server:

```bash
bun run build:bundle
```

When finished testing dev changes, switch the global plugin back to stable `main`:

```bash
bun run plugin:link:main
```

Check which channel is currently active with `bun run status:global`. See [CONTRIBUTING.md](../../CONTRIBUTING.md) for the full global install, dogfooding, and deterministic update workflow.
