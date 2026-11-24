/**
 * Declarative CLI command definition for `modie link <source> <target> [options]`.
 * Exposes `link_artifact` MCP tool via automatic registry projection.
 * Complies with RULE-7, RULE-13, RULE-14, RULE-15, RULE-16, RULE-17,
 * RULE-18, RULE-19, RULE-25 and RULE-27.
 */

import { linkArtifact } from "../../../../core/index.ts";
import {
  defineLinkMutationCommand,
  linkMutationSchema,
  type LinkMutationInput,
} from "./shared.ts";

export const linkSchema = linkMutationSchema;
export type LinkInput = LinkMutationInput;

/**
 * Declarative definition for the root `modie link` command (`link_artifact` MCP tool).
 */
export const linkCommand = defineLinkMutationCommand({
  id: "link_artifact",
  name: "link",
  usage: "modie link <source> <target> [options]",
  description: "Add a validated frontmatter link or dependency",
  agentGuidance:
    "Call this tool to add a frontmatter 'links' reference or 'depends_on' task dependency between two artifacts. Automatically infers 'depends_on' for task-to-task edges and 'links' for governance references, while strictly enforcing subtype compatibility, spatial ancestry/subtree scoping, and DAG acyclicity.",
  helpUsage: "modie link --help",
  mutate: linkArtifact,
  formatStatus: (result, includePath) => {
    const suffix = includePath ? ` in ${result.relativePath}` : "";
    if (result.changed) {
      return `✓ Linked ${result.source.tag} -> ${result.target.tag} (${result.relationship})${suffix}`;
    }
    return `✓ Link ${result.source.tag} -> ${result.target.tag} (${result.relationship}) already present${suffix}`;
  },
});
