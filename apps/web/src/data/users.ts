"use client";

import { AccountSchema, type Account } from "@enzi/domain/access";
import { useSyncExternalStore } from "react";
import { write } from "./local-store";
import seed from "./seed/users.json";

export const USERS_KEY = "enzi:v1:users";
const stamp = "2026-01-01T00:00:00.000Z";
const seeded: Account[] = (seed as Array<Omit<Account, "createdAt" | "updatedAt">>).map((u) => ({ ...u, createdAt: stamp, updatedAt: stamp }));

const listeners = new Set<() => void>();
/** Tell mounted sessions and user lists to re-read storage (after a sign-in, a settings change or a demo reset). */
export const notifySessionChange = () => listeners.forEach((fn) => fn());
export const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

const storage = () => (typeof window === "undefined" ? undefined : window.localStorage);

/** Every account: the saved list when there is a valid one, otherwise the seed. */
function parse(raw: string | null): Account[] {
  if (raw === null) return seeded;
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows)) return seeded;
    return rows.map((r) => AccountSchema.parse(r));
  } catch {
    return seeded;
  }
}

let cache: { raw: string | null; rows: Account[] } | undefined;
/** The same array until the stored text changes, so React can compare snapshots. */
export function readUsers(): Account[] {
  const raw = storage()?.getItem(USERS_KEY) ?? null;
  if (!cache || cache.raw !== raw) cache = { raw, rows: parse(raw) };
  return cache.rows;
}

export function saveUsers(rows: Account[]): void {
  const s = storage();
  if (s) write(s, USERS_KEY, JSON.stringify(rows));
  notifySessionChange();
}

export const useUsers = (): Account[] => useSyncExternalStore(subscribe, readUsers, () => seeded);

/** The account behind an email and password, or why not. A wrong email and a wrong password read the same. */
export function checkCredentials(email: string, password: string): { ok: true; user: Account } | { ok: false; error: string } {
  const user = readUsers().find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
  if (!user || user.password !== password) return { ok: false, error: "That email and password do not match." };
  if (user.status === "inactive") return { ok: false, error: "This account is switched off. Ask the founder to turn it back on." };
  return { ok: true, user };
}
