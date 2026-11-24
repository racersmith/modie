/**
 * Model Context Protocol (MCP) server implementation for Modie.
 * Registers 13 singular-purpose agent tools with flat Zod input/output schemas,
 * declared behavioral annotations, stateless parameters with Git branch fallback,
 * and token economy progressive disclosure (RULE-25, RULE-26).
 */

import {
  McpServer,
  type McpServerOptions,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import {
  MODIE_VERSION,
  type IVcsAdapter,
  type WorkspaceContext,
} from "../../core/index.ts";
import { formatMcpToolError } from "./errors.ts";
import { createDynamicWorkspaceManager } from "./roots.ts";
import {
  handleArchiveArtifact,
  handleCheckCriteria,
  handleCompleteTask,
  handleCreateAdr,
  handleCreateMotive,
  handleCreateRule,
  handleCreateTask,
  handleDirectoryContext,
  handleLinkArtifacts,
  handleReadArtifact,
  handleSparkAdd,
  handleStartTask,
  handleTaskContext,
} from "./handlers/index.ts";
import { loadMcpInstructions } from "./instructions.ts";
import { registerAllResources } from "./resources.ts";
import {
  archiveArtifactOutputSchema,
  archiveArtifactSchema,
  checkCriteriaOutputSchema,
  checkCriteriaSchema,
  completeTaskOutputSchema,
  completeTaskSchema,
  createAdrSchema,
  createArtifactOutputSchema,
  createMotiveOutputSchema,
  createMotiveSchema,
  createRuleSchema,
  createTaskSchema,
  directoryContextSchema,
  linkArtifactsOutputSchema,
  linkArtifactsSchema,
  readArtifactSchema,
  sparkAddMcpSchema,
  sparkAddOutputSchema,
  startTaskSchema,
  taskContextSchema,
} from "./schemas.ts";

export interface ModieMcpServerOptions {
  /**
   * Root working directory for workspace operations (defaults to process.cwd()).
   */
  cwd?: string;

  /**
   * Optional custom VCS adapter.
   */
  vcs?: IVcsAdapter;

  /**
   * Explicit workspace context container.
   */
  workspace?: WorkspaceContext;

  /**
   * Underlying MCP server options.
   */
  serverOptions?: McpServerOptions;

  /**
   * Diagnostics/logging stderr sink (never emit human diagnostics to stdout in stdio mode).
   */
  stderr?: (msg: string) => void;
}

interface ToolAnnotations {
  readOnlyHint: boolean;
  idempotentHint: boolean;
  destructiveHint: boolean;
}

type WorkspaceToolInputSchema = z.ZodObject<
  z.ZodRawShape & { workspace?: z.ZodType<string | undefined> }
>;

type StructuredToolOutputSchema = z.ZodObject<z.ZodRawShape>;

/**
 * Creates and initializes a Modie MCP server with the 13 singular agent tools
 * and ambient governance resources.
 */
export function createModieMcpServer(
  options: ModieMcpServerOptions = {},
): McpServer {
  const envCwd = process.env.MODIE_CWD?.trim();
  const cwd = options.cwd || (envCwd ? envCwd : process.cwd());
  const stderr =
    options.stderr ?? ((msg: string) => process.stderr.write(msg + "\n"));

  const instructions =
    options.serverOptions?.instructions ?? loadMcpInstructions();

  const server = new McpServer(
    {
      name: "modie",
      version: MODIE_VERSION,
    },
    {
      ...options.serverOptions,
      instructions,
    },
  );

  const dynamicManager = createDynamicWorkspaceManager(server, {
    initialCwd: cwd,
    explicitWorkspace: options.workspace,
    vcs: options.vcs,
    hasExplicitEnvCwd: Boolean(envCwd),
    stderr,
  });
  const workspace = dynamicManager.workspace;

  const executeWithWorkspace = async <
    TInput extends WorkspaceToolInputSchema,
    TResult,
  >(
    name: string,
    inputSchema: TInput,
    rawArgs: z.output<WorkspaceToolInputSchema>,
    run: (args: z.output<TInput>, ctx: WorkspaceContext) => Promise<TResult>,
    formatSuccess: (result: TResult) => CallToolResult,
  ): Promise<CallToolResult> => {
    try {
      const args = inputSchema.parse(rawArgs);
      const workspaceArg =
        typeof args.workspace === "string" ? args.workspace : undefined;
      const callWorkspace =
        await dynamicManager.resolveCallWorkspace(workspaceArg);
      return formatSuccess(await run(args, callWorkspace));
    } catch (error: unknown) {
      return formatMcpToolError(error, name, rawArgs, stderr);
    }
  };

  const registerMarkdownTool = <TInput extends WorkspaceToolInputSchema>(
    name: string,
    config: {
      description: string;
      inputSchema: TInput;
      annotations: ToolAnnotations;
    },
    handler: (args: z.output<TInput>, ctx: WorkspaceContext) => Promise<string>,
  ) => {
    server.registerTool<z.ZodType, WorkspaceToolInputSchema>(
      name,
      {
        description: config.description,
        inputSchema: config.inputSchema,
        annotations: config.annotations,
      },
      (rawArgs) =>
        executeWithWorkspace(name, config.inputSchema, rawArgs, handler, (text) => ({
          content: [{ type: "text" as const, text }],
        })),
    );
  };

  const registerStructuredTool = <
    TInput extends WorkspaceToolInputSchema,
    TOutput extends StructuredToolOutputSchema,
  >(
    name: string,
    config: {
      description: string;
      inputSchema: TInput;
      outputSchema: TOutput;
      annotations: ToolAnnotations;
    },
    handler: (
      args: z.output<TInput>,
      ctx: WorkspaceContext,
    ) => Promise<z.output<TOutput>>,
  ) => {
    server.registerTool<StructuredToolOutputSchema, WorkspaceToolInputSchema>(
      name,
      {
        description: config.description,
        inputSchema: config.inputSchema,
        outputSchema: config.outputSchema,
        annotations: config.annotations,
      },
      (rawArgs) =>
        executeWithWorkspace(
          name,
          config.inputSchema,
          rawArgs,
          handler,
          (result) => ({
            content: [
              {
                type: "text" as const,
                text: JSON.stringify(result, null, 2),
              },
            ],
            structuredContent: result,
          }),
        ),
    );
  };

  // Cluster 1: Spatial & Artifact Exploration Tools (Plaintext/Markdown)
  registerMarkdownTool(
    "directory_context",
    {
      description:
        "Inspect architectural context for a directory scope: upward motives, governing rules, and child directory motives. Accepts path and mode ('summary' | 'detailed').",
      inputSchema: directoryContextSchema,
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
      },
    },
    handleDirectoryContext,
  );

  registerMarkdownTool(
    "read_artifact",
    {
      description:
        "Inspect any governance artifact (RULE, ADR, TASK) by tag. Returns unescaped Markdown with an appendix.",
      inputSchema: readArtifactSchema,
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
      },
    },
    handleReadArtifact,
  );

  registerMarkdownTool(
    "task_context",
    {
      description:
        "High-signal Mission Brief in Markdown: active branch, scope, blast radius constraint, acceptance criteria, and governing rule invariants.",
      inputSchema: taskContextSchema,
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
      },
    },
    handleTaskContext,
  );

  // Cluster 2: Task Lifecycle State Machine Tools
  registerMarkdownTool(
    "start_task",
    {
      description:
        "Check out or create hierarchical task branch (from active non-protected non-task branch or trunk for root tasks, or from parent task branch for sub-tasks), verify dependencies, and return active Mission Brief in Markdown.",
      inputSchema: startTaskSchema,
      annotations: {
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
    },
    handleStartTask,
  );

  registerStructuredTool(
    "check_criteria",
    {
      description:
        "Atomically mark 1-based acceptance criteria complete or incomplete. Returns updated progress.",
      inputSchema: checkCriteriaSchema,
      outputSchema: checkCriteriaOutputSchema,
      annotations: {
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
    },
    handleCheckCriteria,
  );

  registerStructuredTool(
    "complete_task",
    {
      description:
        "Execute atomic two-phase commit completion ceremony, verify criteria, merge into target branch (parent task branch for sub-tasks, recorded origin branch or trunk for root tasks), and delete task branch.",
      inputSchema: completeTaskSchema,
      outputSchema: completeTaskOutputSchema,
      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
        destructiveHint: true,
      },
    },
    handleCompleteTask,
  );

  // Cluster 3: Dedicated Artifact Authoring Tools
  registerStructuredTool(
    "create_rule",
    {
      description:
        "Author a RULE. LITMUS TEST: Enduring, falsifiable invariant verifiable in code/tests. Never for temporary tasks or subjective styles.",
      inputSchema: createRuleSchema,
      outputSchema: createArtifactOutputSchema,
      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
        destructiveHint: false,
      },
    },
    handleCreateRule,
  );

  registerStructuredTool(
    "create_adr",
    {
      description:
        "Author an ADR. LITMUS TEST: Decision must actively constrain future code. Never author an ADR for deletions, refactors, or sunsets (use archive_artifact or an ephemeral task).",
      inputSchema: createAdrSchema,
      outputSchema: createArtifactOutputSchema,
      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
        destructiveHint: false,
      },
    },
    handleCreateAdr,
  );

  registerStructuredTool(
    "create_task",
    {
      description:
        "Author a TASK (mints root TASK-<id> on trunk, or sub-task TASK-<parent>-<seq> when on parent branch task/<parent>-<slug> via start_task). LITMUS TEST: Converged execution contract with binary criteria ending with User Review. If still inchoate or exploring, use spark_add.",
      inputSchema: createTaskSchema,
      outputSchema: createArtifactOutputSchema,
      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
        destructiveHint: false,
      },
    },
    handleCreateTask,
  );

  registerStructuredTool(
    "create_motive",
    {
      description:
        "Author a MOTIVE. LITMUS TEST: Enduring architectural reason and domain boundary for this directory node. Never for setup steps or file inventories.",
      inputSchema: createMotiveSchema,
      outputSchema: createMotiveOutputSchema,
      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
        destructiveHint: false,
      },
    },
    handleCreateMotive,
  );

  // Cluster 4: Graph Mutation & Incubation Tools
  registerStructuredTool(
    "link_artifacts",
    {
      description:
        "Establish directional frontmatter relationships (links, depends_on) between artifacts.",
      inputSchema: linkArtifactsSchema,
      outputSchema: linkArtifactsOutputSchema,
      annotations: {
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
    },
    handleLinkArtifacts,
  );

  registerStructuredTool(
    "archive_artifact",
    {
      description:
        "Archive an obsolete RULE or ADR artifact, marking it archived and auditing inbound references.",
      inputSchema: archiveArtifactSchema,
      outputSchema: archiveArtifactOutputSchema,
      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
        destructiveHint: true,
      },
    },
    handleArchiveArtifact,
  );

  registerStructuredTool(
    "spark_add",
    {
      description:
        "Capture a SPARK. LITMUS TEST: Raw, inchoate idea or out-of-scope finding requiring no formal design, branch, or criteria.",
      inputSchema: sparkAddMcpSchema,
      outputSchema: sparkAddOutputSchema,
      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
        destructiveHint: false,
      },
    },
    handleSparkAdd,
  );

  // Ambient Resources (RULE-25, RULE-26)
  registerAllResources(server, {
    cwd,
    workspace,
    instructions,
    resolveWorkspace: dynamicManager.resolveCallWorkspace,
  });

  return server;
}
