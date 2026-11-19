import type { Block } from "@/core/chat/events";
import type { ChatMessage } from "./chat-store";
import { answerToMarkdown, githubPermalink } from "./citation-tokens";

function blockToMarkdown(block: Block): string {
  if (block.type === "overview") {
    const data = block.data;
    const areas = data.keyAreas
      .map((area) => `- \`${area.path}\` — ${area.description}`)
      .join("\n");
    return [
      "## Repository Overview",
      "",
      data.summary,
      "",
      "| Fact | Value |",
      "| --- | --- |",
      `| Language | ${data.language ?? "Unknown"} |`,
      `| Stars | ${data.stars.toLocaleString()} |`,
      `| Forks | ${data.forks.toLocaleString()} |`,
      `| Default branch | ${data.defaultBranch} |`,
      "",
      ...(areas ? ["### Key areas", "", areas] : []),
    ].join("\n");
  }

  if (block.type === "start_reading") {
    const items = block.data.items
      .map(
        (item, index) =>
          `${index + 1}. \`${item.path}\` — ${item.reason} (${item.kind})`
      )
      .join("\n");
    return ["## Where to start reading", "", items].join("\n");
  }

  if (block.type === "how_to_run") {
    const sections = block.data.sections
      .map((section) => {
        const items = section.items
          .map((item) => {
            const source = item.source
              ? ` — from \`${item.source.path}\``
              : "";
            return `- \`${item.command}\` (${item.kind})${source}`;
          })
          .join("\n");
        return `### ${section.title}\n\n${items}`;
      })
      .join("\n\n");
    return ["## How to run it", "", sections].join("\n");
  }

  return block.data.text;
}

/** Markdown export for one assistant answer, with commit permalinks. */
export function messageToMarkdown(
  message: ChatMessage,
  owner: string,
  repo: string
): string {
  const sha = message.meta?.commitSha;
  const parts: string[] = [];

  for (const block of message.blocks ?? []) {
    parts.push(blockToMarkdown(block));
  }

  if (message.text) {
    parts.push(answerToMarkdown(message.text, message.citations));
  }

  if (message.filesUsed && message.filesUsed.length > 0) {
    const files = message.filesUsed
      .map((file) => {
        const link = githubPermalink(owner, repo, sha, file.path);
        return `- ${link ? `[${file.path}](${link})` : `\`${file.path}\``} (${file.lines} lines)`;
      })
      .join("\n");
    parts.push(`## Files used\n\n${files}`);
  }

  return parts.filter(Boolean).join("\n\n").trim();
}
