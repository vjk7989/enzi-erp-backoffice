"use client";

import { can as canDo, type Account } from "@enzi/domain/access";
import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import type { Action } from "./permissions";
import { usePolicies } from "./policies";
import { useRolePermissions } from "./role-permissions";
import { checkCredentials, notifySessionChange, subscribe, useUsers } from "./users";

export { notifySessionChange };

/** An account as the console sees it: the demo credentials are part of it, because this is a public demo. */
export type SessionUser = Account;

export const SESSION_KEY = "enzi:v1:session";

interface Session {
  /**
   * Who is signed in. The console renders only behind the sign-in guard, so inside it this is always a person.
   * In a strict session (the real console) it is undefined while nobody is signed in; outside one (tests, small
   * previews) it falls back to the first active account so a screen can render on its own.
   */
  user: SessionUser;
  users: SessionUser[];
  signedIn: boolean;
  signIn(email: string, password: string): { ok: true } | { ok: false; error: string };
  signOut(): void;
  /** Signs in as an existing active account without a password; the sign-in page and tests use `signIn`/this to act as someone. */
  setUser(id: string): void;
  can(action: Action | (string & {})): boolean;
}

const SessionContext = createContext<Session | null>(null);

const readId = () => window.localStorage.getItem(SESSION_KEY);
const serverId = () => null;

export function SessionProvider({ children, strict = false }: { children: ReactNode; strict?: boolean }) {
  // The server snapshot is "nobody", so hydration agrees; the saved sign-in applies after.
  const savedId = useSyncExternalStore(subscribe, readId, serverId);
  const users = useUsers();
  useRolePermissions(); // re-render when a right changes, so every `can` is asked again
  usePolicies(); // loads the stored limits, and re-renders when one changes
  const saved = users.find((u) => u.id === savedId && u.status === "active");
  // A saved sign-in that points at a missing or switched-off account is dropped, so switching the account back on
  // later does not sign that person in again without a password.
  useEffect(() => {
    if (savedId && !saved) {
      window.localStorage.removeItem(SESSION_KEY);
      notifySessionChange();
    }
  }, [savedId, saved]);
  const user = (saved ?? (strict ? undefined : (users.find((u) => u.status === "active") ?? users[0]))) as SessionUser;

  const signIn: Session["signIn"] = (email, password) => {
    const r = checkCredentials(email, password);
    if (!r.ok) return r;
    window.localStorage.setItem(SESSION_KEY, r.user.id);
    notifySessionChange();
    return { ok: true };
  };
  const signOut = () => {
    window.localStorage.removeItem(SESSION_KEY);
    notifySessionChange();
  };

  const setUser = (id: string) => {
    if (!users.some((u) => u.id === id && u.status === "active")) return;
    window.localStorage.setItem(SESSION_KEY, id);
    notifySessionChange();
  };

  return (
    <SessionContext.Provider value={{ user, users, signedIn: !!saved, signIn, signOut, setUser, can: (a) => canDo(user, a) }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): Session {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <AppProviders>");
  return ctx;
}
