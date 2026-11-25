/**
 * Git CLI implementation of IVcsAdapter.
 * Wraps local git binary execution with robust buffer management and error reporting.
 * Complies with RULE-28.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  GitGrepMatch,
  GitGrepOptions,
  IVcsAdapter,
  StageFilesOptions,
} from "./types.ts";

const execFileAsync = promisify(execFile);

export class GitCliAdapter implements IVcsAdapter {
  /**
   * Safely executes a git command, returning stdout trimmed or null on error.
   */
  async run(
    args: string[],
    cwd: string = process.cwd(),
  ): Promise<string | null> {
    try {
      const { stdout } = await execFileAsync("git", args, {
        cwd,
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
      });
      return stdout.trim();
    } catch {
      return null;
    }
  }

  /**
   * Executes a git command and returns trimmed stdout.
   * Throws a descriptive Error containing git stderr/message if execution fails.
   */
  async runCommand(
    args: string[],
    cwd: string = process.cwd(),
  ): Promise<string> {
    try {
      const { stdout } = await execFileAsync("git", args, {
        cwd,
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
      });
      return stdout.trim();
    } catch (error: any) {
      const message = error.stderr?.trim() || error.message || String(error);
      throw new Error(`Git command failed "git ${args.join(" ")}": ${message}`);
    }
  }

  async isInsideWorkTree(cwd: string = process.cwd()): Promise<boolean> {
    const output = await this.run(["rev-parse", "--is-inside-work-tree"], cwd);
    return output === "true";
  }

  async detectCurrentBranch(
    cwd: string = process.cwd(),
  ): Promise<string | null> {
    const branch = await this.run(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
    if (branch && branch !== "HEAD") {
      return branch;
    }

    const showCurrent = await this.run(["branch", "--show-current"], cwd);
    if (showCurrent && showCurrent.length > 0) {
      return showCurrent;
    }

    // Fallback to CI environment variables if running in detached HEAD
    const envBranch =
      process.env.GITHUB_REF_NAME ||
      process.env.GIT_BRANCH ||
      process.env.CI_COMMIT_REF_NAME;
    if (envBranch && envBranch.length > 0) {
      return envBranch;
    }

    return null;
  }

  async listBranches(cwd: string = process.cwd()): Promise<string[]> {
    const output = await this.run(
      ["for-each-ref", "--format=%(refname:short)", "refs/heads/"],
      cwd,
    );
    if (!output) {
      return [];
    }
    return output
      .split("\n")
      .map((b) => b.trim())
      .filter(Boolean);
  }

  async branchExists(
    branchName: string,
    cwd: string = process.cwd(),
  ): Promise<boolean> {
    const output = await this.run(
      ["rev-parse", "--verify", `refs/heads/${branchName}`],
      cwd,
    );
    return output !== null;
  }

  async checkout(
    branchName: string,
    cwd: string = process.cwd(),
  ): Promise<void> {
    await this.runCommand(["checkout", branchName], cwd);
  }

  async checkoutNewBranch(
    branchName: string,
    baseBranch: string,
    cwd: string = process.cwd(),
  ): Promise<void> {
    await this.runCommand(["checkout", "-b", branchName, baseBranch], cwd);
  }

  async deleteBranch(
    branchName: string,
    cwd: string = process.cwd(),
    force: boolean = false,
  ): Promise<void> {
    await this.runCommand(["branch", force ? "-D" : "-d", branchName], cwd);
  }

  async getStatusPorcelain(cwd: string = process.cwd()): Promise<string> {
    const output = await this.run(["status", "--porcelain"], cwd);
    return output ?? "";
  }

  async hasWorkingTreeChanges(cwd: string = process.cwd()): Promise<boolean> {
    const status = await this.getStatusPorcelain(cwd);
    return status.trim().length > 0;
  }

  async getStagedFiles(cwd: string = process.cwd()): Promise<string[]> {
    const output = await this.run(["diff", "--cached", "--name-only"], cwd);
    if (!output) {
      return [];
    }
    return output
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  }

  async stageAll(cwd: string = process.cwd()): Promise<void> {
    await this.runCommand(["add", "-A"], cwd);
  }

  async stageFiles(
    files: string[],
    cwd: string = process.cwd(),
    options?: StageFilesOptions,
  ): Promise<void> {
    if (files.length === 0) return;
    const args = options?.updateOnly
      ? ["add", "-u", "--", ...files]
      : ["add", "--", ...files];
    await this.runCommand(args, cwd);
  }

  async commit(
    message: string,
    cwd: string = process.cwd(),
    files?: string[],
  ): Promise<string> {
    if (files && files.length > 0) {
      await this.runCommand(["commit", "-m", message, "--", ...files], cwd);
    } else {
      await this.runCommand(["commit", "-m", message], cwd);
    }
    return this.getShortHash("HEAD", cwd);
  }

  async getShortHash(
    ref: string = "HEAD",
    cwd: string = process.cwd(),
  ): Promise<string> {
    return this.runCommand(["rev-parse", "--short", ref], cwd);
  }

  async mergeBase(
    branchA: string,
    branchB: string,
    cwd: string = process.cwd(),
  ): Promise<string | null> {
    const output = await this.run(["merge-base", branchA, branchB], cwd);
    return output ? output.trim() : null;
  }

  async isAncestor(
    ancestor: string,
    descendant: string,
    cwd: string = process.cwd(),
  ): Promise<boolean> {
    const output = await this.run(
      ["merge-base", "--is-ancestor", ancestor, descendant],
      cwd,
    );
    return output !== null;
  }

  async merge(
    sourceBranch: string,
    targetBranch: string,
    message?: string,
    cwd: string = process.cwd(),
  ): Promise<string> {
    const msg = message ?? `merge: ${sourceBranch} into ${targetBranch}`;
    await this.checkout(targetBranch, cwd);
    await this.runCommand(["merge", "--no-ff", "-m", msg, sourceBranch], cwd);
    return this.getShortHash("HEAD", cwd);
  }

  async listTreeFiles(
    ref: string,
    cwd: string = process.cwd(),
  ): Promise<string[]> {
    const output = await this.run(["ls-tree", "-r", "--name-only", ref], cwd);
    if (!output) {
      return [];
    }
    return output
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  }

  async listDeletedFiles(
    pattern: string = "*.*-*.md",
    cwd: string = process.cwd(),
  ): Promise<string[]> {
    let output = await this.run(
      [
        "log",
        "--all",
        "--diff-filter=D",
        "--format=",
        "--name-only",
        "--",
        pattern,
      ],
      cwd,
    );

    if (output === null) {
      output = await this.run(
        ["log", "--diff-filter=D", "--format=", "--name-only", "--", pattern],
        cwd,
      );
    }

    if (!output) {
      return [];
    }

    return output
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  }

  async listActiveTrackedFiles(
    pattern: string = "*.*-*.md",
    cwd: string = process.cwd(),
  ): Promise<string[]> {
    const output = await this.run(["ls-files", "--", pattern], cwd);
    if (!output) {
      return [];
    }
    return output
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  }

  async listWorkingTreeFiles(
    cwd: string = process.cwd(),
  ): Promise<string[] | null> {
    try {
      const [activeResult, deletedResult] = await Promise.all([
        execFileAsync(
          "git",
          ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
          {
            cwd,
            encoding: "utf8",
            maxBuffer: 20 * 1024 * 1024,
          },
        ),
        execFileAsync("git", ["ls-files", "--deleted", "-z"], {
          cwd,
          encoding: "utf8",
          maxBuffer: 20 * 1024 * 1024,
        }),
      ]);

      const deletedSet = new Set(
        deletedResult.stdout.split("\0").filter(Boolean),
      );
      const uniqueFiles = new Set<string>();
      for (const entry of activeResult.stdout.split("\0")) {
        if (entry && !deletedSet.has(entry)) {
          uniqueFiles.add(entry);
        }
      }
      return Array.from(uniqueFiles);
    } catch {
      return null;
    }
  }

  async listLogGrep(
    pattern: string,
    cwd: string = process.cwd(),
  ): Promise<string[]> {
    const output = await this.run(
      ["log", "--all", `--grep=${pattern}`, "--format=%s"],
      cwd,
    );
    if (!output) {
      return [];
    }
    return output
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  }

  async getConfig(
    key: string,
    cwd: string = process.cwd(),
  ): Promise<string | null> {
    const value = await this.run(["config", key], cwd);
    return value && value.length > 0 ? value : null;
  }

  async setConfig(
    key: string,
    value: string,
    cwd: string = process.cwd(),
  ): Promise<void> {
    await this.runCommand(["config", "--local", key, value], cwd);
  }

  async unsetConfig(
    key: string,
    cwd: string = process.cwd(),
  ): Promise<void> {
    try {
      await execFileAsync("git", ["config", "--local", "--unset-all", key], {
        cwd,
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
      });
    } catch (error: any) {
      // Exit code 5 means the key was not present in local git config
      if (error && (error.code === 5 || error.status === 5)) {
        return;
      }
      const message = error.stderr?.trim() || error.message || String(error);
      throw new Error(
        `Git command failed "git config --local --unset-all ${key}": ${message}`,
      );
    }
  }

  async grep(
    query: string,
    cwd: string = process.cwd(),
    options: GitGrepOptions = {},
  ): Promise<GitGrepMatch[] | null> {
    const args = ["grep", "-n", "-I", "-z"];
    if (options.untracked !== false) {
      args.push("--untracked", "--exclude-standard");
    }
    if (options.caseSensitive === false) {
      args.push("-i");
    }
    if (options.fixedStrings !== false) {
      args.push("-F");
    }
    args.push(query);

    const ignored = options.ignoredDirectories ?? [];
    if (ignored.length > 0) {
      args.push("--");
      for (const dir of ignored) {
        args.push(`:!${dir}`);
      }
    }

    try {
      const { stdout } = await execFileAsync("git", args, {
        cwd,
        encoding: "utf8",
        maxBuffer: 20 * 1024 * 1024,
      });
      return parseGitGrepZOutput(stdout);
    } catch (error: any) {
      // Exit code 1 means 0 matches found in git grep
      if (error && (error.code === 1 || error.status === 1)) {
        return [];
      }
      return null;
    }
  }

  async readFileAtRef(
    ref: string,
    path: string,
    cwd: string = process.cwd(),
  ): Promise<string | null> {
    return this.run(["show", `${ref}:${path}`], cwd);
  }

  async readDeletedFile(
    path: string,
    cwd: string = process.cwd(),
  ): Promise<string | null> {
    const delCommit = await this.run(
      ["log", "-n", "1", "--all", "--diff-filter=D", "--format=%H", "--", path],
      cwd,
    );
    if (!delCommit || !delCommit.trim()) {
      return null;
    }
    return this.run(["show", `${delCommit.trim()}~1:${path}`], cwd);
  }
}

/**
 * Parses null-separated output produced by `git grep -n -I -z`.
 */
export function parseGitGrepZOutput(stdout: string): GitGrepMatch[] {
  if (!stdout || stdout.length === 0) {
    return [];
  }
  const lines = stdout.split("\n");
  const matches: GitGrepMatch[] = [];

  for (const line of lines) {
    if (!line) continue;
    const firstNull = line.indexOf("\0");
    if (firstNull === -1) continue;
    const secondNull = line.indexOf("\0", firstNull + 1);
    if (secondNull === -1) continue;

    const relativePath = line.slice(0, firstNull);
    const lineNumStr = line.slice(firstNull + 1, secondNull);
    const lineNum = parseInt(lineNumStr, 10);
    if (Number.isNaN(lineNum)) continue;

    const snippet = line.slice(secondNull + 1).replace(/\r$/, "");
    matches.push({
      relativePath,
      line: lineNum,
      snippet,
    });
  }

  return matches;
}

/**
 * Shared default singleton instance of GitCliAdapter.
 */
export const defaultVcsAdapter = new GitCliAdapter();
