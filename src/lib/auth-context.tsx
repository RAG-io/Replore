"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { AuthUser } from "@/core/auth/types";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  tier: "loggedIn" | "anon";
  isConfigured: boolean;
  signIn: (opts?: { demo?: boolean; returnTo?: string }) => void;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tier, setTier] = useState<"loggedIn" | "anon">("anon");
  const [isConfigured, setIsConfigured] = useState(false);
  const [loading, setLoading] = useState(true);

  const fetchSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/session");
      if (res.ok) {
        const data = await res.json();
        setUser(data.user || null);
        setTier(data.tier || "anon");
        setIsConfigured(Boolean(data.isConfigured));
      } else {
        setUser(null);
        setTier("anon");
      }
    } catch {
      setUser(null);
      setTier("anon");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (ignore) return;
      fetchSession();
    });
    return () => {
      ignore = true;
    };
  }, [fetchSession]);

  const signIn = (opts?: { demo?: boolean; returnTo?: string }) => {
    const params = new URLSearchParams();
    if (opts?.demo) params.set("demo", "true");
    if (opts?.returnTo) params.set("returnTo", opts.returnTo);
    const target = `/api/auth/github?${params.toString()}`;
    router.push(target);
  };

  const signOut = async () => {
    try {
      await fetch("/api/auth/signout", { method: "POST" });
      setUser(null);
      setTier("anon");
      router.push("/");
    } catch {
      router.push("/api/auth/signout");
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        tier,
        isConfigured,
        signIn,
        signOut,
        refreshSession: fetchSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
