# Local Development, Global Install & Dogfooding

Modie supports a split-channel local installation so you can use bare `modie` across all your projects on stable **`main`**, while dogfooding your **current branch's latest complete build** inside this repository—without breaking the CLI during uncommitted WIP edits.

## Architecture

| Surface | Inside this repo (dogfooding) | Outside this repo (other projects) |
| :--- | :--- | :--- |
| **`modie` CLI** | `<repo>/dist/bin/bin.js` (current branch build) | `~/.local/share/modie-main/dist/bin/bin.js` (`main`) |
| **`modie-mcp` binary** | `<repo>/dist/bin/mcp.js` (current branch build) | `~/.local/share/modie-main/dist/bin/mcp.js` (`main`) |
| **Antigravity plugin** | Defaults to `main`; switch to dev on demand via `bun run plugin:link` | `~/.local/share/modie-main/integrations/antigravity` (`main`) |

### Why a detached `main` worktree?

The stable channel lives in a detached Git worktree (`git worktree add --detach ~/.local/share/modie-main main`). Because its `HEAD` is detached rather than checking out the `main` branch directly, `git checkout main` in your primary checkout continues to work normally when cutting releases.

## First-Time Setup

Ensure `~/.local/bin` is on your `PATH`, then run:

```bash
bun run install:global
```

This single idempotent command:

1. Creates (or updates) the detached `main` worktree at `~/.local/share/modie-main`, installs dependencies if `bun.lock` changed, and compiles `dist/bin/`.
2. Builds the current checkout's `dist/bin/`.
3. Installs executable dispatchers at `~/.local/bin/modie` and `~/.local/bin/modie-mcp`.
4. Links the global Antigravity plugin (`~/.gemini/config/plugins/modie`) to `~/.local/share/modie-main/integrations/antigravity` (stable `main`).
5. Installs managed Git sync hooks (`post-commit`, `post-merge`, `post-checkout`, `post-rewrite`) inside `.git/hooks/` to keep builds updated automatically.

Verify everything at any time with:

```bash
bun run status:global
```

## Day-to-Day Dogfooding Workflow

### Using the CLI (`modie`)

Just run `modie` directly—no `bun modie` prefix required:

```bash
# Inside this repo -> uses <repo>/dist/bin/bin.js (last complete build)
modie backlog
modie context src/interfaces/cli

# In any other project -> uses ~/.local/share/modie-main/dist/bin/bin.js (main)
cd ~/projects/other-repo
modie backlog
```

- **Mid-WIP safety:** Because `modie` executes the compiled `dist/bin/bin.js` bundle rather than live `src/*.ts`, editing files in `src/` will never break `modie` mid-refactor.
- **Refreshing your dogfood build mid-WIP:** Whenever you want to test uncommitted changes via `modie`, run:
  ```bash
  bun run build:bundle
  ```
- **Live unbundled TypeScript escape hatch:** `bun modie <args>` still runs `src/interfaces/cli/bin.ts` directly via Bun without rebuilding `dist/`.
- **Channel overrides:** Override automatic directory detection for a single command with `MODIE_CHANNEL`:
  ```bash
  # Test your current dev build against another repository
  MODIE_CHANNEL=dev modie backlog

  # Run stable main inside this repository for comparison
  MODIE_CHANNEL=main modie backlog
  ```

### Dogfooding the Antigravity MCP Plugin

By default, `~/.gemini/config/plugins/modie` points to stable `main` so all Antigravity windows across your repositories stay on a release build.

When working on MCP server tools, resources, hooks, or plugin rules:

```bash
# 1. Rebuild your dev bundle and point Antigravity at this checkout
bun run build:bundle
bun run plugin:link
```

Then restart/reload the Modie MCP server from the Antigravity Customizations panel.

When finished testing MCP changes, switch back to stable `main`:

```bash
bun run plugin:link:main
```

Then restart/reload the Modie MCP server again.

## How Deterministic Updates Work

Managed blocks in `.git/hooks/{post-commit,post-merge,post-checkout,post-rewrite}` run `bun run sync:global` automatically (with recursion protection via `MODIE_SYNC_RUNNING=1`):

- **Updating your dev dogfood build:** On commits, merges, rebases, and branch checkouts (skipped for single-file checkouts), `dist/bin/` is rebuilt if `HEAD` changed. If a bundle fails, the hook warns on `stderr` without failing the Git command and preserves the previous working `dist/bin/`.
- **Updating the global stable (`main`) install:** Whenever `refs/heads/main` moves (e.g., merging `dev` into `main` or pulling `main`), the hook detects the SHA change against `~/.local/share/modie-main/dist/.built-commit`, updates the detached worktree to the new `main`, runs `bun install --frozen-lockfile` only if `bun.lock` changed, and rebuilds `dist/bin/`.
- **Manual sync:** Run `bun run sync:global` at any time to force-check `main` and rebuild the dev bundle.

### Releasing `dev` to `main`

A normal fast-forward or merge to `main` updates your global install automatically:

```bash
git checkout main
git merge dev
# post-merge hook automatically updates ~/.local/share/modie-main to the new main commit!
git checkout dev
```

*(If Antigravity is currently running the `main` MCP server, restart/reload the Modie MCP server once after updating `main` so the long-lived stdio process picks up the new `dist/bin/mcp.js`.)*

## Verification & Maintenance Commands

| Command | Purpose |
| :--- | :--- |
| `bun run install:global` | Full setup/repair of `main` worktree, dispatchers, plugin link (`main`), and Git hooks |
| `bun run sync:global` | Sync `main` worktree (if `main` moved) and rebuild dev `dist/bin/` |
| `bun run status:global` | Inspect active CLI path, `main` vs dev build commits, plugin channel, and hooks |
| `bun run plugin:link` | Switch Antigravity plugin symlink to this dev checkout |
| `bun run plugin:link:main` | Switch Antigravity plugin symlink back to stable `main` |
| `bun run uninstall:global` | Remove `~/.local/bin/modie*`, managed Git hook blocks, and `~/.local/share/modie-main` |
| `bun run verify` | Run full repository verification (typecheck, tests, lint, citations, circular deps, knip, plugin) |

### Environment Overrides

`scripts/global-install.ts` respects optional environment overrides if you prefer custom paths:

- `MODIE_BIN_DIR` (default: `~/.local/bin`)
- `MODIE_STABLE_DIR` (default: `~/.local/share/modie-main`)
- `MODIE_PLUGIN_LINK` (default: `~/.gemini/config/plugins/modie`)
