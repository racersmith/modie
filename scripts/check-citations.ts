#!/usr/bin/env bun
/**
 * Governance Citation Linter.
 * Scans TypeScript sources under `src/` for forbidden literal `TASK-<id>` and
 * `ADR-<id>` citations in code comments, docstrings, and unit test titles.
 * Code and tests must cite exclusively falsifiable `RULE-<id>` invariants.
 *
 * @verifies RULE-23, RULE-35
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export type CitationViolationKind = "comment" | "docstring" | "test-title";

export interface CitationViolation {
  file: string;
  line: number;
  kind: CitationViolationKind;
  tags: string[];
  snippet: string;
}

const FORBIDDEN_CITATION_REGEX = /\b(?:TASK|ADR)-\d+(?:-\d+)*\b/gi;

const TEST_BLOCK_NAMES = new Set(["describe", "it", "test"]);
const TEST_SIMPLE_MODIFIERS = new Set([
  "only",
  "skip",
  "todo",
  "concurrent",
  "serial",
  "failing",
]);
const TEST_CALL_MODIFIERS = new Set(["each", "if", "skipIf", "todoIf"]);
const DECLARATION_KEYWORDS = new Set([
  "function",
  "const",
  "let",
  "var",
  "class",
  "type",
  "interface",
]);
const REGEX_PREFIX_KEYWORDS = new Set([
  "return",
  "throw",
  "case",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "new",
  "yield",
  "await",
  "else",
  "do",
  "extends",
  "instanceof",
  "export",
  "default",
]);
const DIVISION_FOLLOW_PUNCT = new Set([")", "]", "++", "--"]);

type Token =
  | { type: "ident"; value: string; line: number }
  | { type: "number"; value: string; line: number }
  | { type: "string"; value: string; line: number }
  | { type: "template"; value: string; line: number; isEnd: boolean }
  | { type: "regex"; value: string; line: number }
  | { type: "punct"; value: string; line: number };

function extractForbiddenTags(text: string): string[] {
  const tags = new Set<string>();
  FORBIDDEN_CITATION_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = FORBIDDEN_CITATION_REGEX.exec(text)) !== null) {
    tags.add(match[0].toUpperCase());
  }
  return [...tags];
}

function countNewlines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") count++;
  }
  return count;
}

function isIdentStart(ch: string): boolean {
  return (
    (ch >= "a" && ch <= "z") ||
    (ch >= "A" && ch <= "Z") ||
    ch === "_" ||
    ch === "$"
  );
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || (ch >= "0" && ch <= "9");
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function canStartRegex(prev: Token | undefined): boolean {
  if (!prev) return true;
  if (prev.type === "number" || prev.type === "string" || prev.type === "regex") {
    return false;
  }
  if (prev.type === "template") {
    return !prev.isEnd;
  }
  if (prev.type === "ident") {
    return REGEX_PREFIX_KEYWORDS.has(prev.value);
  }
  return !DIVISION_FOLLOW_PUNCT.has(prev.value);
}

function decodeEscapeChar(next: string | undefined): string {
  if (next === undefined) return "";
  if (
    next === "n" ||
    next === "r" ||
    next === "t" ||
    next === "b" ||
    next === "f" ||
    next === "v" ||
    next === "0"
  ) {
    return " ";
  }
  return next;
}

function scanStringLiteral(
  source: string,
  startPos: number,
  startLine: number,
  quote: string,
): { value: string; endPos: number; endLine: number } {
  let pos = startPos + 1;
  let line = startLine;
  let value = "";

  while (pos < source.length) {
    const ch = source[pos]!;
    if (ch === "\\") {
      const next = source[pos + 1];
      if (next === "\r" && source[pos + 2] === "\n") {
        line++;
        pos += 3;
      } else if (next === "\n" || next === "\r") {
        line++;
        pos += 2;
      } else {
        value += decodeEscapeChar(next);
        pos += 2;
      }
      continue;
    }
    if (ch === quote) {
      return { value, endPos: pos + 1, endLine: line };
    }
    if (ch === "\n") {
      line++;
    }
    value += ch;
    pos++;
  }

  return { value, endPos: pos, endLine: line };
}

function scanTemplateSegment(
  source: string,
  startPos: number,
  startLine: number,
): {
  value: string;
  endPos: number;
  endLine: number;
  enteredExpr: boolean;
  isEnd: boolean;
} {
  let pos = startPos;
  let line = startLine;
  let value = "";

  while (pos < source.length) {
    const ch = source[pos]!;
    if (ch === "\\") {
      const next = source[pos + 1];
      if (next === "\r" && source[pos + 2] === "\n") {
        line++;
        pos += 3;
      } else if (next === "\n" || next === "\r") {
        line++;
        pos += 2;
      } else {
        value += decodeEscapeChar(next);
        pos += 2;
      }
      continue;
    }
    if (ch === "`") {
      return {
        value,
        endPos: pos + 1,
        endLine: line,
        enteredExpr: false,
        isEnd: true,
      };
    }
    if (ch === "$" && source[pos + 1] === "{") {
      return {
        value,
        endPos: pos + 2,
        endLine: line,
        enteredExpr: true,
        isEnd: false,
      };
    }
    if (ch === "\n") {
      line++;
    }
    value += ch;
    pos++;
  }

  return {
    value,
    endPos: pos,
    endLine: line,
    enteredExpr: false,
    isEnd: true,
  };
}

function scanRegexLiteral(
  source: string,
  startPos: number,
): { value: string; endPos: number } | null {
  let pos = startPos + 1;
  let inClass = false;

  while (pos < source.length) {
    const ch = source[pos]!;
    if (ch === "\n" || ch === "\r") {
      return null;
    }
    if (ch === "\\") {
      const next = source[pos + 1];
      if (next === "\n" || next === "\r" || next === undefined) {
        return null;
      }
      pos += 2;
      continue;
    }
    if (ch === "[") {
      inClass = true;
    } else if (ch === "]" && inClass) {
      inClass = false;
    } else if (ch === "/" && !inClass) {
      pos++;
      while (pos < source.length && isIdentStart(source[pos]!)) {
        pos++;
      }
      return {
        value: source.slice(startPos, pos),
        endPos: pos,
      };
    }
    pos++;
  }

  return null;
}

function lexSource(
  source: string,
  relPath: string,
  sourceLines: string[],
  violations: CitationViolation[],
): Token[] {
  const tokens: Token[] = [];
  const braceStack: ("normal" | "template")[] = [];
  let pos = 0;
  let line = 1;

  const pushViolation = (
    violationLine: number,
    kind: CitationViolationKind,
    tags: string[],
  ) => {
    const rawLine = sourceLines[violationLine - 1] ?? "";
    violations.push({
      file: relPath,
      line: violationLine,
      kind,
      tags,
      snippet: rawLine.trim(),
    });
  };

  while (pos < source.length) {
    const ch = source[pos]!;

    if (ch === " " || ch === "\t" || ch === "\r") {
      pos++;
      continue;
    }
    if (ch === "\n") {
      line++;
      pos++;
      continue;
    }

    // Single-line comment
    if (ch === "/" && source[pos + 1] === "/") {
      const end = source.indexOf("\n", pos + 2);
      const commentEnd = end === -1 ? source.length : end;
      const text = source.slice(pos + 2, commentEnd);
      const tags = extractForbiddenTags(text);
      if (tags.length > 0) {
        pushViolation(line, "comment", tags);
      }
      pos = commentEnd;
      continue;
    }

    // Block comment / JSDoc docstring
    if (ch === "/" && source[pos + 1] === "*") {
      const isDocstring =
        source[pos + 2] === "*" && source[pos + 3] !== "/";
      const kind: CitationViolationKind = isDocstring ? "docstring" : "comment";
      const closeIdx = source.indexOf("*/", pos + 2);
      const end = closeIdx === -1 ? source.length : closeIdx + 2;
      const rawComment = source.slice(pos, end);
      const commentLines = rawComment.split(/\r?\n/);

      for (let idx = 0; idx < commentLines.length; idx++) {
        const tags = extractForbiddenTags(commentLines[idx]!);
        if (tags.length > 0) {
          pushViolation(line + idx, kind, tags);
        }
      }

      line += commentLines.length - 1;
      pos = end;
      continue;
    }

    // String literals
    if (ch === "'" || ch === '"') {
      const startLine = line;
      const str = scanStringLiteral(source, pos, line, ch);
      tokens.push({ type: "string", value: str.value, line: startLine });
      pos = str.endPos;
      line = str.endLine;
      continue;
    }

    // Template literal start
    if (ch === "`") {
      const startLine = line;
      const seg = scanTemplateSegment(source, pos + 1, line);
      tokens.push({
        type: "template",
        value: seg.value,
        line: startLine,
        isEnd: seg.isEnd,
      });
      if (seg.enteredExpr) {
        braceStack.push("template");
      }
      pos = seg.endPos;
      line = seg.endLine;
      continue;
    }

    // Braces (including template interpolation exits)
    if (ch === "{") {
      braceStack.push("normal");
      tokens.push({ type: "punct", value: "{", line });
      pos++;
      continue;
    }

    if (ch === "}") {
      const top = braceStack.pop();
      if (top === "template") {
        const startLine = line;
        const seg = scanTemplateSegment(source, pos + 1, line);
        tokens.push({
          type: "template",
          value: seg.value,
          line: startLine,
          isEnd: seg.isEnd,
        });
        if (seg.enteredExpr) {
          braceStack.push("template");
        }
        pos = seg.endPos;
        line = seg.endLine;
        continue;
      }
      tokens.push({ type: "punct", value: "}", line });
      pos++;
      continue;
    }

    // Regex literal vs division operator
    if (ch === "/") {
      const prev = tokens[tokens.length - 1];
      if (canStartRegex(prev)) {
        const regex = scanRegexLiteral(source, pos);
        if (regex) {
          tokens.push({ type: "regex", value: regex.value, line });
          pos = regex.endPos;
          continue;
        }
      }
      tokens.push({ type: "punct", value: "/", line });
      pos++;
      continue;
    }

    // Multi-character punctuators relevant to call/regex disambiguation
    const two = source.slice(pos, pos + 2);
    if (two === "?." || two === "++" || two === "--" || two === "=>") {
      tokens.push({ type: "punct", value: two, line });
      pos += 2;
      continue;
    }

    // Identifiers / keywords
    if (isIdentStart(ch)) {
      const start = pos;
      pos++;
      while (pos < source.length && isIdentPart(source[pos]!)) {
        pos++;
      }
      tokens.push({
        type: "ident",
        value: source.slice(start, pos),
        line,
      });
      continue;
    }

    // Numbers
    if (isDigit(ch)) {
      const start = pos;
      pos++;
      while (
        pos < source.length &&
        (isIdentPart(source[pos]!) || source[pos] === ".")
      ) {
        pos++;
      }
      tokens.push({
        type: "number",
        value: source.slice(start, pos),
        line,
      });
      continue;
    }

    // Other single-char punctuation
    tokens.push({ type: "punct", value: ch, line });
    pos++;
  }

  return tokens;
}

function skipBalancedParens(tokens: Token[], startIdx: number): number {
  if (tokens[startIdx]?.type !== "punct" || tokens[startIdx]?.value !== "(") {
    return startIdx;
  }
  let depth = 1;
  let idx = startIdx + 1;
  while (idx < tokens.length && depth > 0) {
    const tok = tokens[idx]!;
    if (tok.type === "punct") {
      if (tok.value === "(") depth++;
      else if (tok.value === ")") depth--;
    }
    idx++;
  }
  return idx;
}

function skipTemplateTokens(tokens: Token[], startIdx: number): number {
  let idx = startIdx;
  let braceDepth = 0;
  while (idx < tokens.length) {
    const tok = tokens[idx]!;
    if (tok.type === "punct") {
      if (tok.value === "{") braceDepth++;
      else if (tok.value === "}") braceDepth = Math.max(0, braceDepth - 1);
    }
    if (tok.type === "template" && tok.isEnd && braceDepth === 0) {
      return idx + 1;
    }
    idx++;
  }
  return idx;
}

function advanceTestModifiers(tokens: Token[], startIdx: number): number {
  let idx = startIdx;
  while (
    tokens[idx]?.type === "punct" &&
    tokens[idx]?.value === "." &&
    tokens[idx + 1]?.type === "ident"
  ) {
    const mod = tokens[idx + 1]!.value;
    if (TEST_SIMPLE_MODIFIERS.has(mod)) {
      idx += 2;
      continue;
    }
    if (TEST_CALL_MODIFIERS.has(mod)) {
      idx += 2;
      if (tokens[idx]?.type === "punct" && tokens[idx]?.value === "(") {
        idx = skipBalancedParens(tokens, idx);
      } else if (tokens[idx]?.type === "template") {
        idx = skipTemplateTokens(tokens, idx);
      }
      continue;
    }
    break;
  }
  return idx;
}

function scanTestTitles(
  tokens: Token[],
  relPath: string,
  sourceLines: string[],
  violations: CitationViolation[],
): void {
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.type !== "ident" || !TEST_BLOCK_NAMES.has(tok.value)) {
      continue;
    }

    const prev = tokens[i - 1];
    if (prev?.type === "punct" && (prev.value === "." || prev.value === "?.")) {
      continue;
    }
    if (prev?.type === "ident" && DECLARATION_KEYWORDS.has(prev.value)) {
      continue;
    }
    if (tokens[i + 1]?.type === "punct" && tokens[i + 1]?.value === ":") {
      continue;
    }

    const callIdx = advanceTestModifiers(tokens, i + 1);
    if (
      tokens[callIdx]?.type !== "punct" ||
      tokens[callIdx]?.value !== "("
    ) {
      continue;
    }

    let depth = 1;
    let k = callIdx + 1;
    const tagsByLine = new Map<number, Set<string>>();

    while (k < tokens.length && depth > 0) {
      const cur = tokens[k]!;
      if (cur.type === "punct") {
        if (depth === 1 && cur.value === ",") {
          break;
        }
        if (cur.value === "(" || cur.value === "[" || cur.value === "{") {
          depth++;
        } else if (cur.value === ")" || cur.value === "]" || cur.value === "}") {
          depth--;
        }
      } else if (cur.type === "string" || cur.type === "template") {
        FORBIDDEN_CITATION_REGEX.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = FORBIDDEN_CITATION_REGEX.exec(cur.value)) !== null) {
          const lineOffset = countNewlines(cur.value.slice(0, match.index));
          const hitLine = cur.line + lineOffset;
          if (!tagsByLine.has(hitLine)) {
            tagsByLine.set(hitLine, new Set());
          }
          tagsByLine.get(hitLine)!.add(match[0].toUpperCase());
        }
      }
      k++;
    }

    for (const [hitLine, tagSet] of tagsByLine) {
      violations.push({
        file: relPath,
        line: hitLine,
        kind: "test-title",
        tags: [...tagSet],
        snippet: (sourceLines[hitLine - 1] ?? "").trim(),
      });
    }
  }
}

/**
 * Scans a single TypeScript source string for forbidden literal `TASK-<id>` and
 * `ADR-<id>` citations in comments, docstrings, and `describe`/`it`/`test` titles.
 */
export function scanSourceForForbiddenCitations(
  source: string,
  relPath: string,
): CitationViolation[] {
  const violations: CitationViolation[] = [];
  const sourceLines = source.split(/\r?\n/);
  const tokens = lexSource(source, relPath, sourceLines, violations);
  scanTestTitles(tokens, relPath, sourceLines, violations);

  violations.sort((a, b) => a.line - b.line);
  return violations;
}

if (import.meta.main) {
  const workspaceRoot = resolve(import.meta.dir, "..");
  const files = [...new Bun.Glob("src/**/*.ts").scanSync(workspaceRoot)]
    .map((p) => p.replace(/\\/g, "/"))
    .filter((p) => !p.includes("/.modie/") && !p.startsWith(".modie/"))
    .sort();

  const allViolations: CitationViolation[] = [];
  for (const relPath of files) {
    const content = readFileSync(resolve(workspaceRoot, relPath), "utf8");
    allViolations.push(...scanSourceForForbiddenCitations(content, relPath));
  }

  if (allViolations.length > 0) {
    console.error(
      `❌ Found ${allViolations.length} forbidden governance citation(s) in source comments, docstrings, or test titles:\n`,
    );
    for (const v of allViolations) {
      console.error(
        `  ${v.file}:${v.line} [${v.kind}] (${v.tags.join(", ")})\n    ${v.snippet}`,
      );
    }
    console.error(
      "\nCode comments, docstrings, and test titles must cite only falsifiable RULE-<id> invariants (never ephemeral TASK-<id> or rationale ADR-<id> tags).",
    );
    process.exit(1);
  }

  console.log(
    `✨ Governance citation check passed across ${files.length} source file(s) with 0 violations.`,
  );
  process.exit(0);
}
