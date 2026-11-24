/**
 * Declarative Git lifecycle helpers for isolated fixture workspaces.
 * Extracted from fixture-workspace.ts to keep testing modules compact and acyclic.
 * @verifies RULE-21, RULE-28, RULE-34
 */

import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface InitGitOptions {
  /** Initial branch name passed to `git init -b` (defaults to `"dev"`). */
  defaultBranch?: string;
  /** Whether to create an empty initial commit (defaults to `true`). */
  initialCommit?: boolean;
  /**
   * Optional trunk branch to create and check out after initializing
   * (e.g., `defaultBranch: "main"`, `trunkBranch: "dev"`).
   */
  trunkBranch?: string;
  /**
   * Optional protected branch names written to `.modie/config.json` alongside `git.trunk`.
   * When `trunkBranch` or `protectedBranches` is provided, `.modie/config.json` is written.
   */
  protectedBranches?: string[];
}

export interface GitCheckoutOptions {
  /** Pass `-b` to create the branch before checking it out. */
  create?: boolean;
  /** Optional start point ref passed when creating a branch (e.g. `"HEAD~1"`). */
  startPoint?: string;
  /** Pass `--detach` to check out a detached HEAD at the given ref. */
  detach?: boolean;
}

export interface FixtureTaskRef {
  filepath: string;
  tag: string;
}

export type FixturePathTarget = string | { filepath: string };

interface FixtureGitIo {
  cwd: string;
  writeFile(relativePath: string, content: string): Promise<string>;
  remove(target: FixturePathTarget): Promise<void>;
}

export interface FixtureGitHelpers {
  initGit(options?: InitGitOptions): Promise<void>;
  gitCommit(message: string): Promise<string>;
  commitFile(
    relativePath: string,
    content: string,
    message: string,
  ): Promise<string>;
  completeTaskArtifact(
    task: FixtureTaskRef,
    message?: string,
  ): Promise<string>;
  gitCheckout(branch: string, options?: GitCheckoutOptions): Promise<void>;
  gitCreateBranch(branchName: string, startPoint?: string): Promise<void>;
  gitDeleteBranch(branchName: string, force?: boolean): Promise<void>;
  gitMove(source: FixturePathTarget, destination: string): Promise<void>;
  gitRestore(relativePath: string): Promise<void>;
  gitCurrentBranch(): Promise<string>;
  gitHeadHash(ref?: string): Promise<string>;
  gitBranchExists(branchName: string): Promise<boolean>;
}

export function createFixtureGitHelpers(io: FixtureGitIo): FixtureGitHelpers {
  const { cwd } = io;

  const runGit = async (args: string[]): Promise<string> => {
    const { stdout } = await execFileAsync("git", args, { cwd });
    return stdout;
  };

  const resolveTargetPath = (target: FixturePathTarget): string => {
    const raw = typeof target === "string" ? target.trim() : target.filepath;
    return raw.startsWith("/") ? raw : join(cwd, raw);
  };

  const helpers: FixtureGitHelpers = {
    async initGit(options?: InitGitOptions): Promise<void> {
      const defaultBranch = options?.defaultBranch ?? "dev";
      await runGit(["init", "-b", defaultBranch]);
      await runGit(["config", "user.name", "Test Runner"]);
      await runGit(["config", "user.email", "test@example.com"]);
      await runGit(["config", "gc.auto", "0"]);
      await runGit(["config", "core.compression", "0"]);
      await runGit(["config", "commit.gpgsign", "false"]);
      await runGit(["config", "core.preloadindex", "true"]);
      if (options?.initialCommit ?? true) {
        await runGit(["commit", "--allow-empty", "-m", "chore: initial commit"]);
      }
      if (options?.trunkBranch && options.trunkBranch !== defaultBranch) {
        await runGit(["checkout", "-b", options.trunkBranch]);
      }
      if (
        options?.trunkBranch !== undefined ||
        options?.protectedBranches !== undefined
      ) {
        await io.writeFile(
          ".modie/config.json",
          JSON.stringify({
            git: {
              trunk: options.trunkBranch ?? defaultBranch,
              protectedBranches: options.protectedBranches ?? [],
            },
          }),
        );
      }
    },

    async gitCommit(message: string): Promise<string> {
      await runGit(["add", "-A"]);
      return runGit(["commit", "-m", message]);
    },

    async commitFile(
      relativePath: string,
      content: string,
      message: string,
    ): Promise<string> {
      await io.writeFile(relativePath, content);
      return helpers.gitCommit(message);
    },

    async completeTaskArtifact(
      task: FixtureTaskRef,
      message?: string,
    ): Promise<string> {
      await io.remove(task.filepath);
      return helpers.gitCommit(
        message ?? `chore(task): delete completed ${task.tag} artifact`,
      );
    },

    async gitCheckout(
      branch: string,
      options?: GitCheckoutOptions,
    ): Promise<void> {
      let args: string[];
      if (options?.detach) {
        args = ["checkout", "--detach", branch];
      } else if (options?.create) {
        args = options.startPoint
          ? ["checkout", "-b", branch, options.startPoint]
          : ["checkout", "-b", branch];
      } else {
        args = ["checkout", branch];
      }
      await runGit(args);
    },

    async gitCreateBranch(
      branchName: string,
      startPoint?: string,
    ): Promise<void> {
      const args = startPoint
        ? ["branch", branchName, startPoint]
        : ["branch", branchName];
      await runGit(args);
    },

    async gitDeleteBranch(
      branchName: string,
      force: boolean = false,
    ): Promise<void> {
      await runGit(["branch", force ? "-D" : "-d", branchName]);
    },

    async gitMove(
      source: FixturePathTarget,
      destination: string,
    ): Promise<void> {
      await runGit([
        "mv",
        resolveTargetPath(source),
        resolveTargetPath(destination),
      ]);
    },

    async gitRestore(relativePath: string): Promise<void> {
      await runGit(["checkout", "--", relativePath]);
    },

    async gitCurrentBranch(): Promise<string> {
      return (await runGit(["branch", "--show-current"])).trim();
    },

    async gitHeadHash(ref: string = "HEAD"): Promise<string> {
      return (await runGit(["rev-parse", ref])).trim();
    },

    async gitBranchExists(branchName: string): Promise<boolean> {
      try {
        await runGit([
          "show-ref",
          "--verify",
          "--quiet",
          `refs/heads/${branchName}`,
        ]);
        return true;
      } catch {
        return false;
      }
    },
  };

  return helpers;
}
