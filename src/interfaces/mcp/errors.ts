/**
 * Self-Recovery Error Envelopes for Model Context Protocol (MCP) Tools.
 * Standardizes machine-readable error codes, actionable diagnostics,
 * and concrete recovery objects guiding model self-correction (RULE-25, RULE-26).
 */

import {
  AncestryViolationError,
  ArtifactNotFoundError,
  BlastRadiusBreachError,
  DomainErrorCode,
  InvalidParameterError,
  TaskIncompleteError,
  isModieDomainError,
  type AncestryViolationKind,
} from "../../core/index.ts";

export const McpErrorCode = {
  CRITERIA_INCOMPLETE: "CRITERIA_INCOMPLETE",
  ANCESTRY_VIOLATION: "ANCESTRY_VIOLATION",
  BLAST_RADIUS_BREACH: "BLAST_RADIUS_BREACH",
  ARTIFACT_NOT_FOUND: "ARTIFACT_NOT_FOUND",
  INVALID_PARAMETER: "INVALID_PARAMETER",
  EXECUTION_FAILED: "EXECUTION_FAILED",
} as const;

export type McpErrorCodeType = (typeof McpErrorCode)[keyof typeof McpErrorCode];

export interface McpRecoverySuggestion {
  /**
   * Actionable remediation direction for the agent.
   */
  action: string;

  /**
   * Recommended tool to call for remediation.
   */
  tool: string;

  /**
   * Suggested parameters for the recommended tool call.
   */
  parameters?: Record<string, unknown>;

  /**
   * Human-readable guidance suggestion.
   */
  suggestion?: string;

  /**
   * Unchecked checklist item indices when criteria are incomplete.
   */
  uncheckedItems?: Array<{ item: number; text?: string }>;

  /**
   * Allowed scopes when a boundary breach occurs.
   */
  allowedScopes?: string[];

  /**
   * Valid parameter alternatives when validation fails.
   */
  validAlternatives?: string[];

  [key: string]: unknown;
}

export interface McpErrorPayload {
  isError: true;
  code: McpErrorCodeType | string;
  message: string;
  diagnostic: string;
  recovery: McpRecoverySuggestion;
  [key: string]: unknown;
}

/**
 * Custom error class for MCP tool execution failures with structured self-recovery guidance.
 */
export class McpToolError extends Error {
  readonly isError = true as const;
  readonly code: McpErrorCodeType | string;
  readonly diagnostic: string;
  readonly recovery: McpRecoverySuggestion;

  constructor(options: {
    code: McpErrorCodeType | string;
    message: string;
    diagnostic: string;
    recovery: McpRecoverySuggestion;
  }) {
    super(options.message);
    this.name = "McpToolError";
    this.code = options.code;
    this.diagnostic = options.diagnostic;
    this.recovery = options.recovery;
  }

  toPayload(): McpErrorPayload {
    return {
      isError: true,
      code: this.code,
      message: this.message,
      diagnostic: this.diagnostic,
      recovery: this.recovery,
    };
  }

  static criteriaIncomplete(options: {
    taskId?: string;
    message: string;
    uncheckedItems?: Array<{ item: number; text?: string }>;
  }): McpToolError {
    const taskId = options.taskId ?? "current";
    const uncheckedIndices = options.uncheckedItems?.map((u) => u.item) ?? [];
    return new McpToolError({
      code: McpErrorCode.CRITERIA_INCOMPLETE,
      message: options.message,
      diagnostic:
        "Task acceptance criteria checklist items remain incomplete. All acceptance criteria must be satisfied before task completion or branch merging.",
      recovery: {
        action:
          "Call check_criteria with items to verify remaining acceptance criteria before completing the task.",
        tool: "check_criteria",
        parameters: {
          task_id: taskId !== "current" ? taskId : undefined,
          items: uncheckedIndices.length > 0 ? uncheckedIndices : [1],
        },
        suggestion:
          "Verify remaining acceptance criteria using check_criteria(items=[...]).",
        uncheckedItems: options.uncheckedItems,
      },
    });
  }

  static ancestryViolation(options: {
    message: string;
    kind?: AncestryViolationKind;
    ruleId?: string;
    sourceTag?: string;
    targetTag?: string;
    sourceScope?: string;
    targetScope?: string;
  }): McpToolError {
    const isAdrRule =
      options.kind === "adr_rule_scope" ||
      options.kind === "relocation_adr_scope" ||
      (!options.kind && /adr rule scope violation/i.test(options.message));
    const isTaskGovernance =
      options.kind === "task_governance_scope" ||
      (!options.kind && /task governance scope violation/i.test(options.message));
    const isAdrScope = options.kind === "adr_scope";
    let diagnostic =
      "Rule justification ancestry violation: rules may only be justified by ADRs residing in the rule's directory or an ancestor directory up to the workspace root. Sideways and descendant links are prohibited.";

    if (isAdrRule) {
      diagnostic =
        "ADR rule scope violation: target rules must reside in the ADR's directory or a descendant subtree.";
    } else if (isAdrScope) {
      diagnostic =
        "ADR scope violation: target ADRs must reside in the source ADR's directory or an ancestor directory.";
    } else if (isTaskGovernance) {
      diagnostic =
        "Task governance scope violation: tasks may only cite rules and ADRs residing in the task's directory or an ancestor directory.";
    }

    return new McpToolError({
      code: McpErrorCode.ANCESTRY_VIOLATION,
      message: options.message,
      diagnostic,
      recovery: {
        action:
          "Inspect container hierarchy and governing scopes via task_context before establishing links.",
        tool: "task_context",
        parameters: {},
        suggestion:
          "Ensure source and target artifacts follow spatial hierarchy rules. Inspect enclosing scopes using task_context or directory_context.",
      },
    });
  }

  static blastRadiusBreach(options: {
    message: string;
    targetPath?: string;
    scopeDir?: string;
  }): McpToolError {
    return new McpToolError({
      code: McpErrorCode.BLAST_RADIUS_BREACH,
      message: options.message,
      diagnostic:
        "All task implementation mutations and declared targets must reside strictly at or below the governing task's scope directory. Modifying ancestral or sibling directories violates the task blast radius.",
      recovery: {
        action:
          "Confine mutations strictly within or below the active task's declared scope directory, or author a dedicated task at an ancestor scope.",
        tool: "task_context",
        parameters: {},
        suggestion:
          "Check the active task's declared scope with task_context and confine modifications to that directory.",
      },
    });
  }

  static artifactNotFound(options: {
    message: string;
    identifier?: string;
  }): McpToolError {
    return new McpToolError({
      code: McpErrorCode.ARTIFACT_NOT_FOUND,
      message: options.message,
      diagnostic:
        "The requested artifact tag or identifier could not be resolved in the workspace filesystem or active artifact registry.",
      recovery: {
        action:
          "Verify valid artifact tags using read_artifact, or inspect active tasks via modie://tasks/ready.",
        tool: "read_artifact",
        parameters: options.identifier ? { tag: options.identifier } : {},
        suggestion:
          "Verify the artifact identifier (e.g. 'RULE-<id>', 'TASK-<id>'). Use modie://tasks/ready to discover ready tasks.",
      },
    });
  }

  static invalidParameter(options: {
    message: string;
    parameter?: string;
    validAlternatives?: string[];
    tool?: string;
    suggestedParameters?: Record<string, unknown>;
  }): McpToolError {
    return new McpToolError({
      code: McpErrorCode.INVALID_PARAMETER,
      message: options.message,
      diagnostic:
        "One or more arguments provided to the tool failed schema validation or logical consistency checks.",
      recovery: {
        action:
          "Correct the tool arguments according to the tool input schema.",
        tool: options.tool ?? "task_context",
        parameters: options.suggestedParameters,
        validAlternatives: options.validAlternatives,
        suggestion: "Inspect the tool's inputSchema and pass valid parameters.",
      },
    });
  }
}

function extractRawErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "object" && error !== null && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error ?? "Unknown execution error");
}

function classifyTypedDomainError(
  error: unknown,
  rawMessage: string,
  toolName: string,
  args: Record<string, unknown>,
): McpErrorPayload | null {
  if (error instanceof TaskIncompleteError) {
    if (
      error.reason === "artifact_not_completed" ||
      error.reason === "no_completion_record"
    ) {
      return {
        isError: true,
        code: McpErrorCode.EXECUTION_FAILED,
        message: rawMessage,
        diagnostic:
          "Task completion ceremony has not been finalized prior to branch merge.",
        recovery: {
          action:
            "Complete the task via complete_task before merging the task branch.",
          tool: "complete_task",
          parameters: error.taskId ? { task_id: error.taskId } : {},
          suggestion:
            "Verify all acceptance criteria and run complete_task to delete the task artifact and merge.",
        },
      };
    }

    return McpToolError.criteriaIncomplete({
      taskId:
        error.taskId ||
        (typeof args.task_id === "string" ? args.task_id : undefined),
      message: rawMessage,
      uncheckedItems:
        error.uncheckedItems && error.uncheckedItems.length > 0
          ? error.uncheckedItems
          : undefined,
    }).toPayload();
  }

  if (error instanceof AncestryViolationError) {
    return McpToolError.ancestryViolation({
      message: rawMessage,
      kind: error.kind,
      sourceTag: error.sourceTag,
      targetTag: error.targetTag,
      sourceScope: error.sourceScope,
      targetScope: error.targetScope,
    }).toPayload();
  }

  if (error instanceof BlastRadiusBreachError) {
    return McpToolError.blastRadiusBreach({
      message: rawMessage,
      targetPath: error.targetPath,
      scopeDir: error.scopeDir,
    }).toPayload();
  }

  if (error instanceof ArtifactNotFoundError) {
    return McpToolError.artifactNotFound({
      message: rawMessage,
      identifier: error.identifier,
    }).toPayload();
  }

  if (error instanceof InvalidParameterError) {
    return McpToolError.invalidParameter({
      message: rawMessage,
      parameter: error.parameter,
      validAlternatives: error.validAlternatives,
      tool: toolName,
      suggestedParameters: args,
    }).toPayload();
  }

  if (isModieDomainError(error)) {
    switch (error.code) {
      case DomainErrorCode.CRITERIA_INCOMPLETE:
        return McpToolError.criteriaIncomplete({
          taskId: typeof args.task_id === "string" ? args.task_id : undefined,
          message: rawMessage,
        }).toPayload();
      case DomainErrorCode.ANCESTRY_VIOLATION:
        return McpToolError.ancestryViolation({
          message: rawMessage,
        }).toPayload();
      case DomainErrorCode.BLAST_RADIUS_BREACH:
        return McpToolError.blastRadiusBreach({
          message: rawMessage,
        }).toPayload();
      case DomainErrorCode.ARTIFACT_NOT_FOUND:
        return McpToolError.artifactNotFound({
          message: rawMessage,
        }).toPayload();
      case DomainErrorCode.INVALID_PARAMETER:
        return McpToolError.invalidParameter({
          message: rawMessage,
          tool: toolName,
          suggestedParameters: args,
        }).toPayload();
      default:
        return null;
    }
  }

  return null;
}

/**
 * Converts any caught error into a standardized model-recoverable McpErrorPayload.
 * Matches typed core domain errors structurally first (`instanceof` and canonical
 * `DomainErrorCode`), retaining message-pattern fallback only for unclassified/external errors.
 */
export function toMcpErrorPayload(
  error: unknown,
  context: { toolName?: string; args?: Record<string, unknown> } = {},
): McpErrorPayload {
  if (error instanceof McpToolError) {
    return error.toPayload();
  }

  const rawMessage = extractRawErrorMessage(error);
  const toolName = context.toolName ?? "task_context";
  const args = context.args ?? {};

  // Structural classification for typed core domain errors
  const typedPayload = classifyTypedDomainError(error, rawMessage, toolName, args);
  if (typedPayload) {
    return typedPayload;
  }

  // Fallback heuristics for unclassified or external errors:
  // 1. Check for acceptance criteria incomplete (RULE-21, RULE-22)
  if (
    /incomplete acceptance criteria|acceptance criteria remain unchecked|no acceptance criteria checklist items/i.test(
      rawMessage,
    )
  ) {
    const taskIdMatch = rawMessage.match(
      /(?:task\s+["']?(?:TASK-)?([a-zA-Z0-9_-]+)|TASK-([a-zA-Z0-9_-]+))/i,
    );
    const taskId =
      taskIdMatch?.[1] ??
      taskIdMatch?.[2] ??
      (typeof args.task_id === "string" ? args.task_id : undefined);

    // Extract unchecked indices if formatted as list (e.g. "- [ ] [1] Item" or "- [ ] Item")
    const uncheckedItems: Array<{ item: number; text?: string }> = [];
    const itemMatches = rawMessage.matchAll(/\[(?:item\s+)?(\d+)\]/gi);
    for (const m of itemMatches) {
      const idx = Number.parseInt(m[1]!, 10);
      if (!Number.isNaN(idx) && !uncheckedItems.some((u) => u.item === idx)) {
        uncheckedItems.push({ item: idx });
      }
    }

    return McpToolError.criteriaIncomplete({
      taskId,
      message: rawMessage,
      uncheckedItems: uncheckedItems.length > 0 ? uncheckedItems : undefined,
    }).toPayload();
  }

  // 2. Check for ancestry violations
  if (
    /ancestry violation|rule scope violation|adr scope violation|task governance scope violation|sideways link/i.test(
      rawMessage,
    )
  ) {
    const sourceScopeMatch = rawMessage.match(/scope\s+["']([^"']+)["']/i);
    const sourceScope = sourceScopeMatch?.[1];

    return McpToolError.ancestryViolation({
      message: rawMessage,
      sourceScope,
    }).toPayload();
  }

  // 3. Check for blast radius breach (RULE-6)
  if (
    /downward blast radius|escapes task scope directory|blast radius/i.test(
      rawMessage,
    )
  ) {
    const pathMatch = rawMessage.match(/target path\s+["']([^"']+)["']/i);
    const targetPath = pathMatch?.[1];

    return McpToolError.blastRadiusBreach({
      message: rawMessage,
      targetPath,
    }).toPayload();
  }

  // 4. Check for missing artifact / task not found (RULE-29, RULE-34)
  if (
    /was not found across active or archived|was not found among active tasks|was not found on disk|artifact .* was not found|task .* was not found/i.test(
      rawMessage,
    )
  ) {
    const idMatch = rawMessage.match(
      /(?:Artifact|Task|rule|adr)\s+["']([^"']+)["']/i,
    );
    const identifier = idMatch?.[1];

    return McpToolError.artifactNotFound({
      message: rawMessage,
      identifier,
    }).toPayload();
  }

  // 5. Check for invalid parameter or missing context
  if (
    /no task_id specified|subject artifact target must be specified|no target artifacts specified|invalid item index|unsupported (?:task lifecycle )?action|invalid scope|invalid parameter|validation failed/i.test(
      rawMessage,
    )
  ) {
    return McpToolError.invalidParameter({
      message: rawMessage,
      tool: toolName,
      suggestedParameters: args,
    }).toPayload();
  }

  // 6. Generic execution error
  return {
    isError: true,
    code: McpErrorCode.EXECUTION_FAILED,
    message: rawMessage,
    diagnostic: `Execution failure encountered while executing MCP tool "${toolName}".`,
    recovery: {
      action: "Inspect current task context and parameters using task_context.",
      tool: "task_context",
      parameters: {},
      suggestion: "Verify arguments and repository context before retrying.",
    },
  };
}

/**
 * Standardizes MCP tool execution error responses for the Model Context Protocol.
 * Emits diagnostics to stderr and returns structured JSON envelope
 * in both `content[0].text` and `structuredContent`.
 */
export function formatMcpToolError(
  error: unknown,
  toolName: string,
  args: Record<string, unknown> = {},
  stderr?: (msg: string) => void,
) {
  const payload = toMcpErrorPayload(error, { toolName, args });
  stderr?.(`[${toolName}] ${payload.code}: ${payload.message}`);

  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}
