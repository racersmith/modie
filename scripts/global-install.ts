#!/usr/bin/env bun
/**
 * Manages the local global Modie installation, detached `main` worktree,
 * PATH dispatchers (`modie`, `modie-mcp`), Antigravity plugin symlink,
 * and deterministic Git sync hooks.
 */

import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const DEV_REPO = resolve(import.meta.dir, "..");
const HOME = homedir();
const BIN_DIR = process.env.MODIE_BIN_DIR?.trim() || join(HOME, ".local", "bin");
const STABLE_DIR =
  process.env.MODIE_STABLE_DIR?.trim() ||
  join(HOME, ".local", "share", "modie-main");
const PLUGIN_LINK_PATH =
  process.env.MODIE_PLUGIN_LINK?.trim() ||
  join(HOME, ".gemini", "config", "plugins", "modie");

const BUILT_COMMIT_FILE = join("dist", ".built-commit");
const LOCK_HASH_FILE = join("dist", ".lock-hash");

const HOOK_NAMES = [
  "post-commit",
  "post-merge",
  "post-checkout",
  "post-rewrite",
] as const;
const HOOK_START = "# >>> modie-global-sync >>>";
const HOOK_END = "# <<< modie-global-sync <<<";

interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

function runSync(
  cmd: string[],
  options: { cwd?: string; env?: Record<string, string | undefined> } = {},
): CommandResult {
  const proc = Bun.spawnSync(cmd, {
    cwd: options.cwd ?? DEV_REPO,
    env: {
      ...process.env,
      PATH: `${join(HOME, ".bun", "bin")}:${BIN_DIR}:${process.env.PATH ?? ""}`,
      MODIE_SYNC_RUNNING: "1",
      ...options.env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });

  return {
    exitCode: proc.exitCode,
    stdout: proc.stdout.toString().trim(),
    stderr: proc.stderr.toString().trim(),
  };
}

function git(args: string[], cwd: string = DEV_REPO): CommandResult {
  return runSync(["git", ...args], { cwd });
}

function gitOrThrow(args: string[], cwd: string = DEV_REPO): string {
  const res = git(args, cwd);
  if (res.exitCode !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed in ${cwd}: ${res.stderr || res.stdout}`,
    );
  }
  return res.stdout;
}

function readTrimmed(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf8").trim() || null;
  } catch {
    return null;
  }
}

function hashFile(filePath: string): string | null {
  try {
    const content = readFileSync(filePath);
    return createHash("sha256").update(content).digest("hex");
  } catch {
    return null;
  }
}

function hasCompiledBundles(repoDir: string): boolean {
  return (
    existsSync(join(repoDir, "dist", "bin", "bin.js")) &&
    existsSync(join(repoDir, "dist", "bin", "mcp.js")) &&
    existsSync(join(repoDir, "dist", "bin", "instructions.md"))
  );
}

function writeBuildStamps(repoDir: string, commitSha: string): void {
  mkdirSync(join(repoDir, "dist"), { recursive: true });
  writeFileSync(join(repoDir, BUILT_COMMIT_FILE), `${commitSha}\n`, "utf8");
  const lockHash = hashFile(join(repoDir, "bun.lock"));
  if (lockHash) {
    writeFileSync(join(repoDir, LOCK_HASH_FILE), `${lockHash}\n`, "utf8");
  }
}

function buildBundles(repoDir: string): CommandResult {
  return runSync(["bun", "run", "build:bundle"], { cwd: repoDir });
}

function ensureMainWorktree(): { updated: boolean; sha: string } {
  const mainSha = gitOrThrow(["rev-parse", "--verify", "main"]);
  const worktreeExists = existsSync(join(STABLE_DIR, ".git"));

  if (!worktreeExists) {
    mkdirSync(dirname(STABLE_DIR), { recursive: true });
    gitOrThrow(["worktree", "add", "--detach", STABLE_DIR, "main"]);
  }

  const builtSha = readTrimmed(join(STABLE_DIR, BUILT_COMMIT_FILE));
  const bundlesPresent = hasCompiledBundles(STABLE_DIR);

  if (worktreeExists && builtSha === mainSha && bundlesPresent) {
    return { updated: false, sha: mainSha };
  }

  if (worktreeExists) {
    gitOrThrow(["checkout", "--quiet", "--detach", "main"], STABLE_DIR);
  }

  const currentLockHash = hashFile(join(STABLE_DIR, "bun.lock"));
  const previousLockHash = readTrimmed(join(STABLE_DIR, LOCK_HASH_FILE));
  const needsInstall =
    !existsSync(join(STABLE_DIR, "node_modules")) ||
    (currentLockHash !== null && currentLockHash !== previousLockHash);

  if (needsInstall) {
    const installRes = runSync(["bun", "install", "--frozen-lockfile"], {
      cwd: STABLE_DIR,
    });
    if (installRes.exitCode !== 0) {
      throw new Error(
        `Failed to install dependencies in ${STABLE_DIR}: ${installRes.stderr || installRes.stdout}`,
      );
    }
  }

  const buildRes = buildBundles(STABLE_DIR);
  if (buildRes.exitCode !== 0) {
    throw new Error(
      `Failed to build bundles in ${STABLE_DIR}: ${buildRes.stderr || buildRes.stdout}`,
    );
  }

  writeBuildStamps(STABLE_DIR, mainSha);
  return { updated: true, sha: mainSha };
}

function syncDevBuild(options: { force: boolean; softFail: boolean }): {
  updated: boolean;
  failed: boolean;
  sha: string;
} {
  const headSha = gitOrThrow(["rev-parse", "--verify", "HEAD"]);
  const builtSha = readTrimmed(join(DEV_REPO, BUILT_COMMIT_FILE));
  const bundlesPresent = hasCompiledBundles(DEV_REPO);

  if (!options.force && builtSha === headSha && bundlesPresent) {
    return { updated: false, failed: false, sha: headSha };
  }

  const buildRes = buildBundles(DEV_REPO);
  if (buildRes.exitCode !== 0) {
    if (options.softFail) {
      process.stderr.write(
        `[modie-sync] Dev bundle failed; keeping previous dist/ build.\n`,
      );
      return { updated: false, failed: true, sha: headSha };
    }
    throw new Error(
      `Failed to build dev bundles in ${DEV_REPO}: ${buildRes.stderr || buildRes.stdout}`,
    );
  }

  writeBuildStamps(DEV_REPO, headSha);
  return { updated: true, failed: false, sha: headSha };
}

function createDispatcherScript(bundleRelativePath: string): string {
  const escapedDev = DEV_REPO.replace(/"/g, '\\"');
  const escapedStable = STABLE_DIR.replace(/"/g, '\\"');
  const escapedBin = BIN_DIR.replace(/"/g, '\\"');

  return `#!/usr/bin/env bash
set -euo pipefail

# Managed by scripts/global-install.ts
# Dispatches to the local dev build inside the Modie repo, and stable \`main\` everywhere else.
# Override channel with MODIE_CHANNEL=dev or MODIE_CHANNEL=main.

DEV_REPO="${escapedDev}"
STABLE_DIR="${escapedStable}"
BUNDLE_REL="${bundleRelativePath}"
CHANNEL="\${MODIE_CHANNEL:-auto}"

resolve_target() {
  if [ "$CHANNEL" = "dev" ]; then
    printf '%s\\n' "$DEV_REPO/$BUNDLE_REL"
    return
  fi
  if [ "$CHANNEL" = "main" ]; then
    printf '%s\\n' "$STABLE_DIR/$BUNDLE_REL"
    return
  fi

  local cwd_real
  cwd_real="$(pwd -P)"
  case "$cwd_real/" in
    "$DEV_REPO/"*)
      if [ -f "$DEV_REPO/$BUNDLE_REL" ]; then
        printf '%s\\n' "$DEV_REPO/$BUNDLE_REL"
        return
      fi
      ;;
  esac

  printf '%s\\n' "$STABLE_DIR/$BUNDLE_REL"
}

TARGET="$(resolve_target)"
if [ ! -f "$TARGET" ]; then
  echo "modie: compiled bundle not found at $TARGET" >&2
  echo "Run 'bun run install:global' in $DEV_REPO to rebuild." >&2
  exit 1
fi

if command -v node >/dev/null 2>&1; then
  exec node "$TARGET" "$@"
elif [ -x "${escapedBin}/node" ]; then
  exec "${escapedBin}/node" "$TARGET" "$@"
elif command -v bun >/dev/null 2>&1; then
  exec bun "$TARGET" "$@"
elif [ -x "$HOME/.bun/bin/bun" ]; then
  exec "$HOME/.bun/bin/bun" "$TARGET" "$@"
else
  echo "modie: neither 'node' nor 'bun' was found on PATH." >&2
  exit 1
fi
`;
}

function installDispatchers(): void {
  mkdirSync(BIN_DIR, { recursive: true });

  const modiePath = join(BIN_DIR, "modie");
  writeFileSync(modiePath, createDispatcherScript("dist/bin/bin.js"), "utf8");
  chmodSync(modiePath, 0o755);

  const mcpPath = join(BIN_DIR, "modie-mcp");
  writeFileSync(mcpPath, createDispatcherScript("dist/bin/mcp.js"), "utf8");
  chmodSync(mcpPath, 0o755);
}

function linkPlugin(channel: "main" | "dev"): string {
  const baseDir = channel === "main" ? STABLE_DIR : DEV_REPO;
  const targetDir = join(baseDir, "integrations", "antigravity");

  if (!existsSync(targetDir)) {
    throw new Error(`Antigravity plugin directory not found at ${targetDir}`);
  }

  mkdirSync(dirname(PLUGIN_LINK_PATH), { recursive: true });
  try {
    lstatSync(PLUGIN_LINK_PATH);
    unlinkSync(PLUGIN_LINK_PATH);
  } catch {
    // Does not exist yet
  }

  symlinkSync(targetDir, PLUGIN_LINK_PATH);
  return targetDir;
}

function getHooksDir(): string {
  const commonDir = gitOrThrow(["rev-parse", "--git-common-dir"]);
  return resolve(DEV_REPO, commonDir, "hooks");
}

function buildHookBlock(hookName: (typeof HOOK_NAMES)[number]): string {
  const escapedDev = DEV_REPO.replace(/"/g, '\\"');
  const checkoutGuard =
    hookName === "post-checkout" ? '  if [ "${3:-1}" != "0" ]; then\n' : "";
  const checkoutEnd = hookName === "post-checkout" ? "  fi\n" : "";
  const indent = hookName === "post-checkout" ? "    " : "  ";

  return `${HOOK_START}
if [ -z "\${MODIE_SYNC_RUNNING:-}" ]; then
${checkoutGuard}${indent}PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH"
${indent}if command -v bun >/dev/null 2>&1; then
${indent}  bun "${escapedDev}/scripts/global-install.ts" sync --from-hook "${hookName}" || true
${indent}fi
${checkoutEnd}fi
${HOOK_END}`;
}

function upsertManagedBlock(existing: string, block: string): string {
  const escapedStart = HOOK_START.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedEnd = HOOK_END.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escapedStart}[\\s\\S]*?${escapedEnd}`, "m");

  if (pattern.test(existing)) {
    return existing.replace(pattern, block);
  }

  const trimmed = existing.trimEnd();
  if (!trimmed) {
    return `#!/usr/bin/env bash\n\n${block}\n`;
  }
  return `${trimmed}\n\n${block}\n`;
}

function removeManagedBlock(existing: string): string {
  const escapedStart = HOOK_START.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedEnd = HOOK_END.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`\\n*${escapedStart}[\\s\\S]*?${escapedEnd}\\n*`, "m");
  return existing.replace(pattern, "\n").trim();
}

function installGitHooks(): string[] {
  const hooksDir = getHooksDir();
  mkdirSync(hooksDir, { recursive: true });
  const installed: string[] = [];

  for (const hookName of HOOK_NAMES) {
    const hookPath = join(hooksDir, hookName);
    const existing = existsSync(hookPath) ? readFileSync(hookPath, "utf8") : "";
    const updated = upsertManagedBlock(existing, buildHookBlock(hookName));
    writeFileSync(hookPath, updated, "utf8");
    chmodSync(hookPath, 0o755);
    installed.push(hookName);
  }

  return installed;
}

function uninstallGitHooks(): void {
  const hooksDir = getHooksDir();
  for (const hookName of HOOK_NAMES) {
    const hookPath = join(hooksDir, hookName);
    if (!existsSync(hookPath)) continue;
    const existing = readFileSync(hookPath, "utf8");
    if (!existing.includes(HOOK_START)) continue;
    const cleaned = removeManagedBlock(existing);
    if (!cleaned || cleaned === "#!/usr/bin/env bash" || cleaned === "#!/bin/sh") {
      unlinkSync(hookPath);
    } else {
      writeFileSync(hookPath, `${cleaned}\n`, "utf8");
    }
  }
}

function readPluginStatus(): { target: string | null; channel: string } {
  try {
    const target = readlinkSync(PLUGIN_LINK_PATH);
    if (target.startsWith(STABLE_DIR)) {
      return { target, channel: "main (stable)" };
    }
    if (target.startsWith(DEV_REPO)) {
      return { target, channel: "dev (local checkout)" };
    }
    return { target, channel: "custom" };
  } catch {
    return { target: null, channel: "not linked" };
  }
}

function printStatus(): void {
  const mainSha = git(["rev-parse", "--short", "main"]).stdout || "unknown";
  const mainFullSha = git(["rev-parse", "main"]).stdout || "";
  const stableBuiltSha = readTrimmed(join(STABLE_DIR, BUILT_COMMIT_FILE));
  const stableInSync =
    stableBuiltSha !== null &&
    stableBuiltSha === mainFullSha &&
    hasCompiledBundles(STABLE_DIR);

  const devBranch =
    git(["rev-parse", "--abbrev-ref", "HEAD"]).stdout || "unknown";
  const devSha = git(["rev-parse", "--short", "HEAD"]).stdout || "unknown";
  const devFullSha = git(["rev-parse", "HEAD"]).stdout || "";
  const devBuiltSha = readTrimmed(join(DEV_REPO, BUILT_COMMIT_FILE));
  const devBundlesReady = hasCompiledBundles(DEV_REPO);

  const whichModie = runSync(["which", "modie"]).stdout || "(not on PATH)";
  const plugin = readPluginStatus();

  const hooksDir = getHooksDir();
  const activeHooks = HOOK_NAMES.filter((name) => {
    const p = join(hooksDir, name);
    return existsSync(p) && readFileSync(p, "utf8").includes(HOOK_START);
  });

  const lines = [
    "Modie Global Install Status",
    "===========================",
    `CLI on PATH     : ${whichModie}`,
    `Dispatchers     : ${join(BIN_DIR, "modie")}, ${join(BIN_DIR, "modie-mcp")}`,
    `Stable (main)   : ${STABLE_DIR}`,
    `  branch main   : ${mainSha}`,
    `  built commit  : ${stableBuiltSha ? stableBuiltSha.slice(0, 7) : "none"} (${stableInSync ? "in sync" : "out of sync"})`,
    `Dev (dogfood)   : ${DEV_REPO}`,
    `  active branch : ${devBranch} @ ${devSha}`,
    `  built commit  : ${devBuiltSha ? devBuiltSha.slice(0, 7) : "untracked"} (${devBundlesReady ? (devBuiltSha === devFullSha ? "in sync" : "built / ahead or WIP") : "missing"})`,
    `Antigravity MCP : ${plugin.channel}${plugin.target ? ` -> ${plugin.target}` : ""}`,
    `Git sync hooks  : ${activeHooks.length > 0 ? activeHooks.join(", ") : "none"}`,
  ];

  process.stdout.write(`${lines.join("\n")}\n`);
}

function handleInstall(): void {
  const stable = ensureMainWorktree();
  const dev = syncDevBuild({ force: true, softFail: false });
  installDispatchers();
  const pluginTarget = linkPlugin("main");
  const hooks = installGitHooks();

  process.stderr.write(
    [
      `[modie-install] Stable main worktree ready at ${STABLE_DIR} (${stable.sha.slice(0, 7)})`,
      `[modie-install] Dev checkout bundle ready at ${DEV_REPO}/dist/bin (${dev.sha.slice(0, 7)})`,
      `[modie-install] Installed dispatchers in ${BIN_DIR} (modie, modie-mcp)`,
      `[modie-install] Linked Antigravity plugin -> ${pluginTarget}`,
      `[modie-install] Installed Git hooks: ${hooks.join(", ")}`,
    ].join("\n") + "\n",
  );

  const pathEntries = (process.env.PATH ?? "").split(":");
  if (!pathEntries.includes(BIN_DIR)) {
    process.stderr.write(
      `[modie-install] Warning: ${BIN_DIR} is not currently on PATH.\n`,
    );
  }
}

function handleSync(args: string[]): void {
  if (process.env.MODIE_SYNC_RUNNING === "1") {
    return;
  }

  const fromHookIdx = args.indexOf("--from-hook");
  const fromHook = fromHookIdx !== -1 ? (args[fromHookIdx + 1] ?? "hook") : null;
  const isManual = fromHook === null;

  const stable = ensureMainWorktree();
  if (stable.updated) {
    process.stderr.write(
      `[modie-sync] Updated stable main install -> ${stable.sha.slice(0, 7)}\n`,
    );
  } else if (isManual) {
    process.stderr.write(
      `[modie-sync] Stable main install already up to date (${stable.sha.slice(0, 7)})\n`,
    );
  }

  const dev = syncDevBuild({ force: isManual, softFail: !isManual });
  if (dev.updated) {
    process.stderr.write(
      `[modie-sync] Updated dev dogfood bundle -> ${dev.sha.slice(0, 7)}\n`,
    );
  }
}

function handleUninstall(): void {
  uninstallGitHooks();
  for (const name of ["modie", "modie-mcp"]) {
    const p = join(BIN_DIR, name);
    if (existsSync(p)) unlinkSync(p);
  }
  if (existsSync(STABLE_DIR)) {
    const removeRes = git(["worktree", "remove", "--force", STABLE_DIR]);
    if (removeRes.exitCode !== 0) {
      rmSync(STABLE_DIR, { recursive: true, force: true });
      git(["worktree", "prune"]);
    }
  }
  process.stderr.write(
    `[modie-install] Removed global dispatchers, hooks, and ${STABLE_DIR}.\n`,
  );
}

const [command = "status", ...rest] = process.argv.slice(2);

switch (command) {
  case "install":
    handleInstall();
    break;
  case "sync":
    handleSync(rest);
    break;
  case "plugin-main": {
    ensureMainWorktree();
    const target = linkPlugin("main");
    process.stderr.write(
      `[modie-install] Linked Antigravity plugin (main) -> ${target}\n`,
    );
    break;
  }
  case "plugin-dev": {
    syncDevBuild({ force: false, softFail: false });
    const target = linkPlugin("dev");
    process.stderr.write(
      `[modie-install] Linked Antigravity plugin (dev) -> ${target}\n`,
    );
    break;
  }
  case "status":
    printStatus();
    break;
  case "uninstall":
    handleUninstall();
    break;
  default:
    process.stderr.write(
      `Usage: bun ./scripts/global-install.ts <install|sync|status|plugin-main|plugin-dev|uninstall>\n`,
    );
    process.exit(1);
}
