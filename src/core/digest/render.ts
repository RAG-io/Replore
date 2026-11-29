import { DIGEST_LIMITS } from "../config/limits";
import { estimateTokens } from "./score";
import { isReadmePath, type DigestOmittedFile, type DigestPlan } from "./select-files";

export interface RenderDigestInput {
  owner: string;
  repo: string;
  commitSha: string;
  defaultBranch?: string;
  plan: DigestPlan;
  contents: Map<string, string>;
  totalFiles: number;
}

export interface RenderedDigestFile {
  path: string;
  tokens: number;
  why: string[];
}

export interface RenderedDigest {
  text: string;
  files: RenderedDigestFile[];
  omitted: DigestOmittedFile[];
  omittedCount: number;
  estimatedTokens: number;
  sizeBytes: number;
  includedCount: number;
  warnings: string[];
}

const RULE = "=".repeat(48);

const LICENSE_MARKERS =
  /copyright|spdx-license-identifier|licensed under|license information|@license|all rights reserved/i;

/**
 * Strips a leading license block so the digest spends tokens on code rather
 * than repeated boilerplate. Only a contiguous comment at the very top of a
 * file is removed; license text elsewhere is preserved.
 */
export function stripLicenseHeader(content: string): string {
  let rest = content.replace(/^\s*\uFEFF/, "");
  let removed = false;

  // Block comments, optionally separated by blank lines, at the top.
  while (true) {
    const leading = rest.match(/^(\s*)\/\*([\s\S]*?)\*\//);
    if (!leading) break;
    if (!LICENSE_MARKERS.test(leading[2] ?? "")) break;
    rest = rest.slice(leading[0].length);
    removed = true;
  }

  // Consecutive single-line comments forming a license preamble.
  if (!removed) {
    const lines = rest.split(/\r?\n/);
    let index = 0;
    while (index < lines.length && /^\s*(\/\/|#|<!--)/.test(lines[index] ?? "")) {
      index++;
    }
    const preamble = lines.slice(0, index).join("\n");
    if (index > 0 && LICENSE_MARKERS.test(preamble)) {
      rest = lines.slice(index).join("\n");
      removed = true;
    }
  }

  return removed ? rest.replace(/^\s*\n/, "") : content;
}

function fileSectionHeader(path: string, tokens: number, why: string[]): string {
  const tags = why.length > 0 ? ` · why: ${why.join(", ")}` : "";
  return `${RULE}\nFILE: ${path}  (≈ ${tokens.toLocaleString()} tokens${tags})\n${RULE}`;
}

/**
 * Builds the plain-text digest. The token budget is a hard cap: when the
 * remaining text does not fit, optional files are omitted and required files
 * are truncated instead of exceeding the requested budget.
 */
function buildSourceOutline(content: string, maxChars: number): string {
  const lines = content.split(/\r?\n/);
  const declarations: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    // Top-level declarations only: column 0, never indented locals or object keys.
    if (!raw || /^\s/.test(raw)) continue;
    if (
      /^(export\s+)?(default\s+)?(async\s+)?(function|class|interface|type|const|let|var|enum|def|struct)\b/.test(raw) ||
      /^#\s*(type|class|interface)\b/.test(raw)
    ) {
      declarations.push(`${raw.slice(0, 100)} // L${i + 1}`);
    }
  }
  if (declarations.length === 0) {
    return content.length <= maxChars
      ? content
      : "// outline (from source)\n// no declarations found";
  }
  const header = "// outline (from source)";
  const chosen: string[] = [header];
  let used = header.length;
  for (const declaration of declarations) {
    if (used + declaration.length + 1 > maxChars) {
      chosen.push(`// … more declarations`);
      break;
    }
    chosen.push(declaration);
    used += declaration.length + 1;
  }
  return chosen.join("\n");
}

function isLeadInParagraph(paragraph: string): boolean {
  const trimmed = paragraph.trim();
  if (!trimmed) return false;
  const firstLine = trimmed.split("\n")[0]!.trim().toLowerCase();
  if (firstLine.startsWith("```")) return true;
  if (!firstLine.endsWith(":")) return false;
  return /^(usage|example|for example|e\.g\.|like this|try it|quick start|install|here'?s how|how to)/.test(
    firstLine
  );
}

/** Cuts README text before a paragraph that leads into a code block. */
function clipReadmeAtBoundary(content: string, cap: number): string {
  if (content.length <= cap) return content;
  const paragraphs = content.split(/\n{2,}/);
  let kept = "";
  for (let index = 0; index < paragraphs.length; index++) {
    const paragraph = paragraphs[index]!;
    const addition = kept ? `\n\n${paragraph}` : paragraph;
    if (kept.length + addition.length > cap) break;
    const next = paragraphs[index + 1] ?? "";
    // Stop before an introducing sentence whose next paragraph is a code block.
    if (isLeadInParagraph(paragraph) && next.trimStart().startsWith("```")) break;
    kept += addition;
  }
  if (!kept) {
    const window = content.slice(0, cap);
    const cut = Math.max(window.lastIndexOf("\n"), 0);
    kept = content.slice(0, cut > 0 ? cut : cap);
  }
  return `${kept.replace(/\s+$/, "")}\n... truncated`;
}

function renderReadme(content: string, cap: number): string {
  return cap >= content.length ? content : clipReadmeAtBoundary(content, cap);
}

export function renderDigest(input: RenderDigestInput): RenderedDigest {
  const { owner, repo, commitSha, plan, contents, totalFiles } = input;
  const budgetChars =
    plan.mode === "budget" && plan.budgetTokens
      ? Math.max(0, plan.budgetTokens * 4 - 64)
      : Infinity;
  const maxDigestBytes = DIGEST_LIMITS.maxDigestBytes;
  const warnings = [...plan.warnings];
  const omitted: DigestOmittedFile[] = [...plan.omitted];
  const files: RenderedDigestFile[] = [];

  const parts: string[] = [];
  const header = [
    `Repository: ${owner}/${repo}`,
    `Commit: ${commitSha}${input.defaultBranch ? ` (${input.defaultBranch})` : ""}`,
    `Files included: ${totalFiles} of ${totalFiles} (${plan.mode === "budget" ? `token-budget mode, ≈ ${(plan.budgetTokens ?? 0).toLocaleString()} tokens` : "full mode"})`,
    "Estimated tokens: ≈ 0 (chars/4)",
  ];
  parts.push(header.join("\n"));

  if (plan.treeText) {
    parts.push(`\nDirectory structure:\n${plan.treeText}`);
  }

  if (plan.barrels && plan.barrels.length > 0) {
    const shown = plan.barrels.slice(0, 60);
    const suffix = plan.barrels.length > shown.length ? `, … ${plan.barrels.length - shown.length} more` : "";
    parts.push(`\nre-export barrels: ${shown.join(", ")}${suffix}`);
  }

  let usedChars = parts.join("\n").length;

  for (const file of plan.files) {
    let content: string;
    if (file.outlineText !== undefined) {
      content = file.outlineText;
    } else {
      const raw = contents.get(file.path);
      if (raw === undefined) {
        omitted.push({ path: file.path, reason: "missing from archive" });
        continue;
      }
      content = raw;
      if (!file.outlineText && !isReadmePath(file.path)) {
        content = stripLicenseHeader(content);
      }
      if (file.outlineFromSource) {
        content = buildSourceOutline(content, file.maxChars ?? 3200);
      } else if (file.maxChars !== undefined && isReadmePath(file.path)) {
        content = renderReadme(content, file.maxChars);
      } else if (file.maxChars !== undefined && content.length > file.maxChars) {
        // A file is included whole or not at all. Substituting a mid-file cut
        // here would spend budget on a fragment that cannot be cited safely.
        omitted.push({ path: file.path, reason: "does not fit in full" });
        continue;
      }
    }

    const sectionHeader = fileSectionHeader(file.path, estimateTokens(content.length), file.why);
    const section = `${sectionHeader}\n${content}`;
    const sectionChars = section.length + 2;

    if (usedChars + sectionChars > budgetChars) {
      if (isReadmePath(file.path)) {
        const remaining = Math.max(0, budgetChars - usedChars - sectionHeader.length - 2);
        if (remaining > 0) {
          const sliced = content.slice(0, remaining);
          const lastNl = sliced.lastIndexOf("\n");
          content = lastNl > 0 ? sliced.slice(0, lastNl) : sliced;
        } else {
          omitted.push({ path: file.path, reason: "token budget" });
          continue;
        }
      } else {
        // In budget mode NEVER truncate a file mid-content: skip it!
        omitted.push({ path: file.path, reason: "token budget" });
        continue;
      }
    }

    const finalHeader = fileSectionHeader(file.path, estimateTokens(content.length), file.why);
    const finalSection = `${finalHeader}\n${content}`;
    if (usedChars + finalSection.length + 2 > maxDigestBytes) {
      omitted.push({ path: file.path, reason: "size limit" });
      continue;
    }

    parts.push(finalSection);
    usedChars += finalSection.length + 2;
    files.push({
      path: file.path,
      tokens: estimateTokens(content.length),
      why: file.why,
    });
  }

  // Keep the omitted list useful without letting it consume the whole budget.
  const omittedLine = buildOmittedLine(omitted, plan.omittedCount + (omitted.length - plan.omitted.length));
  const omittedSection = `\n${omittedLine}`;
  if (usedChars + omittedSection.length <= budgetChars) {
    parts.push(omittedSection);
  } else {
    const compact = `\nOmitted files (${plan.omittedCount + (omitted.length - plan.omitted.length)}): list shortened to stay within the token budget.`;
    if (usedChars + compact.length <= budgetChars) parts.push(compact);
  }

  let text = parts.join("\n");
  if (text.length > maxDigestBytes) {
    text = text.slice(0, Math.max(0, maxDigestBytes - 40)) + "\n… digest truncated at the size limit";
    warnings.push("The digest reached the size limit and was truncated.");
  }

  const includedCount = files.length;
  const estimatedTokens = estimateTokens(text.length);
  const includedHeader = `Files included: ${includedCount} of ${totalFiles} (${plan.mode === "budget" ? `token-budget mode, ≈ ${(plan.budgetTokens ?? 0).toLocaleString()} tokens` : "full mode"})`;
  const tokenHeader = `Estimated tokens: ≈ ${estimatedTokens.toLocaleString()} (chars/4)`;

  const headerLines = text.split("\n");
  if (headerLines.length >= 4) {
    headerLines[2] = includedHeader;
    headerLines[3] = tokenHeader;
    if (plan.mode === "budget" && plan.budgetTokens) {
      const usedPercent = Math.min(
        100,
        Math.round((estimatedTokens / Math.max(1, plan.budgetTokens)) * 100)
      );
      headerLines.splice(
        4,
        0,
        `Budget used: ≈ ${usedPercent}% of ${plan.budgetTokens.toLocaleString()} tokens`
      );
    }
  }
  text = headerLines.join("\n");

  if (plan.mode === "full" && estimatedTokens > 150_000) {
    const warning = `≈${estimatedTokens.toLocaleString()} tokens exceeds most context windows`;
    headerLines.splice(plan.budgetTokens ? 5 : 4, 0, warning);
    warnings.push(warning);
    text = headerLines.join("\n");
  }

  return {
    text,
    files,
    omitted,
    omittedCount: plan.omittedCount + (omitted.length - plan.omitted.length),
    estimatedTokens: estimateTokens(text.length),
    sizeBytes: Buffer.byteLength(text, "utf8"),
    includedCount,
    warnings,
  };
}

function buildOmittedLine(omitted: DigestOmittedFile[], total: number): string {
  if (omitted.length === 0) return "Omitted files (0): none";
  const prefix = `Omitted files (${Math.max(total, omitted.length)}): `;
  const items = omitted.slice(0, 120).map((file) => `${file.path} (${file.reason})`);
  const suffix = omitted.length > 120 ? `, … ${omitted.length - 120} more` : "";
  return `${prefix}${items.join(", ")}${suffix}`;
}
