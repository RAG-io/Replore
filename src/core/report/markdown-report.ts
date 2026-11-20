/**
 * Client-side Markdown report. Pure functions only: the visitor copies or
 * downloads what is already on screen, with no server call.
 */

import type { OverviewData } from "../analysis/overview";

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
}

function cell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "—" : String(value);
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function code(value: string | null | undefined): string {
  if (!value) return "—";
  return `\`${value.replace(/`/g, "'")}\``;
}

function indentTree(paths: string[]): string {
  return paths
    .map((path) => {
      const parts = path.replace(/\/$/, "").split("/");
      const depth = Math.max(0, parts.length - 1);
      const label = parts[parts.length - 1] ?? path;
      return `${"  ".repeat(depth)}${label}${path.endsWith("/") ? "/" : ""}`;
    })
    .join("\n");
}

export interface ReportSystemDiagram {
  title: string;
  summary: string;
  mermaid: string;
}

export function buildMarkdownReport(
  overview: OverviewData,
  generatedAt = new Date(),
  systemDiagram?: ReportSystemDiagram | null
): string {
  const lines: string[] = [];

  lines.push(`# ${overview.owner}/${overview.repo}`);
  if (overview.description) lines.push("", overview.description);
  lines.push("");

  lines.push("## Facts");
  lines.push("");
  lines.push("| Fact | Value |");
  lines.push("| --- | --- |");
  lines.push(`| Stars | ${cell(overview.stars?.toLocaleString() ?? "—")} |`);
  lines.push(`| Forks | ${cell(overview.forks?.toLocaleString() ?? "—")} |`);
  lines.push(`| Files | ${cell(overview.stats.fileCount.toLocaleString())} |`);
  lines.push(`| Directories | ${cell(overview.stats.dirCount.toLocaleString())} |`);
  lines.push(`| Lines (approximate) | ${cell(`~${overview.stats.totalLines.toLocaleString()}`)} |`);
  lines.push(`| Source size | ${cell(formatBytes(overview.stats.sourceBytes))} |`);
  lines.push(`| License | ${cell(overview.license || "Not specified")} |`);
  lines.push(`| Default branch | ${cell(overview.defaultBranch)} |`);
  lines.push(`| Created | ${cell(formatDate(overview.createdAt))} |`);
  lines.push(`| Last pushed | ${cell(formatDate(overview.pushedAt))} |`);
  lines.push(`| Commit | ${code(overview.commitSha)} |`);
  lines.push("");

  if (overview.languages.length > 0) {
    lines.push("## Languages");
    lines.push("");
    lines.push("| Language | Bytes | Share | Lines |");
    lines.push("| --- | ---: | ---: | ---: |");
    for (const language of overview.languages) {
      lines.push(
        `| ${cell(language.name)} | ${formatBytes(language.bytes)} | ${language.percentage}% | ${
          language.lines === null ? "—" : language.lines.toLocaleString()
        } |`
      );
    }
    lines.push("");
  }

  if (overview.stack.length > 0) {
    lines.push("## Tech stack");
    lines.push("");
    for (const chip of overview.stack) {
      lines.push(`- **${chip.label}** — detected from ${code(chip.evidence)}`);
    }
    lines.push("");
  }

  if (overview.structure.length > 0) {
    lines.push("## Code structure");
    lines.push("");
    lines.push("| Directory | Files | Modules | Dominant language |");
    lines.push("| --- | ---: | ---: | --- |");
    for (const row of overview.structure) {
      lines.push(
        `| ${code(row.directory)} | ${row.fileCount.toLocaleString()} | ${row.moduleCount.toLocaleString()} | ${cell(
          row.dominantLanguage
        )} |`
      );
    }
    lines.push("");
  }

  const workspacePackages = Object.entries(overview.workspacePackages);
  if (workspacePackages.length > 0) {
    lines.push("## Workspace packages");
    lines.push("");
    for (const [name, path] of workspacePackages) {
      lines.push(`- **${name}** — ${code(path)}`);
    }
    lines.push("");
  }

  if (overview.startReading.length > 0) {
    lines.push("## Where to start reading");
    lines.push("");
    for (const item of overview.startReading) {
      lines.push(`- ${code(item.path)} — ${item.reason} (${item.kind})`);
    }
    lines.push("");
  }

  if (overview.howToRun.sections.length > 0) {
    lines.push("## How to run it");
    lines.push("");
    for (const section of overview.howToRun.sections) {
      lines.push(`### ${section.title}`);
      lines.push("");
      for (const item of section.items) {
        lines.push(`- \`${item.command}\``);
        lines.push(
          `  - Source: ${code(item.source.path)}${item.source.hint ? ` (${item.source.hint})` : ""} — ${item.kind}`
        );
      }
      lines.push("");
    }
    if (overview.howToRun.notes.length > 0) {
      for (const note of overview.howToRun.notes) lines.push(`> ${note}`);
      lines.push("");
    }
  }

  if (systemDiagram && systemDiagram.mermaid.trim()) {
    lines.push("## System design");
    lines.push("");
    lines.push(`**${cell(systemDiagram.title)}**`);
    lines.push("");
    lines.push(systemDiagram.summary.replace(/\n+/g, " ").trim());
    lines.push("");
    lines.push("```mermaid");
    lines.push(systemDiagram.mermaid.trimEnd());
    lines.push("```");
    lines.push("");
  }

  if (overview.largestFiles.length > 0) {
    lines.push("## Largest files");
    lines.push("");
    for (const file of overview.largestFiles) {
      lines.push(`- ${code(file.path)} — ${formatBytes(file.size)}`);
    }
    lines.push("");
  }

  if (overview.mostImported.length > 0) {
    lines.push("## Most imported files");
    lines.push("");
    for (const file of overview.mostImported) {
      lines.push(`- ${code(file.path)} — imported by ${file.inDegree} file${file.inDegree === 1 ? "" : "s"}`);
    }
    lines.push("");
  }

  if (overview.externalTop.length > 0) {
    lines.push("## External modules");
    lines.push("");
    for (const externalModule of overview.externalTop) {
      lines.push(
        `- **${externalModule.name}** — imported by ${externalModule.importingFiles} file${externalModule.importingFiles === 1 ? "" : "s"}`
      );
    }
    lines.push("");
  }

  if (overview.treePreview.length > 0) {
    lines.push("## Repository tree (depth 3)");
    lines.push("");
    lines.push("```text");
    lines.push(indentTree(overview.treePreview));
    lines.push("```");
    lines.push("");
  }

  lines.push("---");
  lines.push(
    `Generated by Replore from commit ${overview.commitSha} on ${formatDate(
      generatedAt.toISOString()
    )}; line counts are approximate.`
  );

  return `${lines.join("\n")}\n`;
}
