/**
 * Unit and integration tests for typed core domain errors and structural MCP error translation.
 * @verifies RULE-6, RULE-16, RULE-17, RULE-22, RULE-25, RULE-26, RULE-34, RULE-35
 */

import { describe, expect, it } from "bun:test";
import {
  AncestryViolationError,
  ArtifactNotFoundError,
  BlastRadiusBreachError,
  DomainErrorCode,
  InvalidParameterError,
  ModieDomainError,
  TaskIncompleteError,
  checkTaskItem,
  completeTask,
  formatArtifactTag,
  isModieDomainError,
  resolveArtifactByTag,
  resolveTaskFile,
  validateLinkTarget,
  validateTaskScope,
} from "../../core/index.ts";
import { createFixtureWorkspace } from "../../core/platform/testing/index.ts";
import { McpErrorCode, toMcpErrorPayload } from "./errors.ts";

describe("Typed Core Domain Errors & Structural MCP Error Translation", () => {
  // @verifies RULE-25, RULE-26
  it("should classify typed core domain errors structurally regardless of message wording", () => {
    const taskTag = formatArtifactTag("TASK", 404);
    const ruleTag = formatArtifactTag("RULE", 404);

    // 1. TaskIncompleteError with opaque message and structured uncheckedItems
    const criteriaErr = new TaskIncompleteError("opaque criteria failure", {
      taskId: "404",
      reason: "incomplete_criteria",
      incompleteCriteriaCount: 2,
      uncheckedItems: [
        { item: 2, text: "Run tests" },
        { item: 3, text: "User Review" },
      ],
    });
    expect(isModieDomainError(criteriaErr)).toBe(true);
    expect(criteriaErr.code).toBe(DomainErrorCode.CRITERIA_INCOMPLETE);

    const criteriaPayload = toMcpErrorPayload(criteriaErr, {
      toolName: "complete_task",
    });
    expect(criteriaPayload.code).toBe(McpErrorCode.CRITERIA_INCOMPLETE);
    expect(criteriaPayload.recovery.tool).toBe("check_criteria");
    expect(criteriaPayload.recovery.parameters?.items).toEqual([2, 3]);
    expect(criteriaPayload.recovery.uncheckedItems).toEqual([
      { item: 2, text: "Run tests" },
      { item: 3, text: "User Review" },
    ]);

    // 2. AncestryViolationError with opaque message and structural kind
    const adrRuleErr = new AncestryViolationError("opaque spatial failure", {
      kind: "adr_rule_scope",
      sourceTag: formatArtifactTag("ADR", 404),
      targetTag: ruleTag,
      sourceScope: "src/a",
      targetScope: "src/b",
    });
    const adrRulePayload = toMcpErrorPayload(adrRuleErr, {
      toolName: "link_artifacts",
    });
    expect(adrRulePayload.code).toBe(McpErrorCode.ANCESTRY_VIOLATION);
    expect(adrRulePayload.diagnostic).toContain("ADR rule scope violation");

    const taskGovErr = new AncestryViolationError("opaque spatial failure", {
      kind: "task_governance_scope",
    });
    expect(toMcpErrorPayload(taskGovErr).diagnostic).toContain(
      "Task governance scope violation",
    );

    // 3. BlastRadiusBreachError with opaque message
    const blastErr = new BlastRadiusBreachError("opaque boundary failure", {
      targetPath: "../outside.ts",
      scopeDir: "src/sub",
      reason: "downward_blast_radius",
    });
    const blastPayload = toMcpErrorPayload(blastErr, {
      toolName: "create_task",
    });
    expect(blastPayload.code).toBe(McpErrorCode.BLAST_RADIUS_BREACH);
    expect(blastPayload.recovery.tool).toBe("task_context");

    // 4. ArtifactNotFoundError with opaque message
    const notFoundErr = new ArtifactNotFoundError("opaque lookup failure", {
      identifier: taskTag,
      subtype: "TASK",
    });
    const notFoundPayload = toMcpErrorPayload(notFoundErr, {
      toolName: "read_artifact",
    });
    expect(notFoundPayload.code).toBe(McpErrorCode.ARTIFACT_NOT_FOUND);
    expect(notFoundPayload.recovery.parameters).toEqual({ tag: taskTag });

    // 5. InvalidParameterError with opaque message and validAlternatives
    const invalidParamErr = new InvalidParameterError("opaque input failure", {
      parameter: "base",
      validAlternatives: ["task/10-parent"],
    });
    const invalidParamPayload = toMcpErrorPayload(invalidParamErr, {
      toolName: "start_task",
      args: { base: "main" },
    });
    expect(invalidParamPayload.code).toBe(McpErrorCode.INVALID_PARAMETER);
    expect(invalidParamPayload.recovery.validAlternatives).toEqual([
      "task/10-parent",
    ]);
    expect(invalidParamPayload.recovery.tool).toBe("start_task");

    // 6. Generic ModieDomainError code contract without specific subclass
    const genericDomainErr = new ModieDomainError(
      DomainErrorCode.BLAST_RADIUS_BREACH,
      "unrecognized custom message",
    );
    expect(toMcpErrorPayload(genericDomainErr).code).toBe(
      McpErrorCode.BLAST_RADIUS_BREACH,
    );
  });

  // @verifies RULE-25, RULE-26
  it("should map unfinalized task completion errors to complete_task recovery and retain regex fallback for external errors", () => {
    const unfinalizedErr = new TaskIncompleteError("artifact still on disk", {
      taskId: "405",
      reason: "artifact_not_completed",
    });
    const unfinalizedPayload = toMcpErrorPayload(unfinalizedErr);
    expect(unfinalizedPayload.code).toBe(McpErrorCode.EXECUTION_FAILED);
    expect(unfinalizedPayload.recovery.tool).toBe("complete_task");
    expect(unfinalizedPayload.recovery.parameters).toEqual({ task_id: "405" });

    // Unclassified external Error still falls back to message patterns
    const externalErr = new Error(
      "Downward blast radius violation from external adapter",
    );
    expect(toMcpErrorPayload(externalErr).code).toBe(
      McpErrorCode.BLAST_RADIUS_BREACH,
    );

    const unknownErr = new Error("Unexpected disk I/O failure");
    expect(toMcpErrorPayload(unknownErr, { toolName: "read_artifact" }).code).toBe(
      McpErrorCode.EXECUTION_FAILED,
    );
  });

  // @verifies RULE-6, RULE-16, RULE-22, RULE-34, RULE-35
  it("should throw typed domain errors from core scope, linking, query, and lifecycle services", async () => {
    const ws = await createFixtureWorkspace("modie-typed-errors-");
    try {
      // 1. BlastRadiusBreachError from validateTaskScope
      let blastThrown: unknown;
      try {
        validateTaskScope(`${ws.cwd}/src/core`, ["src/other/file.ts"], false, ws.cwd);
      } catch (err: unknown) {
        blastThrown = err;
      }
      expect(blastThrown).toBeInstanceOf(BlastRadiusBreachError);
      expect((blastThrown as BlastRadiusBreachError).code).toBe(
        DomainErrorCode.BLAST_RADIUS_BREACH,
      );

      // 2. ArtifactNotFoundError and InvalidParameterError from resolveArtifactByTag
      const missingTag = formatArtifactTag("RULE", 9876);
      let notFoundThrown: unknown;
      try {
        await resolveArtifactByTag(missingTag, { cwd: ws.cwd });
      } catch (err: unknown) {
        notFoundThrown = err;
      }
      expect(notFoundThrown).toBeInstanceOf(ArtifactNotFoundError);
      expect((notFoundThrown as ArtifactNotFoundError).identifier).toBe(
        missingTag,
      );

      let emptyIdentThrown: unknown;
      try {
        await resolveArtifactByTag("   ", { cwd: ws.cwd });
      } catch (err: unknown) {
        emptyIdentThrown = err;
      }
      expect(emptyIdentThrown).toBeInstanceOf(InvalidParameterError);

      // 3. AncestryViolationError from validateLinkTarget (sibling ADR link from RULE)
      const siblingAdrTag = formatArtifactTag("ADR", 501);
      await ws.createAdr({
        id: 501,
        slug: "sibling-adr",
        title: "Sibling Decision",
        scopeDir: "src/sibling-b",
      });
      let ancestryThrown: unknown;
      try {
        await validateLinkTarget(
          "RULE",
          `${ws.cwd}/src/sibling-a`,
          "links",
          siblingAdrTag,
          { cwd: ws.cwd, sourceTag: formatArtifactTag("RULE", 502) },
        );
      } catch (err: unknown) {
        ancestryThrown = err;
      }
      expect(ancestryThrown).toBeInstanceOf(AncestryViolationError);
      expect((ancestryThrown as AncestryViolationError).kind).toBe(
        "rule_justification",
      );

      // 4. TaskIncompleteError (with uncheckedItems) and InvalidParameterError from lifecycle services
      const taskId = "503";
      await ws.createTask({
        id: taskId,
        slug: "typed-lifecycle-errors",
        title: "Typed Lifecycle Errors",
        criteria: [
          { text: "Checked step", completed: true },
          { text: "Remaining step", completed: false },
          { text: "User Review", completed: false },
        ],
      });

      let incompleteThrown: unknown;
      try {
        await completeTask(taskId, { cwd: ws.cwd, commit: false });
      } catch (err: unknown) {
        incompleteThrown = err;
      }
      expect(incompleteThrown).toBeInstanceOf(TaskIncompleteError);
      const taskErr = incompleteThrown as TaskIncompleteError;
      expect(taskErr.code).toBe(DomainErrorCode.CRITERIA_INCOMPLETE);
      expect(taskErr.taskId).toBe(taskId);
      expect(taskErr.uncheckedItems).toEqual([
        { item: 2, text: "Remaining step" },
        { item: 3, text: "User Review" },
      ]);

      const mcpCriteriaPayload = toMcpErrorPayload(taskErr, {
        toolName: "complete_task",
      });
      expect(mcpCriteriaPayload.code).toBe(McpErrorCode.CRITERIA_INCOMPLETE);
      expect(mcpCriteriaPayload.recovery.parameters?.items).toEqual([2, 3]);

      let invalidIdxThrown: unknown;
      try {
        await checkTaskItem(taskId, 99, { cwd: ws.cwd });
      } catch (err: unknown) {
        invalidIdxThrown = err;
      }
      expect(invalidIdxThrown).toBeInstanceOf(InvalidParameterError);

      let missingTaskThrown: unknown;
      try {
        await resolveTaskFile(formatArtifactTag("TASK", 9999), { cwd: ws.cwd });
      } catch (err: unknown) {
        missingTaskThrown = err;
      }
      expect(missingTaskThrown).toBeInstanceOf(ArtifactNotFoundError);
    } finally {
      await ws.cleanup();
    }
  });
});
