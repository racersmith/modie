/**
 * Unit tests for FixtureWorkspace helper methods and scopeDir resolution.
 * Tagged per RULE-23 and RULE-34 for universal rule verification.
 * @verifies RULE-8, RULE-12, RULE-23, RULE-34, RULE-35, RULE-38
 */

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { parseArtifact } from "../../engine/pipeline/create.ts";
import { getArtifactDetails } from "../../engine/query/artifact-query.ts";
import { formatArtifactTag } from "../../domain/index.ts";
import {
  createFixtureWorkspace,
  type FixtureWorkspace,
} from "./fixture-workspace.ts";

describe("FixtureWorkspace - Architectural scopeDir Resolution (RULE-8, RULE-12, RULE-34)", () => {
  let workspace: FixtureWorkspace;

  beforeEach(async () => {
    workspace = await createFixtureWorkspace("fixture-scopedir-test-");
  });

  afterEach(async () => {
    await workspace.cleanup();
  });

  // @verifies RULE-8, RULE-12, RULE-34
  it("[RULE-8][RULE-12][RULE-34] should place rules in nested scope when scopeDir is provided", async () => {
    const rule = await workspace.createRule({
      id: 1,
      slug: "scoped-rule",
      title: "Scoped Rule",
      scopeDir: "src/interfaces/cli",
    });

    expect(rule.relativePath).toBe(
      "src/interfaces/cli/.modie/rules/scoped-rule.RULE-1.md",
    );
    expect(await workspace.fileExists(rule)).toBe(true);
  });

  // @verifies RULE-8, RULE-12, RULE-34
  it("[RULE-8][RULE-12][RULE-34] should place ADRs in nested scope when scopeDir is provided", async () => {
    const adr = await workspace.createAdr({
      id: 1,
      slug: "scoped-decision",
      title: "Scoped Decision",
      scopeDir: "src/core",
    });

    expect(adr.relativePath).toBe(
      "src/core/.modie/adrs/scoped-decision.ADR-1.md",
    );
    expect(await workspace.fileExists(adr)).toBe(true);
  });

  // @verifies RULE-8, RULE-12, RULE-34
  it("[RULE-8][RULE-12][RULE-34] should place tasks in nested scope when scopeDir is provided", async () => {
    const task = await workspace.createTask({
      id: 1,
      slug: "scoped-task",
      title: "Scoped Task",
      scopeDir: "src/interfaces/mcp",
    });

    expect(task.relativePath).toBe(
      "src/interfaces/mcp/.modie/tasks/scoped-task.TASK-1.md",
    );
    expect(await workspace.fileExists(task)).toBe(true);
  });

  // @verifies RULE-8, RULE-12, RULE-34
  it("[RULE-8][RULE-12][RULE-34] should support createArtifact directly with scopeDir", async () => {
    const artifact = await workspace.createArtifact({
      subtype: "RULE",
      id: 99,
      slug: "generic-artifact-scoped",
      scopeDir: "packages/shared",
    });

    expect(artifact.relativePath).toBe(
      "packages/shared/.modie/rules/generic-artifact-scoped.RULE-99.md",
    );
    expect(await workspace.fileExists(artifact)).toBe(true);
  });

  // @verifies RULE-8, RULE-34
  it("[RULE-8][RULE-34] should prioritize subDir override over scopeDir in createArtifact for low-level escape hatch", async () => {
    const rule = await workspace.createArtifact({
      subtype: "RULE",
      id: 2,
      slug: "override-rule",
      scopeDir: "src/interfaces",
      subDir: "custom/legacy/rules",
    });

    expect(rule.relativePath).toBe(
      "custom/legacy/rules/override-rule.RULE-2.md",
    );
    expect(await workspace.fileExists(rule)).toBe(true);
  });

  // @verifies RULE-8, RULE-34
  it("[RULE-8][RULE-34] should default to root .modie/<subtype> when neither scopeDir nor subDir is provided", async () => {
    const rule = await workspace.createRule({
      id: 3,
      slug: "root-rule",
      title: "Root Rule",
    });
    const adr = await workspace.createAdr({
      id: 3,
      slug: "root-decision",
      title: "Root Decision",
    });
    const task = await workspace.createTask({
      id: 3,
      slug: "root-task",
      title: "Root Task",
    });

    expect(rule.relativePath).toBe(".modie/rules/root-rule.RULE-3.md");
    expect(adr.relativePath).toBe(".modie/adrs/root-decision.ADR-3.md");
    expect(task.relativePath).toBe(".modie/tasks/root-task.TASK-3.md");
    expect(await workspace.fileExists(rule)).toBe(true);
    expect(await workspace.fileExists(adr)).toBe(true);
    expect(await workspace.fileExists(task)).toBe(true);
  });

  // @verifies RULE-34, RULE-35
  it("[RULE-34][RULE-35] should delegate fixture creation to canonical subtype template renderers and roundtrip parse cleanly", async () => {
    const adr1Tag = formatArtifactTag("ADR", 1);
    const rule1Tag = formatArtifactTag("RULE", 1);
    const task1Tag = formatArtifactTag("TASK", 1);

    const adr = await workspace.createAdr({
      id: 1,
      title: "Canonical Template Delegation",
      summary: "Delegate fixture helpers to canonical subtype renderers.",
      context:
        "Parallel markdown builders in test fixtures drift from schemas.",
      alternatives: "Maintain duplicate builders in fixture-workspace.ts.",
      decision:
        "Call renderRuleMarkdown, renderAdrMarkdown, and renderTaskMarkdown.",
    });

    const rule = await workspace.createRule({
      id: 1,
      title: "No Parallel Fixture Renderers",
      body: "Fixture creation helpers must delegate to canonical subtype template renderers.",
      links: [adr1Tag],
    });

    const task = await workspace.createTask({
      id: 1,
      title: "Verify Fixture Delegation",
      context: "Ensure fixture tasks render canonical sections.",
      links: [adr1Tag, rule1Tag],
      criteria: [
        "Delegate createRule",
        { text: "Delegate createAdr", completed: true },
      ],
    });

    const parsedAdr = parseArtifact(
      "ADR",
      await workspace.readFile(adr),
      adr.filepath,
    ) as any;
    expect(parsedAdr.summary).toBe(
      "Delegate fixture helpers to canonical subtype renderers.",
    );
    expect(parsedAdr.contextSection).toBe(
      "Parallel markdown builders in test fixtures drift from schemas.",
    );
    expect(parsedAdr.alternatives).toBe(
      "Maintain duplicate builders in fixture-workspace.ts.",
    );
    expect(parsedAdr.decision).toBe(
      "Call renderRuleMarkdown, renderAdrMarkdown, and renderTaskMarkdown.",
    );

    const parsedRule = parseArtifact(
      "RULE",
      await workspace.readFile(rule),
      rule.filepath,
    ) as any;
    expect(parsedRule.links).toEqual([adr1Tag]);
    expect(parsedRule.assertion).toBe(
      "Fixture creation helpers must delegate to canonical subtype template renderers.",
    );

    const taskDetails = await getArtifactDetails(task1Tag, {
      cwd: workspace.cwd,
    });
    expect(taskDetails.links).toEqual([adr1Tag, rule1Tag]);
    expect(taskDetails.context).toBe(
      "Ensure fixture tasks render canonical sections.",
    );
    expect(taskDetails.acceptanceCriteria).toEqual([
      { text: "Delegate createRule", completed: false },
      { text: "Delegate createAdr", completed: true },
    ]);
  });

  // @verifies RULE-34, RULE-38
  it("[RULE-34][RULE-38] should accept domain options directly via consolidated option types", async () => {
    const task2Tag = formatArtifactTag("TASK", 2);
    const rule2Tag = formatArtifactTag("RULE", 2);
    const adr2Tag = formatArtifactTag("ADR", 2);

    const task = await workspace.createTask({
      id: 2,
      title: "Task with Domain Options",
      summary: "Domain options summary",
      contextSection: "Domain context section",
      acceptanceCriteria: [
        "First criterion",
        { text: "Second criterion", completed: true },
      ],
      links: [rule2Tag, adr2Tag],
    });

    const rule = await workspace.createRule({
      id: 2,
      title: "Rule with Domain Options",
      summary: "Rule summary",
      assertion: "Domain assertion invariant",
      links: [adr2Tag],
    });

    const adr = await workspace.createAdr({
      id: 2,
      title: "ADR with Domain Options",
      summary: "ADR summary",
      contextSection: "ADR context section",
      alternatives: "Domain alternatives",
      decision: "Domain decision",
      consequences: "Domain consequences",
    });

    expect(await workspace.fileExists(task)).toBe(true);
    expect(await workspace.fileExists(rule)).toBe(true);
    expect(await workspace.fileExists(adr)).toBe(true);

    const taskDetails = await getArtifactDetails(task2Tag, {
      cwd: workspace.cwd,
    });
    expect(taskDetails.summary).toBe("Domain options summary");
    expect(taskDetails.context).toBe("Domain context section");
    expect(taskDetails.acceptanceCriteria).toEqual([
      { text: "First criterion", completed: false },
      { text: "Second criterion", completed: true },
    ]);

    const parsedRule = parseArtifact(
      "RULE",
      await workspace.readFile(rule),
      rule.filepath,
    ) as any;
    expect(parsedRule.assertion).toBe("Domain assertion invariant");

    const parsedAdr = parseArtifact(
      "ADR",
      await workspace.readFile(adr),
      adr.filepath,
    ) as any;
    expect(parsedAdr.alternatives).toBe("Domain alternatives");
    expect(parsedAdr.decision).toBe("Domain decision");
    expect(parsedAdr.consequences).toBe("Domain consequences");
  });
});

describe("FixtureWorkspace - Declarative Git Lifecycle Helpers (RULE-21, RULE-28, RULE-34, RULE-35)", () => {
  let workspace: FixtureWorkspace;

  beforeEach(async () => {
    workspace = await createFixtureWorkspace("fixture-git-helpers-test-");
  });

  afterEach(async () => {
    await workspace.cleanup();
  });

  // @verifies RULE-28, RULE-34
  it("[RULE-28][RULE-34] should initialize protected and trunk branch topology via initGit options", async () => {
    await workspace.initGit({
      defaultBranch: "main",
      trunkBranch: "dev",
      protectedBranches: ["main"],
    });

    expect(await workspace.gitCurrentBranch()).toBe("dev");
    expect(await workspace.gitBranchExists("main")).toBe(true);
    expect(await workspace.gitBranchExists("dev")).toBe(true);
    expect(await workspace.gitBranchExists("non-existent")).toBe(false);

    const config = await workspace.readJson(".modie/config.json");
    expect(config).toEqual({
      git: {
        trunk: "dev",
        protectedBranches: ["main"],
      },
    });
  });

  // @verifies RULE-21, RULE-34, RULE-35
  it("[RULE-21][RULE-34][RULE-35] should commit files and execute task artifact deletion commits", async () => {
    await workspace.initGit({ defaultBranch: "dev", initialCommit: true });
    const initialHead = await workspace.gitHeadHash();

    await workspace.commitFile("src/app.ts", "export const ok = true;\n", "feat: add app");
    const afterFileHead = await workspace.gitHeadHash();
    expect(afterFileHead).not.toBe(initialHead);
    expect(await workspace.gitHeadHash("HEAD~1")).toBe(initialHead);

    const task = await workspace.createTask({
      id: 901,
      slug: "git-helper-task",
      criteria: [{ text: "Shipped", completed: true }],
    });
    await workspace.gitCommit(`docs: add ${task.tag}`);
    expect(await workspace.fileExists(task)).toBe(true);

    const beforeDeleteHead = await workspace.gitHeadHash();
    await workspace.completeTaskArtifact(task);
    expect(await workspace.fileExists(task)).toBe(false);
    expect(await workspace.gitHeadHash()).not.toBe(beforeDeleteHead);
  });

  // @verifies RULE-28, RULE-34
  it("[RULE-28][RULE-34] should manage branch creation, startPoint/detach checkouts, deletion, move, and restore", async () => {
    await workspace.initGit({ defaultBranch: "dev", initialCommit: true });
    const baseHead = await workspace.gitHeadHash();

    await workspace.commitFile("tracked.txt", "v1\n", "feat: add tracked");
    const v1Head = await workspace.gitHeadHash();

    await workspace.gitCreateBranch("feat/at-base", baseHead);
    expect(await workspace.gitBranchExists("feat/at-base")).toBe(true);
    expect(await workspace.gitHeadHash("feat/at-base")).toBe(baseHead);

    await workspace.gitCheckout("feat/from-parent", {
      create: true,
      startPoint: "HEAD~1",
    });
    expect(await workspace.gitCurrentBranch()).toBe("feat/from-parent");
    expect(await workspace.gitHeadHash()).toBe(baseHead);

    await workspace.commitFile("unmerged.txt", "branch-only\n", "feat: unmerged work");
    await workspace.gitCheckout("dev");
    expect(await workspace.gitCurrentBranch()).toBe("dev");

    await workspace.gitDeleteBranch("feat/at-base");
    expect(await workspace.gitBranchExists("feat/at-base")).toBe(false);

    await expect(
      workspace.gitDeleteBranch("feat/from-parent"),
    ).rejects.toThrow();
    await workspace.gitDeleteBranch("feat/from-parent", true);
    expect(await workspace.gitBranchExists("feat/from-parent")).toBe(false);

    await workspace.writeFile("tracked.txt", "dirty\n");
    await workspace.gitRestore("tracked.txt");
    expect(await workspace.readFile("tracked.txt")).toBe("v1\n");

    await workspace.gitMove("tracked.txt", "renamed.txt");
    await workspace.gitCommit("refactor: rename tracked");
    expect(await workspace.fileExists("tracked.txt")).toBe(false);
    expect(await workspace.fileExists("renamed.txt")).toBe(true);

    await workspace.gitCheckout(v1Head, { detach: true });
    expect(await workspace.gitCurrentBranch()).toBe("");
    expect(await workspace.gitHeadHash()).toBe(v1Head);
  });
});
