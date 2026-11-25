/**
 * Active artifact scanner.
 * Scans the workspace filesystem for indexable artifact files (*.RULE-*.md, *.ADR-*.md, *.TASK-*.md) and extracts IDs.
 * Complies with RULE-1.
 */

import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  parseArtifactFilename,
  type DefinitionRegistry,
  type DiscoveredArtifact,
  type IndexableSubtype,
} from "../../domain/index.ts";
import { resolveWorkspaceContext } from "../context/resolver.ts";
import type { WorkspaceContext } from "../context/types.ts";

const IGNORED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".cache",
  ".gemini",
  ".turbo",
  ".next",
  ".local",
  ".Trash",
  "Trash",
  ".cargo",
  ".rustup",
  ".npm",
  ".bun",
  ".yarn",
  ".venv",
  "venv",
  "target",
]);

function matchArtifactFile(
  filename: string,
  filepath: string,
  reg: DefinitionRegistry,
  targetSubtype?: IndexableSubtype,
): DiscoveredArtifact | null {
  const parsed = parseArtifactFilename(filename, reg);
  if (!parsed) {
    return null;
  }
  if (targetSubtype && parsed.subtype !== targetSubtype) {
    return null;
  }
  return {
    id: parsed.id,
    subtype: parsed.subtype,
    tag: parsed.tag,
    slug: parsed.slug,
    filename: parsed.filename,
    filepath,
    isArchived: parsed.isArchived,
    status: "active",
  };
}

async function walkFilesystemForArtifacts(
  rootDir: string,
  reg: DefinitionRegistry,
  targetSubtype?: IndexableSubtype,
): Promise<DiscoveredArtifact[]> {
  const discovered: DiscoveredArtifact[] = [];

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name)) {
          await walk(join(dir, entry.name));
        }
      } else if (entry.isFile()) {
        const matched = matchArtifactFile(
          entry.name,
          join(dir, entry.name),
          reg,
          targetSubtype,
        );
        if (matched) {
          discovered.push(matched);
        }
      }
    }
  }

  await walk(rootDir);
  return discovered;
}

/**
 * Recursively scans directory for active indexable artifact files.
 * Uses Git working-tree enumeration when inside a Git repository (honoring `.gitignore`),
 * falling back to recursive filesystem traversal outside Git worktrees.
 * Can be filtered to a specific subtype (RULE, ADR, or TASK).
 */
export async function scanActiveArtifacts(
  rootDirOrContext?: string | WorkspaceContext,
  subtype?: IndexableSubtype,
  registry?: DefinitionRegistry,
): Promise<DiscoveredArtifact[]> {
  const ctx = resolveWorkspaceContext(rootDirOrContext);
  const rootDir = ctx.root;
  const reg = registry ?? ctx.registry;
  const targetSubtype = subtype
    ? (subtype.toUpperCase() as IndexableSubtype)
    : undefined;

  const vcsFiles = await ctx.vcs.listWorkingTreeFiles(rootDir);
  if (vcsFiles !== null) {
    const discovered: DiscoveredArtifact[] = [];
    for (const relPath of vcsFiles) {
      const segments = relPath.split(/[/\\]/);
      if (segments.slice(0, -1).some((seg) => IGNORED_DIRECTORIES.has(seg))) {
        continue;
      }
      const matched = matchArtifactFile(
        basename(relPath),
        join(rootDir, relPath),
        reg,
        targetSubtype,
      );
      if (matched) {
        discovered.push(matched);
      }
    }
    return discovered;
  }

  return walkFilesystemForArtifacts(rootDir, reg, targetSubtype);
}

/**
 * Returns a deduplicated list of active artifact IDs found on disk for a given subtype.
 */
export async function scanActiveArtifactIds(
  rootDirOrContext?: string | WorkspaceContext,
  subtype?: IndexableSubtype,
  registry?: DefinitionRegistry,
): Promise<string[]> {
  const artifacts = await scanActiveArtifacts(
    rootDirOrContext,
    subtype,
    registry,
  );
  return Array.from(new Set(artifacts.map((a) => a.id)));
}


