"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Star, X } from "lucide-react";
import { GithubIcon } from "@/components/brand/GithubIcon";
import { useRepoSession } from "@/components/repo/RepoSessionProvider";
import {
  dismissStarPrompt,
  isStarPromptSuppressed,
  markStarPromptStarred,
  readStarPromptState,
} from "@/lib/star-prompt";

const REPO_URL = "https://github.com/RAG-io/Replore";
const DELAY_MS = 30_000;

/**
 * Asks engaged visitors to star the project on GitHub.
 *
 * It only appears after a repository has opened successfully and the visitor
 * has stayed for a little while, so it never interrupts someone who could not
 * use the app. Dismissing or starring it is remembered in localStorage.
 */
export function StarPrompt() {
  const session = useRepoSession();
  const [visible, setVisible] = useState(false);
  const suppressed = useRef(false);

  useEffect(() => {
    suppressed.current = isStarPromptSuppressed(readStarPromptState());
  }, []);

  useEffect(() => {
    if (session.status !== "ready" || suppressed.current) return;
    const timer = window.setTimeout(() => setVisible(true), DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [session.status]);

  const dismiss = useCallback(() => {
    dismissStarPrompt();
    suppressed.current = true;
    setVisible(false);
  }, []);

  const handleStar = useCallback(() => {
    markStarPromptStarred();
    suppressed.current = true;
    setVisible(false);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, dismiss]);

  if (!visible) return null;

  return (
    <div className="fixed inset-x-3 bottom-20 z-50 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[340px]">
      <div
        role="dialog"
        aria-labelledby="star-prompt-title"
        aria-describedby="star-prompt-description"
        className="panel animate-rise relative p-4 shadow-2xl"
      >
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss star prompt"
          className="absolute right-2 top-2 rounded-full p-1.5 text-[var(--text-subtle)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>

        <div className="flex items-start gap-3 pr-6">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--primary)]">
            <Star className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2
              id="star-prompt-title"
              className="text-[13px] font-semibold leading-snug text-[var(--text)]"
            >
              Star Replore on GitHub
            </h2>
            <p
              id="star-prompt-description"
              className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]"
            >
              If this repository was useful, a star helps other developers find
              Replore.
            </p>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleStar}
            className="btn-cta h-8 flex-1 px-3 text-[11px]"
          >
            <GithubIcon className="h-3.5 w-3.5" />
            Star on GitHub
          </a>
          <button
            type="button"
            onClick={dismiss}
            className="btn-secondary-pill h-8 px-3 text-[11px]"
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
