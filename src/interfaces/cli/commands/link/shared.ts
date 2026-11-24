/**
 * Shared declarative CLI command builder for frontmatter link/unlink mutations.
 * Complies with RULE-25 and RULE-27.
 */

import { z } from "zod";
import type {
  ArtifactLinkRelationship,
  LinkMutationResult,
} from "../../../../core/index.ts";
import {
  defineCommand,
  type CliCommandDefinition,
} from "../../framework/index.ts";

export const linkMutationSchema = z.object({
  source: z
    .string()
    .min(1, "Source artifact identifier is required")
    .describe("Source artifact tag (e.g. RULE-16, ADR-5), slug, or file path"),
  target: z
    .string()
    .min(1, "Target artifact identifier is required")
    .describe("Target artifact tag (e.g. ADR-5, RULE-13), slug, or file path"),
  relationship: z
    .enum(["links", "depends_on"])
    .optional()
    .describe(
      "Optional explicit frontmatter relationship field override ('links' or 'depends_on'). Automatically inferred from artifact subtypes when omitted.",
    ),
  type: z
    .enum(["links", "depends_on"])
    .optional()
    .describe(
      "Optional alias for relationship ('links' or 'depends_on'). Automatically inferred when omitted.",
    ),
});

export type LinkMutationInput = z.infer<typeof linkMutationSchema>;

export interface DefineLinkMutationCommandOptions {
  id: string;
  name: string;
  usage: string;
  description: string;
  agentGuidance: string;
  helpUsage: string;
  mutate: (options: {
    source: string;
    target: string;
    relationship?: ArtifactLinkRelationship;
    cwd: string;
  }) => Promise<LinkMutationResult>;
  formatStatus: (result: LinkMutationResult, includePath: boolean) => string;
}

export function defineLinkMutationCommand(
  options: DefineLinkMutationCommandOptions,
): CliCommandDefinition<
  Record<string, any>,
  LinkMutationResult,
  typeof linkMutationSchema
> {
  return defineCommand({
    id: options.id,
    name: options.name,
    summaryUsage: "<source> <target>",
    usage: options.usage,
    description: options.description,
    agentGuidance: options.agentGuidance,
    helpUsage: options.helpUsage,
    schema: linkMutationSchema,
    positionals: [
      {
        name: "source",
        required: true,
        missingError: `Error: Missing required source artifact identifier. Usage: ${options.usage}`,
      },
      {
        name: "target",
        required: true,
        missingError: `Error: Missing required target artifact identifier. Usage: ${options.usage}`,
      },
    ],
    flags: {
      type: {
        short: "t",
        property: "relationship",
        aliases: ["relationship"],
        placeholder: "<links|depends_on>",
        description:
          "Explicit frontmatter relationship field override ('links' or 'depends_on')",
      },
    },
    execute: async (input, context) => {
      const relationship = input.relationship ?? input.type;
      return options.mutate({
        source: input.source,
        target: input.target,
        relationship,
        cwd: context.cwd,
      });
    },
    render: (result, context) => {
      context.stdout(result.relativePath);
      context.stderr(options.formatStatus(result, true));
    },
    renderJson: (result, context) => {
      context.stdout(JSON.stringify(result, null, 2));
      context.stderr(options.formatStatus(result, false));
    },
  });
}
