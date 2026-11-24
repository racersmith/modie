/**
 * Domain errors for TASK lifecycle and branch management.
 * Complies with RULE-21, RULE-22, RULE-28, and RULE-33.
 */

import {
  DomainErrorCode,
  ModieDomainError,
  type ArtifactCollision,
} from "../../domain/index.ts";

export interface UncheckedCriterionItem {
  item: number;
  text?: string;
}

export interface TaskIncompleteErrorDetails {
  taskId: string;
  reason?:
    | "incomplete_criteria"
    | "no_criteria"
    | "artifact_not_completed"
    | "no_completion_record";
  incompleteCriteriaCount?: number;
  uncheckedItems?: UncheckedCriterionItem[];
}

/**
 * Thrown when attempting to complete or merge a task whose artifact has not
 * satisfied acceptance criteria or completed the lifecycle deletion ceremony per RULE-21 & RULE-22.
 */
export class TaskIncompleteError extends ModieDomainError {
  readonly taskId: string;
  readonly reason?:
    | "incomplete_criteria"
    | "no_criteria"
    | "artifact_not_completed"
    | "no_completion_record";
  readonly incompleteCriteriaCount?: number;
  readonly uncheckedItems?: UncheckedCriterionItem[];

  constructor(message: string, details?: TaskIncompleteErrorDetails) {
    super(DomainErrorCode.CRITERIA_INCOMPLETE, message);
    this.name = "TaskIncompleteError";
    this.taskId = details?.taskId ?? "";
    this.reason = details?.reason;
    this.incompleteCriteriaCount = details?.incompleteCriteriaCount;
    this.uncheckedItems = details?.uncheckedItems;
  }
}

export interface ActiveSubtaskPendingErrorDetails {
  parentTaskId: string;
  activeSubtaskBranches: string[];
}

/**
 * Thrown when attempting to merge a parent task branch into trunk while child subtasks
 * remain unmerged per RULE-28.
 */
export class ActiveSubtaskPendingError extends ModieDomainError {
  readonly parentTaskId: string;
  readonly activeSubtaskBranches: string[];

  constructor(message: string, details?: ActiveSubtaskPendingErrorDetails) {
    super(DomainErrorCode.ACTIVE_SUBTASK_PENDING, message);
    this.name = "ActiveSubtaskPendingError";
    this.parentTaskId = details?.parentTaskId ?? "";
    this.activeSubtaskBranches = details?.activeSubtaskBranches ?? [];
  }
}

export interface ArtifactCollisionErrorDetails {
  sourceBranch: string;
  targetBranch: string;
  collisions: ArtifactCollision[];
}

/**
 * Thrown when pre-merge artifact collision analysis discovers conflicting tags or filepaths
 * between the source task branch and the target merge branch per RULE-33.
 */
export class ArtifactCollisionError extends ModieDomainError {
  readonly sourceBranch: string;
  readonly targetBranch: string;
  readonly collisions: ArtifactCollision[];

  constructor(message: string, details?: ArtifactCollisionErrorDetails) {
    super(DomainErrorCode.ARTIFACT_COLLISION, message);
    this.name = "ArtifactCollisionError";
    this.sourceBranch = details?.sourceBranch ?? "";
    this.targetBranch = details?.targetBranch ?? "";
    this.collisions = details?.collisions ?? [];
  }
}

export interface ForeignBranchAncestryErrorDetails {
  sourceBranch: string;
  targetBranch: string;
  foreignTaskBranch: string;
  sharedCommit?: string;
}

/**
 * Thrown when a branch targeting trunk contains unmerged commits inherited from
 * another active task branch per RULE-28.
 */
export class ForeignBranchAncestryError extends ModieDomainError {
  readonly sourceBranch: string;
  readonly targetBranch: string;
  readonly foreignTaskBranch: string;
  readonly sharedCommit?: string;

  constructor(message: string, details?: ForeignBranchAncestryErrorDetails) {
    super(DomainErrorCode.FOREIGN_BRANCH_ANCESTRY, message);
    this.name = "ForeignBranchAncestryError";
    this.sourceBranch = details?.sourceBranch ?? "";
    this.targetBranch = details?.targetBranch ?? "";
    this.foreignTaskBranch = details?.foreignTaskBranch ?? "";
    this.sharedCommit = details?.sharedCommit;
  }
}
