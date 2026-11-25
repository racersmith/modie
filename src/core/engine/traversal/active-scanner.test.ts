/**
 * Unit and fixture tests for active artifact discovery with Git ignore support.
 * @verifies RULE-1, RULE-34, RULE-35
 */

import { afterEach, describe, expect, it } from "bun:test";
import { join } from "node:path";
import { formatArtifactTag } from "../../domain/index.ts";
import {
  createFixtureWorkspace,
  type FixtureWorkspace,
} from "../../platform/testing/index.ts";
import { MockVcsAdapter } from "../../platform/vcs/mock-adapter.ts";
import { createWorkspaceContextSync } from "../context/resolver.ts";
import { scanActiveArtifactIds, scanActiveArtifacts } from "./active-scanner.ts";

describe("Active Artifact Scanner - Gitignore & Fallback (RULE-1, RULE-34, RULE-35)", () => {
  const workspaces: FixtureWorkspace[] = [];

  async function createTrackedWorkspace(prefix: string): Promise<FixtureWorkspace> {
    const ws = await createFixtureWorkspace(prefix);
    workspaces.push(ws);
    return ws;
  }

  afterEach(async () => {
    while (workspaces.length > 0) {
      const ws = workspaces.pop();
      if (ws) {
        await ws.cleanup();
      }
    }
  });

  // @verifies RULE-1, RULE-34, RULE-35
  it("[RULE-1][RULE-34][RULE-35] should exclude gitignored copies while discovering tracked and untracked artifacts in a Git repo", async () => {
    const workspace = await createTrackedWorkspace("active-scanner-gitignore-");
    await workspace.initGit({ defaultBranch: "main" });

    await workspace.writeFile(".gitignore", ".svelte-kit/\ncustom-build/\n");
    await workspace.writeFile("packages/web/.gitignore", "generated/\n");

    const trackedTask = await workspace.createTask({
      id: 1,
      slug: "tracked-task",
      scopeDir: "src",
    });
    const trackedRule = await workspace.createRule({
      id: 2,
      slug: "tracked-rule",
      scopeDir: "src",
    });
    await workspace.gitCommit("feat: add tracked governance artifacts");

    const untrackedTask = await workspace.createTask({
      id: 3,
      slug: "untracked-task",
      scopeDir: "src/core",
    });
    const nestedTask = await workspace.createTask({
      id: 4,
      slug: "nested-web-task",
      scopeDir: "packages/web",
    });

    // Simulate framework build tools (e.g. SvelteKit) copying scoped artifacts into gitignored folders
    await workspace.writeFile(
      `.svelte-kit/output/server/${trackedTask.relativePath}`,
      "# copied tracked task",
    );
    await workspace.writeFile(
      `.svelte-kit/output/client/${untrackedTask.relativePath}`,
      "# copied untracked task",
    );
    await workspace.writeFile(
      `custom-build/${trackedRule.relativePath}`,
      "# copied rule",
    );
    await workspace.writeFile(
      `packages/web/generated/${nestedTask.relativePath}`,
      "# copied nested task",
    );

    const tasks = await scanActiveArtifacts(workspace.cwd, "TASK");
    expect(tasks.map((t) => t.id).sort()).toEqual(["1", "3", "4"]);
    expect(tasks.map((t) => t.filepath).sort()).toEqual(
      [trackedTask.filepath, untrackedTask.filepath, nestedTask.filepath].sort(),
    );

    const allArtifacts = await scanActiveArtifacts(workspace.cwd);
    expect(allArtifacts.map((a) => a.tag).sort()).toEqual(
      [trackedTask.tag, trackedRule.tag, untrackedTask.tag, nestedTask.tag].sort(),
    );
  });

  // @verifies RULE-1, RULE-34, RULE-35
  it("[RULE-1][RULE-34][RULE-35] should exclude tracked artifacts deleted from disk without staging", async () => {
    const workspace = await createTrackedWorkspace("active-scanner-deleted-");
    await workspace.initGit({ defaultBranch: "main" });

    const keptTask = await workspace.createTask({
      id: 10,
      slug: "kept-task",
      scopeDir: "src",
    });
    const deletedTask = await workspace.createTask({
      id: 11,
      slug: "deleted-task",
      scopeDir: "src",
    });
    await workspace.gitCommit("feat: add tasks");

    await workspace.remove(deletedTask.filepath);

    const tasks = await scanActiveArtifacts(workspace.cwd, "TASK");
    expect(tasks.map((t) => t.id)).toEqual([keptTask.id]);
  });

  // @verifies RULE-1, RULE-34, RULE-35
  it("[RULE-1][RULE-34][RULE-35] should fall back to recursive filesystem walk with default ignored directories outside Git", async () => {
    const workspace = await createTrackedWorkspace("active-scanner-nongit-");

    const validTask = await workspace.createTask({
      id: 21,
      slug: "local-task",
      scopeDir: "src",
    });
    const ignoredTag = formatArtifactTag("TASK", 999);
    await workspace.writeFile(
      `node_modules/pkg/ignored.${ignoredTag}.md`,
      "# Ignored in non-git workspace",
    );

    const tasks = await scanActiveArtifacts(workspace.cwd, "TASK");
    expect(tasks.map((t) => t.filepath)).toEqual([validTask.filepath]);
  });

  // @verifies RULE-1, RULE-34, RULE-35
  it("[RULE-1][RULE-34][RULE-35] should support WorkspaceContext with MockVcsAdapter for both VCS enumeration and fallback", async () => {
    const workspace = await createTrackedWorkspace("active-scanner-mock-");
    const diskTask = await workspace.createTask({
      id: 31,
      slug: "disk-task",
      scopeDir: "src",
    });

    const vcsTaskTag = formatArtifactTag("TASK", 32);
    const ignoredDistTag = formatArtifactTag("TASK", 33);
    const mockWithFiles = new MockVcsAdapter({
      insideWorkTree: true,
      workingTreeFiles: [
        `src/.modie/tasks/mock-task.${vcsTaskTag}.md`,
        `dist/.modie/tasks/ignored.${ignoredDistTag}.md`,
        "src/README.md",
      ],
    });
    const ctxWithFiles = createWorkspaceContextSync({
      root: workspace.cwd,
      vcs: mockWithFiles,
    });

    const vcsDiscovered = await scanActiveArtifacts(ctxWithFiles, "TASK");
    expect(vcsDiscovered.map((t) => t.id)).toEqual(["32"]);
    expect(vcsDiscovered[0]?.filepath).toBe(
      join(workspace.cwd, `src/.modie/tasks/mock-task.${vcsTaskTag}.md`),
    );

    const mockFallback = new MockVcsAdapter({ insideWorkTree: true });
    const ctxFallback = createWorkspaceContextSync({
      root: workspace.cwd,
      vcs: mockFallback,
    });
    const fallbackIds = await scanActiveArtifactIds(ctxFallback, "TASK");
    expect(fallbackIds).toEqual([diskTask.id]);
  });
});
