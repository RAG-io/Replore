"use client";

import React, { useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import type { CitationItem } from "@/core/chat/events";
import { segmentAnswer, type ResolvedCitation } from "@/lib/citation-tokens";

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function transformCitations(node: HastNode, items: CitationItem[] | undefined): void {
  if (node.type === "element" && (node.tagName === "code" || node.tagName === "pre" || node.tagName === "a")) {
    return;
  }
  if (!node.children) return;

  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i]!;
    if (child.type === "text" && child.value) {
      const segments = segmentAnswer(child.value, items);
      if (segments.length === 1 && segments[0]?.kind === "text") continue;
      const replacements: HastNode[] = [];
      for (const segment of segments) {
        if (segment.kind === "text") {
          if (segment.text) replacements.push({ type: "text", value: segment.text });
          continue;
        }
        const citation = segment.citation;
        replacements.push({
          type: "element",
          tagName: "cite-pill",
          properties: {
            path: citation.path,
            start: citation.start,
            end: citation.end,
            valid: citation.valid,
            permalink: citation.permalink ?? "",
          },
          children: [{ type: "text", value: citation.label }],
        });
      }
      node.children.splice(i, 1, ...replacements);
      i += replacements.length - 1;
      continue;
    }
    if (child.type === "element") transformCitations(child, items);
  }
}

function citationPlugin(items: CitationItem[] | undefined) {
  return () => (tree: unknown) => {
    transformCitations(tree as HastNode, items);
  };
}

interface CitePillProps {
  path?: string;
  start?: number | string;
  end?: number | string;
  valid?: boolean | string;
  permalink?: string;
  children?: React.ReactNode;
}

function CitePill({ path, start, end, valid, permalink, children }: CitePillProps) {
  const isValid = valid === true || valid === "true";
  const label = String(children ?? "");

  if (!isValid) {
    return (
      <span className="inline-flex flex-wrap items-baseline gap-1 font-mono text-[0.78em] text-[var(--text-muted)]">
        <span>{label}</span>
        <span className="font-sans text-[10px] text-[var(--text-subtle)]">couldn&apos;t verify</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        const citation: ResolvedCitation = {
          raw: label,
          path: path ?? label,
          start: Number(start ?? 1),
          end: Number(end ?? start ?? 1),
          index: 0,
          label,
          valid: true,
          permalink: permalink || null,
        };
        window.dispatchEvent(new CustomEvent("replore:open-citation", { detail: citation }));
      }}
      className="mx-0.5 inline-flex items-center rounded-[6px] border border-[var(--primary)]/35 bg-[var(--primary-soft)] px-1.5 py-0.5 font-mono text-[0.78em] text-[var(--primary-hover)] transition-colors hover:border-[var(--primary)] hover:text-white"
      title="Open the cited source"
    >
      {label}
    </button>
  );
}

type MarkdownChildProps = {
  children?: React.ReactNode;
  href?: string;
  className?: string;
};

const components = {
  "cite-pill": CitePill,
  a: ({ href, children }: MarkdownChildProps) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-[var(--primary-hover)] underline decoration-[var(--primary)]/40 underline-offset-2 hover:text-white"
    >
      {children}
    </a>
  ),
  p: ({ children }: MarkdownChildProps) => (
    <p className="mb-3 last:mb-0 leading-relaxed">{children}</p>
  ),
  ul: ({ children }: MarkdownChildProps) => (
    <ul className="mb-3 list-disc space-y-1 pl-5 last:mb-0">{children}</ul>
  ),
  ol: ({ children }: MarkdownChildProps) => (
    <ol className="mb-3 list-decimal space-y-1 pl-5 last:mb-0">{children}</ol>
  ),
  li: ({ children }: MarkdownChildProps) => <li className="leading-relaxed">{children}</li>,
  h1: ({ children }: MarkdownChildProps) => (
    <h3 className="mb-2 mt-4 text-base font-semibold text-[var(--text)]">{children}</h3>
  ),
  h2: ({ children }: MarkdownChildProps) => (
    <h3 className="mb-2 mt-4 text-sm font-semibold text-[var(--text)]">{children}</h3>
  ),
  h3: ({ children }: MarkdownChildProps) => (
    <h3 className="mb-2 mt-3 text-sm font-semibold text-[var(--text)]">{children}</h3>
  ),
  blockquote: ({ children }: MarkdownChildProps) => (
    <blockquote className="my-3 border-l-2 border-[var(--border-strong)] pl-3 text-[var(--text-muted)]">
      {children}
    </blockquote>
  ),
  pre: ({ children }: MarkdownChildProps) => (
    <pre className="my-3 overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg)] p-3 font-mono text-[12px] leading-relaxed">
      {children}
    </pre>
  ),
  code: ({ className, children }: MarkdownChildProps) => {
    const isBlock = typeof className === "string" && className.includes("language-");
    if (isBlock) return <code className="font-mono">{children}</code>;
    return (
      <code className="rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-1 py-0.5 font-mono text-[0.85em] text-[var(--text)]">
        {children}
      </code>
    );
  },
  table: ({ children }: MarkdownChildProps) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  th: ({ children }: MarkdownChildProps) => (
    <th className="border-b border-[var(--border)] px-2 py-1.5 text-left font-semibold">{children}</th>
  ),
  td: ({ children }: MarkdownChildProps) => (
    <td className="border-b border-[var(--border)] px-2 py-1.5 align-top">{children}</td>
  ),
} as unknown as Components;

export function CitationMarkdown({
  text,
  citations,
}: {
  text: string;
  citations?: CitationItem[];
}) {
  const rehypePlugins = useMemo(
    () => [rehypeSanitize, citationPlugin(citations)],
    [citations]
  );

  return (
    <div className="text-xs sm:text-sm text-[var(--text)]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={rehypePlugins}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
