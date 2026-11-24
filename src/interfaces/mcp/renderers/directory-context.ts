/**
 * Architectural Directory Context Markdown Renderer.
 * Implements RULE-25 and RULE-26.
 */

import type { CompiledContextResult } from "../../../core/index.ts";

function appendMarkdownListSection<T>(
  lines: string[],
  heading: string,
  emptyNotice: string,
  items: readonly T[],
  formatItem: (item: T) => string,
): void {
  lines.push("", `## ${heading} (${items.length})`);
  if (items.length === 0) {
    lines.push("", emptyNotice);
    return;
  }
  lines.push("");
  for (const item of items) {
    lines.push(formatItem(item));
  }
}

function appendChildMotivesSection(
  lines: string[],
  childMotives: CompiledContextResult["childMotives"],
): void {
  appendMarkdownListSection(
    lines,
    "Child Directory Motives",
    "_No child directory motives._",
    childMotives,
    (cm) => `- **\`${cm.name}/\`** (\`${cm.scope}\`): ${cm.content}`,
  );
}

/**
 * Renders on-demand architectural directory context in either 'summary' or 'detailed' mode.
 * Enforces token economy per RULE-26.
 */
export function renderDirectoryContext(
  result: CompiledContextResult,
  mode: "summary" | "detailed" = "summary",
): string {
  const lines: string[] = [
    `# Directory Context: ${result.scope}`,
    "",
    `- **Scope**: \`${result.scope}\``,
    `- **Ancestral Chain**: ${result.ancestralScopes.map((s) => `\`${s}\``).join(" -> ")}`,
  ];

  if (mode === "summary") {
    if (result.motives.length > 0 && result.motives[0]) {
      const nearest = result.motives[0];
      lines.push(
        "",
        `## Motive (\`${nearest.scope}\`)`,
        "",
        nearest.content,
      );
    }

    appendMarkdownListSection(
      lines,
      "Governing Rules",
      "_No governing rules in scope._",
      result.rules,
      (r) => `- **${r.tag}** (\`${r.scope}\`): ${r.title}`,
    );

    appendChildMotivesSection(lines, result.childMotives);
  } else {
    lines.push("", `## Upward Motives (${result.motives.length})`);
    if (result.motives.length === 0) {
      lines.push("", "_No motives defined in ancestral chain._");
    } else {
      for (const m of result.motives) {
        lines.push(
          "",
          `### Scope \`${m.scope}\` (\`${m.relativePath}\`)`,
          "",
          m.content,
        );
      }
    }

    appendMarkdownListSection(
      lines,
      "Governing Rules",
      "_No governing rules in scope._",
      result.rules,
      (r) => `- **${r.tag}** (\`${r.scope}\` — ${r.title}): ${r.body}`,
    );

    appendMarkdownListSection(
      lines,
      "Architectural Decisions",
      "_No active ADRs in ancestral chain._",
      result.adrs,
      (a) => `- **${a.tag}** (\`${a.scope}\` — ${a.title}): ${a.summary}`,
    );

    appendChildMotivesSection(lines, result.childMotives);
  }

  return lines.join("\n") + "\n";
}
