import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { formatArtifactTag } from "../../../../core/index.ts";
import {
  createFixtureWorkspace, type FixtureWorkspace,
} from "../../../../core/platform/testing/index.ts";
import {
  captureCli,
} from "../../test-utils.ts";

describe("CLI Task Start & Merge - Execution & Stream Separation (RULE-25, RULE-27, RULE-28)", () => {
  let workspace: FixtureWorkspace;

  beforeEach(async () => {
    workspace = await createFixtureWorkspace("modie-cli-branch-");
    await workspace.initGit({
      defaultBranch: "main",
      trunkBranch: "dev",
      protectedBranches: ["main"],
    });
  });

  afterEach(async () => {
    await workspace.cleanup();
  });

  it("[RULE-27] should emit help for task start and task merge to stderr with exitCode 0", async () => {
    const startHelp = await captureCli(["task", "start", "--help"], workspace.cwd);
    expect(startHelp.exitCode).toBe(0);
    expect(startHelp.stdout).toBe("");
    expect(startHelp.stderr).toContain("Usage: modie task start");

    const mergeHelp = await captureCli(["task", "merge", "--help"], workspace.cwd);
    expect(mergeHelp.exitCode).toBe(0);
    expect(mergeHelp.stdout).toBe("");
    expect(mergeHelp.stderr).toContain("Usage: modie task merge");
  });

  it("[RULE-27] should report error to stderr when identifier argument is missing", async () => {
    const startRes = await captureCli(["task", "start"], workspace.cwd);
    expect(startRes.exitCode).toBe(1);
    expect(startRes.stdout).toBe("");
    expect(startRes.stderr).toContain(
      "Error: Missing required task identifier",
    );

    const mergeRes = await captureCli(["task", "merge"], workspace.cwd);
    expect(mergeRes.exitCode).toBe(1);
    expect(mergeRes.stdout).toBe("");
    expect(mergeRes.stderr).toContain(
      "Error: Missing required task identifier",
    );
  });

  it("[RULE-25][RULE-27][RULE-28] should start task branch with machine name to stdout and status to stderr", async () => {
    const task = await workspace.createTask({
      id: 200,
      slug: "cli-feat",
      criteria: ["Item"],
    });

    const { exitCode, stdout, stderr } = await captureCli([
      "task",
      "start",
      task.tag,
    ], workspace.cwd);

    const expectedBranch = `task/200-${task.slug}`;
    expect(exitCode).toBe(0);
    expect(stdout.trim()).toBe(expectedBranch);
    expect(stderr).toContain(`✓ Switched to branch "${expectedBranch}"`);
    expect(stderr).toContain("merge target: dev");

    // Verify git branch is currently task/200-cli-feat
    expect(await workspace.gitCurrentBranch()).toBe(expectedBranch);
  });

  it("[RULE-27] should emit machine JSON to stdout when --json is passed to task start", async () => {
    const task = await workspace.createTask({
      id: 201,
      slug: "json-feat",
      criteria: ["Item"],
    });

    const { exitCode, stdout, stderr } = await captureCli([
      "task",
      "start",
      task.tag,
      "--json",
    ], workspace.cwd);

    const expectedBranch = `task/201-${task.slug}`;
    expect(exitCode).toBe(0);
    expect(stderr).toContain(`✓ Switched to branch "${expectedBranch}"`);
    const parsed = JSON.parse(stdout.trim());
    expect(parsed.branchName).toBe(expectedBranch);
    expect(parsed.baseBranch).toBe("dev");
    expect(parsed.targetBranch).toBe("dev");
    expect(parsed.created).toBe(true);
  });

  it("[RULE-28] should reject starting a task from a protected branch", async () => {
    const task = await workspace.createTask({
      id: 202,
      slug: "prot",
      criteria: ["Item"],
    });

    // Switch to main (protected)
    await workspace.gitCheckout("main");

    const { exitCode, stdout, stderr } = await captureCli([
      "task",
      "start",
      task.tag,
    ], workspace.cwd);

    expect(exitCode).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain('Cannot start task from protected branch "main"');
  });

  it("[RULE-25][RULE-27][RULE-28] should merge a completed subtask back into parent branch", async () => {
    const parentTask = await workspace.createTask({
      id: 203,
      slug: "parent",
      criteria: ["Item"],
    });
    await workspace.gitCommit("docs: parent");
    await captureCli(["task", "start", parentTask.tag], workspace.cwd);

    const subTaskTag = formatArtifactTag("TASK", "203-1");
    const subTask = await workspace.createTask({
      id: "203-1",
      slug: "sub",
      depends_on: [parentTask.tag],
      criteria: [{ text: "Item", completed: true }],
    });
    await workspace.gitCommit(`feat(${subTaskTag}): sub`);
    await captureCli(["task", "start", subTaskTag], workspace.cwd);

    // Code mutation and artifact deletion on subtask branch
    await workspace.commitFile("code.txt", "hello world\n", "feat: code");
    await workspace.completeTaskArtifact(subTask);

    // Execute CLI task merge
    const { exitCode, stdout, stderr } = await captureCli([
      "task",
      "merge",
      subTaskTag,
    ], workspace.cwd);

    const expectedParentBranch = `task/203-${parentTask.slug}`;
    const expectedSubBranch = `task/203-1-${subTask.slug}`;
    expect(exitCode).toBe(0);
    expect(stdout.trim()).toBe(expectedParentBranch);
    expect(stderr).toContain(
      `✓ Merged task branch "${expectedSubBranch}" into "${expectedParentBranch}"`,
    );

    // Subtask branch deleted
    expect(await workspace.gitBranchExists(expectedSubBranch)).toBe(false);
  });

  it("[RULE-28] should reject merging subtask directly into trunk dev via CLI", async () => {
    const parentTask = await workspace.createTask({
      id: 204,
      slug: "parent",
      criteria: ["Item"],
    });
    await workspace.gitCommit("docs: parent");
    await captureCli(["task", "start", parentTask.tag], workspace.cwd);

    const subTaskTag = formatArtifactTag("TASK", "204-1");
    const subTask = await workspace.createTask({
      id: "204-1",
      slug: "sub",
      depends_on: [parentTask.tag],
      criteria: [{ text: "Item", completed: true }],
    });
    await workspace.gitCommit(`feat(${subTaskTag}): sub`);
    await captureCli(["task", "start", subTaskTag], workspace.cwd);

    await workspace.completeTaskArtifact(subTask);

    const { exitCode, stdout, stderr } = await captureCli([
      "task",
      "merge",
      subTaskTag,
      "--target",
      "dev",
    ], workspace.cwd);

    const expectedSubBranch = `task/204-1-${subTask.slug}`;
    expect(exitCode).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain(
      `Subtask branch "${expectedSubBranch}" cannot be merged directly into trunk branch "dev" per RULE-28`,
    );
  });

  // @verifies RULE-21, RULE-22, RULE-25, RULE-27, RULE-28
  it("[RULE-21][RULE-22][RULE-25][RULE-27][RULE-28] should infer task ID from current branch for check, complete, and merge", async () => {
    // 1. Author and commit task on dev
    const task = await workspace.createTask({
      id: 205,
      slug: "branch-infer",
      context: "Testing branch inference.",
      criteria: ["First deliverable", "Second deliverable"],
    });
    await workspace.gitCommit(`docs: task ${task.id}`);

    // 2. Start task branch (checks out task/205-branch-infer)
    const startRes = await captureCli(["task", "start", task.tag], workspace.cwd);
    expect(startRes.exitCode).toBe(0);

    // 3. Check item 1 omitting task ID
    const checkRes1 = await captureCli([
      "task",
      "check",
      "--item",
      "1",
    ], workspace.cwd);
    expect(checkRes1.exitCode).toBe(0);
    expect(checkRes1.stderr).toContain(`Checked item 1 on ${task.tag}`);

    // 4. Check item 2 omitting task ID
    const checkRes2 = await captureCli([
      "task",
      "check",
      "--item",
      "2",
    ], workspace.cwd);
    expect(checkRes2.exitCode).toBe(0);
    expect(checkRes2.stderr).toContain(`Checked item 2 on ${task.tag}`);
    expect(checkRes2.stderr).toContain(
      `All acceptance criteria for ${task.tag} are satisfied`,
    );

    // Make an implementation commit on the task branch so working tree is clean
    await workspace.commitFile(
      "feature.ts",
      "export const feat = true;\n",
      "feat: implement feature",
    );

    // 5. Complete task omitting task ID
    const completeRes = await captureCli(["task", "complete"], workspace.cwd);
    expect(completeRes.exitCode).toBe(0);
    expect(completeRes.stderr).toContain(`✓ Completed task ${task.tag}`);

    // 6. Merge task omitting task ID
    const mergeRes = await captureCli(["task", "merge"], workspace.cwd);
    const expectedBranch = `task/205-${task.slug}`;
    expect(mergeRes.exitCode).toBe(0);
    expect(mergeRes.stdout.trim()).toBe("dev");
    expect(mergeRes.stderr).toContain(
      `✓ Merged task branch "${expectedBranch}" into "dev"`,
    );

    // Verify checked-out branch is now dev and source branch was deleted
    expect(await workspace.gitCurrentBranch()).toBe("dev");
    expect(await workspace.gitBranchExists(expectedBranch)).toBe(false);
  });

  // @verifies RULE-27, RULE-28
  it("[RULE-27][RULE-28] should report clear error when omitting task ID on non-task branch", async () => {
    // Current branch is dev (not a task branch)
    const checkRes = await captureCli([
      "task",
      "check",
      "--item",
      "1",
    ], workspace.cwd);
    expect(checkRes.exitCode).toBe(1);
    expect(checkRes.stderr).toContain(
      "Error: Missing required task identifier and current git branch",
    );

    const completeRes = await captureCli(["task", "complete"], workspace.cwd);
    expect(completeRes.exitCode).toBe(1);
    expect(completeRes.stderr).toContain(
      "Error: Missing required task identifier and current git branch",
    );

    const mergeRes = await captureCli(["task", "merge"], workspace.cwd);
    expect(mergeRes.exitCode).toBe(1);
    expect(mergeRes.stderr).toContain(
      "Error: Missing required task identifier and current git branch",
    );
  });

  // @verifies RULE-27, RULE-28, RULE-34, RULE-35
  it("[RULE-27][RULE-28][RULE-34][RULE-35] should branch from feature branch, reject cross-task start, and merge back into recorded origin", async () => {
    await workspace.gitCheckout("feat/cli-loop", { create: true });
    const taskA = await workspace.createTask({
      id: 206,
      slug: "cli-origin",
      criteria: ["Implement origin support"],
    });
    const taskB = await workspace.createTask({
      id: 207,
      slug: "cli-other",
      criteria: ["Other task"],
    });
    await workspace.gitCommit(`docs: add ${taskA.tag} and ${taskB.tag}`);

    // Start taskA from feat/cli-loop
    const startA = await captureCli(
      ["task", "start", taskA.tag, "--json"],
      workspace.cwd,
    );
    expect(startA.exitCode).toBe(0);
    const startPayload = JSON.parse(startA.stdout.trim());
    expect(startPayload.baseBranch).toBe("feat/cli-loop");
    expect(startPayload.targetBranch).toBe("feat/cli-loop");
    expect(startA.stderr).toContain("from feat/cli-loop; merge target: feat/cli-loop");

    // Cross-task-branch start is rejected with exit code 1
    const crossStart = await captureCli(
      ["task", "start", taskB.tag],
      workspace.cwd,
    );
    expect(crossStart.exitCode).toBe(1);
    expect(crossStart.stderr).toContain(
      "while checked out on active task branch",
    );

    // Check criterion, implement, complete, and merge back into feat/cli-loop
    await captureCli(["task", "check", "-i", "1"], workspace.cwd);
    await workspace.commitFile(
      "cli-origin.txt",
      "done\n",
      "feat: cli origin work",
    );

    const completeA = await captureCli(["task", "complete"], workspace.cwd);
    expect(completeA.exitCode).toBe(0);

    const mergeA = await captureCli(["task", "merge"], workspace.cwd);
    expect(mergeA.exitCode).toBe(0);
    expect(mergeA.stdout.trim()).toBe("feat/cli-loop");
    expect(mergeA.stderr).toContain('into "feat/cli-loop"');
  });

  // @verifies RULE-27, RULE-28, RULE-34, RULE-35
  it("[RULE-27][RULE-28][RULE-34][RULE-35] should fail loudly on task merge when recorded origin branch was deleted and allow --target recovery", async () => {
    await workspace.gitCheckout("feat/gone", { create: true });
    const task = await workspace.createTask({
      id: 208,
      slug: "missing-target-cli",
      criteria: ["Ship"],
    });
    await workspace.gitCommit(`docs: add ${task.tag}`);

    await captureCli(["task", "start", task.tag], workspace.cwd);
    await captureCli(["task", "check", "-i", "1"], workspace.cwd);
    await captureCli(["task", "complete"], workspace.cwd);

    // Delete feat/gone locally
    await workspace.gitDeleteBranch("feat/gone", true);

    const failMerge = await captureCli(["task", "merge"], workspace.cwd);
    expect(failMerge.exitCode).toBe(1);
    expect(failMerge.stderr).toContain(
      'Cannot merge into recorded origin branch "feat/gone": Branch no longer exists locally',
    );

    const recoverMerge = await captureCli(
      ["task", "merge", "--target", "dev"],
      workspace.cwd,
    );
    expect(recoverMerge.exitCode).toBe(0);
    expect(recoverMerge.stdout.trim()).toBe("dev");
  });
});
