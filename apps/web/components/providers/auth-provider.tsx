"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useState } from "react";

import * as authClient from "@/api/auth.client";
import { apiConfig } from "@/api/config";
import type { AuthSession } from "@/types/domain";

type LoginInput = Parameters<typeof authClient.login>[0];
type RegisterInput = Parameters<typeof authClient.register>[0];

type AuthContextValue = {
  session: AuthSession | null;
  isAuthenticated: boolean;
  /** True until the first attempt to restore a session after a page load has finished. */
  isRestoring: boolean;
  signIn: (input: LoginInput) => Promise<AuthSession>;
  signUp: (input: RegisterInput) => Promise<AuthSession>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isRestoring, setIsRestoring] = useState(apiConfig.mode === "live");
  const queryClient = useQueryClient();
  const accessToken = session?.accessToken;

  useEffect(() => {
    if (apiConfig.mode !== "live") return;
    let active = true;
    authClient
      .restoreSession()
      .then((restored) => {
        // A login that finished in the meantime wins over the restored session.
        if (active && restored) setSession((current) => current ?? restored);
      })
      .catch((error) => console.error("Session restore failed.", error))
      .finally(() => {
        if (active) setIsRestoring(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    const timer = window.setTimeout(() => {
      authClient
        .restoreSession()
        .then((renewed) => {
          if (active) setSession(renewed);
        })
        .catch((error) => console.error("Session refresh failed.", error));
    }, authClient.msUntilRefresh(accessToken));
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [accessToken]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isAuthenticated: Boolean(session),
      isRestoring,
      signIn: async (input) => {
        const nextSession = await authClient.login(input);
        setSession(nextSession);
        return nextSession;
      },
      signUp: async (input) => {
        const nextSession = await authClient.register(input);
        setSession(nextSession);
        return nextSession;
      },
      signOut: async () => {
        const current = session;
        setSession(null);
        queryClient.clear();
        try {
          await authClient.logout(current);
        } catch (error) {
          console.error("Remote logout failed after local session teardown.", error);
        }
      }
    }),
    [isRestoring, queryClient, session]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return value;
}
