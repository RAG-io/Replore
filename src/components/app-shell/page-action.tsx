"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

export type PageActionIcon = "ask" | "new" | "generate" | "refresh" | "file";

export interface PageAction {
  label: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  busy?: boolean;
  title?: string;
  icon?: PageActionIcon;
}

interface PageActionContextValue {
  action: PageAction | null;
  setAction: (action: PageAction | null) => void;
}

const PageActionContext = createContext<PageActionContextValue | null>(null);

export function ShellPageActionProvider({ children }: { children: React.ReactNode }) {
  const [action, setAction] = useState<PageAction | null>(null);
  const value = React.useMemo(() => ({ action, setAction }), [action]);

  return (
    <PageActionContext.Provider value={value}>{children}</PageActionContext.Provider>
  );
}

/**
 * Registers the current page's primary action in the slim top bar. The page
 * can pass a fresh callback every render; the latest one is always invoked,
 * while the bar only re-renders when the button itself changes.
 */
export function useShellPageAction(action: PageAction | null) {
  const context = useContext(PageActionContext);
  const setAction = context?.setAction;
  const latest = useRef(action);

  useEffect(() => {
    latest.current = action;
  });

  const label = action?.label;
  const href = action?.href;
  const disabled = action?.disabled;
  const busy = action?.busy;
  const title = action?.title;
  const icon = action?.icon;
  const hasAction = action !== null;

  useEffect(() => {
    if (!setAction) return;
    if (!hasAction) {
      setAction(null);
      return;
    }
    setAction({
      label: label ?? "",
      href,
      disabled,
      busy,
      title,
      icon,
      onClick: () => latest.current?.onClick?.(),
    });
  }, [busy, disabled, hasAction, href, icon, label, setAction, title]);

  useEffect(() => {
    if (!setAction) return;
    return () => setAction(null);
  }, [setAction]);
}

export function useCurrentPageAction(): PageAction | null {
  return useContext(PageActionContext)?.action ?? null;
}
