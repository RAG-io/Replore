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

function fileSectionHeader(path: string, tokens: number, why: string[]): string {
  const tags = why.length > 0 ? ` · why: ${why.join(", ")}` : "";
  return `${RULE}\nFILE: ${path}  (≈ ${tokens.toLocaleString()} tokens${tags})\n${RULE}`;
}

/**
 * Builds the plain-text digest. The token budget is a hard cap: when the
 * remaining text does not fit, optional files are omitted and required files
 * are truncated instead of exceeding the requested budget.
 */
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
      if (file.maxChars !== undefined && (isReadmePath(file.path) || file.previewOnly)) {
        content = content.slice(0, Math.max(0, file.maxChars));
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
  }
  text = headerLines.join("\n");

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
