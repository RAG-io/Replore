"use client";

import React, { useEffect, useMemo, useRef } from "react";
import type { LineRange } from "@/lib/file-links";

export function CodeViewer({
  content,
  highlightedLines,
  range,
  idPrefix = "code",
  className = "",
}: {
  content: string;
  highlightedLines?: string[] | null;
  range?: LineRange | null;
  idPrefix?: string;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => content.split("\n"), [content]);

  useEffect(() => {
    if (!range) return;
    const target = containerRef.current?.querySelector<HTMLElement>(
      `[data-line="${range.start}"]`
    );
    target?.scrollIntoView({ block: "center" });
  }, [range, content]);

  return (
    <div
      ref={containerRef}
      className={`overflow-auto font-mono text-[12px] leading-[1.65] ${className}`}
    >
      <table className="w-full border-collapse">
        <tbody>
          {lines.map((line, index) => {
            const lineNumber = index + 1;
            const isHighlighted =
              range !== null && range !== undefined && lineNumber >= range.start && lineNumber <= range.end;
            const html = highlightedLines?.[index];
            return (
              <tr
                key={lineNumber}
                id={`${idPrefix}-${lineNumber}`}
                data-line={lineNumber}
                className={isHighlighted ? "bg-[var(--primary-soft)]" : "hover:bg-[var(--bg-hover)]"}
              >
                <td className="w-12 select-none border-r border-[var(--border)] py-0.5 pr-3 text-right align-top text-[11px] text-[var(--text-subtle)] opacity-60">
                  {lineNumber}
                </td>
                <td className="whitespace-pre py-0.5 pl-4 pr-3 align-top text-[var(--text)]">
                  {html ? (
                    <span dangerouslySetInnerHTML={{ __html: html }} />
                  ) : (
                    <span>{line || " "}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
