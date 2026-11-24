/**
 * Unit tests for governance citation linter (`scripts/check-citations.ts`).
 *
 * @verifies RULE-23, RULE-35
 */

import { describe, expect, it } from "bun:test";
import { scanSourceForForbiddenCitations } from "./check-citations.ts";

const tag = (subtype: "TASK" | "ADR" | "RULE" | "task" | "adr", id: string) =>
  `${subtype}-${id}`;

describe("Governance Citation Linter (RULE-23, RULE-35)", () => {
  it("[RULE-23] flags forbidden ephemeral task and decision citations in single-line comments", () => {
    const taskTag = tag("TASK", "42");
    const adrTag = tag("adr", "9-1");
    const src = [
      `// Implements ${taskTag} behavior`,
      `const x = 1; // rationale from ${adrTag}`,
    ].join("\n");

    const violations = scanSourceForForbiddenCitations(src, "src/sample.ts");
    expect(violations).toEqual([
      {
        file: "src/sample.ts",
        line: 1,
        kind: "comment",
        tags: [taskTag],
        snippet: `// Implements ${taskTag} behavior`,
      },
      {
        file: "src/sample.ts",
        line: 2,
        kind: "comment",
        tags: ["ADR-9-1"],
        snippet: `const x = 1; // rationale from ${adrTag}`,
      },
    ]);
  });

  it("[RULE-23] flags block comments and JSDoc docstrings with exact inner line numbers", () => {
    const adrTag = tag("ADR", "6");
    const taskTag = tag("TASK", "12-1");
    const src = [
      "/**",
      ` * Docstring line referencing ${adrTag}.`,
      " */",
      "/* block start",
      ` * inner ${taskTag}`,
      " */",
    ].join("\n");

    const violations = scanSourceForForbiddenCitations(src, "src/doc.ts");
    expect(violations).toEqual([
      {
        file: "src/doc.ts",
        line: 2,
        kind: "docstring",
        tags: [adrTag],
        snippet: `* Docstring line referencing ${adrTag}.`,
      },
      {
        file: "src/doc.ts",
        line: 5,
        kind: "comment",
        tags: [taskTag],
        snippet: `* inner ${taskTag}`,
      },
    ]);
  });

  it("[RULE-23] flags describe, it, and test titles including modifiers and multi-line templates", () => {
    const t50 = tag("TASK", "50");
    const a5 = tag("ADR", "5");
    const t7 = tag("TASK", "7");
    const a8 = tag("ADR", "8");
    const src = [
      `describe("Suite (${t50})", () => {`,
      `  it.skip(\`[${a5}] handles edge case\`, () => {});`,
      `  test.each([1, 2])("verifies ${t7} row", () => {});`,
      `  test.if(true)(`,
      `    "multi-line " +`,
      `      \`title\\n${a8}\`,`,
      `    () => {},`,
      `  );`,
      `  it(\`raw newline`,
      `${t50}\`, () => {});`,
      `});`,
    ].join("\n");

    const violations = scanSourceForForbiddenCitations(
      src,
      "src/sample.test.ts",
    );
    expect(violations).toEqual([
      {
        file: "src/sample.test.ts",
        line: 1,
        kind: "test-title",
        tags: [t50],
        snippet: `describe("Suite (${t50})", () => {`,
      },
      {
        file: "src/sample.test.ts",
        line: 2,
        kind: "test-title",
        tags: [a5],
        snippet: `it.skip(\`[${a5}] handles edge case\`, () => {});`,
      },
      {
        file: "src/sample.test.ts",
        line: 3,
        kind: "test-title",
        tags: [t7],
        snippet: `test.each([1, 2])("verifies ${t7} row", () => {});`,
      },
      {
        file: "src/sample.test.ts",
        line: 6,
        kind: "test-title",
        tags: [a8],
        snippet: `\`title\\n${a8}\`,`,
      },
      {
        file: "src/sample.test.ts",
        line: 10,
        kind: "test-title",
        tags: [t50],
        snippet: `${t50}\`, () => {});`,
      },
    ]);
  });

  it("[RULE-23][RULE-35] ignores RULE tags, Zod .describe(), regexes, strings with comment chars, and runtime calls", () => {
    const t1 = tag("TASK", "1");
    const a5 = tag("ADR", "5");
    const t42 = tag("TASK", "42");
    const r23 = tag("RULE", "23");
    const src = [
      `// @verifies ${r23}`,
      `/** Implements ${r23}. */`,
      `describe("[${r23}] Valid test suite", () => {`,
      `  const schema = z.string().describe("Artifact tag (e.g. ${r23}, ${a5}, ${t1})");`,
      `  const commentLikeString = "// ${t1} /* ${a5} */";`,
      `  const regexWithCommentChars = /\\/\\/${t1}|${a5}/i;`,
      `  const ratio = 10 / 2;`,
      `  const interp = \`prefix \${/* nested */ "${t1}"} suffix\`;`,
      `  it("[${r23}] checks runtime assertions", async () => {`,
      `    expect(normalizeTaskId("${t42}")).toBe("42");`,
      `    await expect(run()).rejects.toThrow(/${a5}/);`,
      `    throw new Error("Violation (${a5}, ${r23})");`,
      `  });`,
      `});`,
    ].join("\n");

    const violations = scanSourceForForbiddenCitations(
      src,
      "src/valid.test.ts",
    );
    expect(violations).toEqual([]);
  });
});
