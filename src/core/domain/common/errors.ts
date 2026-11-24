/**
 * Canonical Core Domain Error Classes and Error Codes.
 * Pure domain primitives with zero external/platform/engine dependencies (RULE-38).
 * Enables structural error classification across CLI and MCP interfaces without
 * fragile message-regex coupling (RULE-25).
 */

export const DomainErrorCode = {
  CRITERIA_INCOMPLETE: "CRITERIA_INCOMPLETE",
  ANCESTRY_VIOLATION: "ANCESTRY_VIOLATION",
  BLAST_RADIUS_BREACH: "BLAST_RADIUS_BREACH",
  ARTIFACT_NOT_FOUND: "ARTIFACT_NOT_FOUND",
  INVALID_PARAMETER: "INVALID_PARAMETER",
  ACTIVE_SUBTASK_PENDING: "ACTIVE_SUBTASK_PENDING",
  ARTIFACT_COLLISION: "ARTIFACT_COLLISION",
  FOREIGN_BRANCH_ANCESTRY: "FOREIGN_BRANCH_ANCESTRY",
} as const;

export type DomainErrorCodeType =
  (typeof DomainErrorCode)[keyof typeof DomainErrorCode];

const DOMAIN_ERROR_CODE_SET = new Set<string>(Object.values(DomainErrorCode));

/**
 * Base class for all typed Modie core domain and engine validation errors.
 */
export class ModieDomainError extends Error {
  readonly code: DomainErrorCodeType;

  constructor(code: DomainErrorCodeType, message: string) {
    super(message);
    this.name = "ModieDomainError";
    this.code = code;
  }
}

/**
 * Type guard verifying whether an unknown value exposes a canonical Modie domain error code.
 */
export function isModieDomainError(error: unknown): error is ModieDomainError {
  if (error instanceof ModieDomainError) {
    return true;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code: unknown }).code === "string" &&
    DOMAIN_ERROR_CODE_SET.has((error as { code: string }).code)
  ) {
    return true;
  }
  return false;
}

export type AncestryViolationKind =
  | "rule_justification"
  | "adr_scope"
  | "adr_rule_scope"
  | "task_governance_scope"
  | "relocation_rule_ancestry"
  | "relocation_adr_scope";

export interface AncestryViolationErrorDetails {
  kind?: AncestryViolationKind;
  sourceTag?: string;
  targetTag?: string;
  sourceScope?: string;
  targetScope?: string;
}

/**
 * Thrown when a governance link or artifact relocation violates Modie's spatial
 * ancestry or descendant subtree invariants (RULE-7, RULE-16, RULE-17, RULE-19).
 */
export class AncestryViolationError extends ModieDomainError {
  readonly kind?: AncestryViolationKind;
  readonly sourceTag?: string;
  readonly targetTag?: string;
  readonly sourceScope?: string;
  readonly targetScope?: string;

  constructor(message: string, details?: AncestryViolationErrorDetails) {
    super(DomainErrorCode.ANCESTRY_VIOLATION, message);
    this.name = "AncestryViolationError";
    this.kind = details?.kind;
    this.sourceTag = details?.sourceTag;
    this.targetTag = details?.targetTag;
    this.sourceScope = details?.sourceScope;
    this.targetScope = details?.targetScope;
  }
}

export interface BlastRadiusBreachErrorDetails {
  targetPath?: string;
  scopeDir?: string;
  reason?: "downward_blast_radius" | "least_scope_placement";
}

/**
 * Thrown when a task mutation path escapes its declared downward blast radius
 * or violates least-scope placement constraints (RULE-6, RULE-12).
 */
export class BlastRadiusBreachError extends ModieDomainError {
  readonly targetPath?: string;
  readonly scopeDir?: string;
  readonly reason?: "downward_blast_radius" | "least_scope_placement";

  constructor(message: string, details?: BlastRadiusBreachErrorDetails) {
    super(DomainErrorCode.BLAST_RADIUS_BREACH, message);
    this.name = "BlastRadiusBreachError";
    this.targetPath = details?.targetPath;
    this.scopeDir = details?.scopeDir;
    this.reason = details?.reason;
  }
}

export interface ArtifactNotFoundErrorDetails {
  identifier?: string;
  subtype?: string;
}

/**
 * Thrown when a requested artifact tag, task ID, slug, or path cannot be resolved
 * across active, archived, or historical records.
 */
export class ArtifactNotFoundError extends ModieDomainError {
  readonly identifier?: string;
  readonly subtype?: string;

  constructor(message: string, details?: ArtifactNotFoundErrorDetails) {
    super(DomainErrorCode.ARTIFACT_NOT_FOUND, message);
    this.name = "ArtifactNotFoundError";
    this.identifier = details?.identifier;
    this.subtype = details?.subtype;
  }
}

export interface InvalidParameterErrorDetails {
  parameter?: string;
  validAlternatives?: string[];
}

/**
 * Thrown when caller-supplied arguments fail domain parameter or logical consistency checks.
 */
export class InvalidParameterError extends ModieDomainError {
  readonly parameter?: string;
  readonly validAlternatives?: string[];

  constructor(message: string, details?: InvalidParameterErrorDetails) {
    super(DomainErrorCode.INVALID_PARAMETER, message);
    this.name = "InvalidParameterError";
    this.parameter = details?.parameter;
    this.validAlternatives = details?.validAlternatives;
  }
}
