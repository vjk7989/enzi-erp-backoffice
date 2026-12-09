"use client";

import type { UserRole } from "@enzi/domain";
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { can as canDo, type Action } from "./permissions";
import seedUsers from "./seed/users.json";

export type SessionUser = { id: string; name: string; role: UserRole };

export const SESSION_KEY = "enzi:v1:session";
const users = seedUsers as SessionUser[];

interface Session {
  user: SessionUser;
  users: SessionUser[];
  setUser(id: string): void;
  can(action: Action): boolean;
}

const SessionContext = createContext<Session | null>(null);

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
/** Tell mounted sessions to re-read storage (used after a demo reset). */
export const notifySessionChange = () => listeners.forEach((fn) => fn());
const readId = () => window.localStorage.getItem(SESSION_KEY);
const serverId = () => null;

export function SessionProvider({ children }: { children: ReactNode }) {
  // The server snapshot is the default user, so hydration agrees; the saved user applies after.
  const savedId = useSyncExternalStore(subscribe, readId, serverId);
  const user = users.find((u) => u.id === savedId) ?? users[0];

  const setUser = (id: string) => {
    if (!users.some((u) => u.id === id)) return;
    window.localStorage.setItem(SESSION_KEY, id);
    notifySessionChange();
  };

  return (
    <SessionContext.Provider value={{ user, users, setUser, can: (a) => canDo(user, a) }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): Session {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <AppProviders>");
  return ctx;
}
