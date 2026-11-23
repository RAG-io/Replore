"use client";

import React from "react";
import Link from "next/link";
import type { Block } from "@/core/chat/events";
import { CitationMarkdown } from "./CitationMarkdown";
import { repoPath } from "@/lib/repo-params";
import { CHAT_CHIP_PROVENANCE } from "@/lib/provenance";
import { ProvenanceBadge } from "@/components/ui/ProvenanceBadge";
import { ChevronRight, Compass, ExternalLink, FileCode2, Play } from "lucide-react";

function FileLink({
  owner,
  repo,
  path,
  lines,
  className,
  children,
}: {
  owner: string;
  repo: string;
  path: string;
  lines?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={repoPath(owner, repo, "files", { path, lines })}
      className={className ?? "font-mono text-[11px] text-[var(--primary-hover)] hover:text-white hover:underline"}
    >
      {children}
    </Link>
  );
}

function OverviewBlock({
  block,
  owner,
  repo,
}: {
  block: Extract<Block, { type: "overview" }>;
  owner: string;
  repo: string;
}) {
  const data = block.data;
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
      <h4 className="text-sm font-semibold text-[var(--text)]">Repository Overview</h4>
      <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">{data.summary}</p>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Language", data.language ?? "Unknown"],
          ["Stars", data.stars.toLocaleString()],
          ["Forks", data.forks.toLocaleString()],
          ["Default branch", data.defaultBranch],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-card)] p-2.5"
          >
            <span className="block text-[10px] uppercase tracking-wide text-[var(--text-subtle)]">
              {label}
            </span>
            <span className="mt-0.5 block truncate font-mono text-[11px] font-medium text-[var(--text)]">
              {value}
            </span>
          </div>
        ))}
      </div>

      {data.keyAreas.length > 0 && (
        <div className="mt-4">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-subtle)]">
            Key areas
          </div>
          <ul className="mt-2 space-y-1.5">
            {data.keyAreas.map((area) => (
              <li key={area.path} className="flex items-start gap-2">
                <FileCode2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                <div className="min-w-0">
                  <FileLink owner={owner} repo={repo} path={area.path}>
                    {area.path}
                  </FileLink>
                  <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                    {area.description}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function StartReadingBlock({
  block,
  owner,
  repo,
  sha,
}: {
  block: Extract<Block, { type: "start_reading" }>;
  owner: string;
  repo: string;
  sha?: string;
}) {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
      <div className="flex items-center gap-2">
        <Compass className="h-4 w-4 text-[var(--primary)]" />
        <h4 className="text-sm font-semibold text-[var(--text)]">Where to start reading</h4>
        <ProvenanceBadge kind={CHAT_CHIP_PROVENANCE} compact />
      </div>
      <ol className="mt-3 space-y-2">
        {block.data.items.map((item, index) => (
          <li
            key={`${item.path}-${index}`}
            className="flex gap-3 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-card)] p-3"
          >
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] font-mono text-[10px] text-[var(--primary-hover)]">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <FileLink owner={owner} repo={repo} path={item.path} className="truncate font-mono text-[11px] text-[var(--text)] hover:text-white">
                  {item.path}
                </FileLink>
                <span className="rounded-[var(--radius-pill)] border border-[var(--border)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-subtle)]">
                  {item.kind}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">{item.reason}</p>
            </div>
            {sha && (
              <a
                href={`https://github.com/${owner}/${repo}/blob/${sha}/${item.path}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 shrink-0 text-[var(--text-subtle)] hover:text-[var(--text)]"
                aria-label={`Open ${item.path} on GitHub`}
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </li>
        ))}
      </ol>
      {block.data.items.length === 0 && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          No reading order was found for this repository.
        </p>
      )}
    </div>
  );
}

const KIND_STYLES: Record<string, string> = {
  verbatim: "border-[var(--success)]/40 bg-[var(--success)]/10 text-[var(--success)]",
  derived: "border-[var(--warning)]/40 bg-[var(--warning)]/10 text-[var(--warning)]",
  conventional: "border-[var(--border)] bg-[var(--bg-hover)] text-[var(--text-muted)]",
};

function HowToRunBlock({
  block,
  owner,
  repo,
}: {
  block: Extract<Block, { type: "how_to_run" }>;
  owner: string;
  repo: string;
}) {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
      <div className="flex items-center gap-2">
        <Play className="h-4 w-4 text-[var(--primary)]" />
        <h4 className="text-sm font-semibold text-[var(--text)]">How to run it</h4>
        <ProvenanceBadge kind={CHAT_CHIP_PROVENANCE} compact />
      </div>
      <div className="mt-3 space-y-4">
        {block.data.sections.map((section) => (
          <div key={section.title}>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-subtle)]">
              {section.title}
            </div>
            <ul className="mt-2 space-y-2">
              {section.items.map((item, index) => (
                <li
                  key={`${item.command}-${index}`}
                  className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-card)] p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-[var(--radius-pill)] border px-2 py-0.5 font-mono text-[9px] uppercase tracking-wide ${
                        KIND_STYLES[item.kind] ?? KIND_STYLES.conventional
                      }`}
                    >
                      {item.kind}
                    </span>
                    {item.source && (
                      <FileLink
                        owner={owner}
                        repo={repo}
                        path={item.source.path}
                        className="rounded-[var(--radius-pill)] border border-[var(--border)] px-2 py-0.5 font-mono text-[9px] text-[var(--text-subtle)] hover:text-[var(--text)]"
                      >
                        {item.source.path}
                      </FileLink>
                    )}
                  </div>
                  <code className="mt-2 block overflow-x-auto whitespace-pre-wrap rounded-[6px] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text)]">
                    {item.command}
                  </code>
                  {item.description && (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                      {item.description}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {block.data.sections.length === 0 && (
          <p className="text-xs text-[var(--text-muted)]">
            No run instructions were found in the manifests or README.
          </p>
        )}
      </div>
    </div>
  );
}

export function AnswerBlocks({
  blocks,
  owner,
  repo,
  sha,
}: {
  blocks: Block[];
  owner: string;
  repo: string;
  sha?: string;
}) {
  if (blocks.length === 0) return null;
  return (
    <div className="space-y-3">
      {blocks.map((block, index) => {
        if (block.type === "overview") {
          return <OverviewBlock key={index} block={block} owner={owner} repo={repo} />;
        }
        if (block.type === "start_reading") {
          return <StartReadingBlock key={index} block={block} owner={owner} repo={repo} sha={sha} />;
        }
        if (block.type === "how_to_run") {
          return <HowToRunBlock key={index} block={block} owner={owner} repo={repo} />;
        }
        return (
          <div key={index} className="rounded-[var(--radius-md)] border border-[var(--border)] p-4">
            <CitationMarkdown text={block.data.text} />
          </div>
        );
      })}
    </div>
  );
}

export function FilesUsed({
  files,
  owner,
  repo,
  sha,
}: {
  files: { path: string; lines: number }[];
  owner: string;
  repo: string;
  sha?: string;
}) {
  if (files.length === 0) return null;
  return (
    <details className="group rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-elevated)]">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[11px] text-[var(--text-muted)] hover:text-[var(--text)]">
        <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
        <span>Files used</span>
        <span className="rounded-[var(--radius-pill)] bg-[var(--bg-hover)] px-1.5 py-0.5 font-mono text-[10px]">
          {files.length}
        </span>
      </summary>
      <ul className="border-t border-[var(--border)] px-3 py-2">
        {files.map((file) => (
          <li key={file.path} className="flex items-center justify-between gap-2 py-1">
            <FileLink owner={owner} repo={repo} path={file.path} className="truncate font-mono text-[11px] text-[var(--text-muted)] hover:text-[var(--text)]">
              {file.path}
            </FileLink>
            <span className="shrink-0 font-mono text-[10px] text-[var(--text-subtle)]">
              {file.lines} lines
            </span>
            {sha && (
              <a
                href={`https://github.com/${owner}/${repo}/blob/${sha}/${file.path}`}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 text-[var(--text-subtle)] hover:text-[var(--text)]"
                aria-label={`Open ${file.path} on GitHub`}
              >
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
