"use client";

import React, { createContext, useContext, useState, useEffect } from "react";

interface ActiveRepoContextType {
  owner: string;
  repo: string;
  defaultBranch: string;
  setActiveRepo: (owner: string, repo: string, defaultBranch?: string) => void;
}

const ActiveRepoContext = createContext<ActiveRepoContextType>({
  owner: "facebook",
  repo: "react",
  defaultBranch: "main",
  setActiveRepo: () => {},
});

const DEFAULT_REPO = {
  owner: "facebook",
  repo: "react",
  defaultBranch: "main",
};

export function ActiveRepoProvider({ children }: { children: React.ReactNode }) {
  const [repoState, setRepoState] = useState(DEFAULT_REPO);

  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (ignore) return;
      try {
        const saved = localStorage.getItem("replore_active_repo");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed?.owner && parsed?.repo) {
            setRepoState({
              owner: parsed.owner,
              repo: parsed.repo,
              defaultBranch: parsed.defaultBranch || "main",
            });
          }
        }
      } catch {
        // ignore
      }
    });
    return () => {
      ignore = true;
    };
  }, []);

  const setActiveRepo = (newOwner: string, newRepo: string, newBranch = "main") => {
    setRepoState({ owner: newOwner, repo: newRepo, defaultBranch: newBranch });
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(
          "replore_active_repo",
          JSON.stringify({ owner: newOwner, repo: newRepo, defaultBranch: newBranch })
        );
      } catch {
        // ignore
      }
    }
  };

  return (
    <ActiveRepoContext.Provider
      value={{
        owner: repoState.owner,
        repo: repoState.repo,
        defaultBranch: repoState.defaultBranch,
        setActiveRepo,
      }}
    >
      {children}
    </ActiveRepoContext.Provider>
  );
}

export function useActiveRepo() {
  return useContext(ActiveRepoContext);
}
