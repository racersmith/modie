/**
 * Declarative CLI command definition for `modie unlink <source> <target> [options]`.
 * Exposes `unlink_artifact` MCP tool via automatic registry projection.
 * Complies with RULE-25 and RULE-27.
 */

import { unlinkArtifact } from "../../../../core/index.ts";
import {
  defineLinkMutationCommand,
  linkMutationSchema,
  type LinkMutationInput,
} from "./shared.ts";

export const unlinkSchema = linkMutationSchema;
export type UnlinkInput = LinkMutationInput;

/**
 * Declarative definition for the root `modie unlink` command (`unlink_artifact` MCP tool).
 */
export const unlinkCommand = defineLinkMutationCommand({
  id: "unlink_artifact",
  name: "unlink",
  usage: "modie unlink <source> <target> [options]",
  description: "Remove a frontmatter link or dependency",
  agentGuidance:
    "Call this tool to remove a frontmatter 'links' reference or 'depends_on' task dependency from a source artifact without modifying its Markdown body or corrupting YAML structure.",
  helpUsage: "modie unlink --help",
  mutate: unlinkArtifact,
  formatStatus: (result, includePath) => {
    const suffix = includePath ? ` in ${result.relativePath}` : "";
    if (result.changed) {
      return `✓ Unlinked ${result.source.tag} -x-> ${result.target.tag} (${result.relationship})${suffix}`;
    }
    return `✓ Link ${result.source.tag} -> ${result.target.tag} (${result.relationship}) was not present${suffix}`;
  },
});
