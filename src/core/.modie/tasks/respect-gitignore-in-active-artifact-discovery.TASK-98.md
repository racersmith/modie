---
summary: Exclude gitignored directories and files during active artifact scanning so framework build outputs do not produce duplicate governance artifacts.

depends_on: []

links:
  - RULE-1
  - RULE-34
  - RULE-35
  - RULE-38
---

# Context

Active artifact discovery currently performs a recursive filesystem walk that only skips a hardcoded list of ignored directory names and never consults .gitignore. When build tools such as SvelteKit copy scoped Modie artifacts into a gitignored build directory, Modie surfaces duplicate copies of those tasks and artifacts.

Extend the VCS abstraction with a Git-native file listing capability (using tracked and untracked files with standard ignore exclusion) and use it in the active artifact scanner when operating inside a Git worktree, falling back to the filesystem walker for non-Git directories. Keep the engine-to-platform dependency boundary unidirectional.

# Acceptance Criteria

- [x] The VCS abstraction provides a method to enumerate non-ignored tracked and untracked files honoring repository, nested, and standard Git ignore rules.
- [x] Active artifact discovery excludes files inside gitignored directories (including framework build outputs) while still discovering tracked and untracked non-ignored artifacts in Git repositories.
- [x] Active artifact discovery falls back to recursive filesystem traversal with default ignored directories when executed outside a Git worktree.
- [x] Isolated fixture tests verify that gitignored copies of indexable artifacts are excluded from discovery while non-ignored tracked and untracked artifacts are returned, and that non-Git fallback behavior remains intact.
- [x] All repository verification checks pass without regressions or layering violations.
- [x] User Review
