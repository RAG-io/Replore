"use client";

import React, { createContext, useContext, useState } from "react";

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

function getInitialRepo() {
  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem("replore_active_repo");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.owner && parsed.repo) {
          return {
            owner: parsed.owner,
            repo: parsed.repo,
            defaultBranch: parsed.defaultBranch || "main",
          };
        }
      }
    } catch {
      // ignore
    }
  }
  return { owner: "facebook", repo: "react", defaultBranch: "main" };
}

export function ActiveRepoProvider({ children }: { children: React.ReactNode }) {
  const [repoState, setRepoState] = useState(getInitialRepo);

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
