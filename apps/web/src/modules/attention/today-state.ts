"use client";

import { localToday } from "@enzi/domain/dates";
import { useMemo, useSyncExternalStore } from "react";
import { write as writeStorage } from "@/src/data/local-store";

export interface DoneEntry {
  id: string;
  text: string;
  /** ISO timestamp. */
  at: string;
}
export interface DayState {
  done: DoneEntry[];
  /** Item ids the person moved to later today. */
  later: string[];
}

const EMPTY: DayState = { done: [], later: [] };
const keyFor = (userId: string, date: string) => `enzi:v1:today:${userId}:${date}`;

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const notify = () => listeners.forEach((fn) => fn());
const serverSnapshot = () => null;

function save(userId: string, change: (s: DayState) => DayState) {
  const key = keyFor(userId, localToday());
  const raw = window.localStorage.getItem(key);
  const current: DayState = raw ? (JSON.parse(raw) as DayState) : EMPTY;
  writeStorage(window.localStorage, key, JSON.stringify(change(current)));
  notify();
}

/** What this person has finished or put off today, kept in local storage per person and day. */
export function useTodayState(userId: string) {
  const key = keyFor(userId, localToday());
  const raw = useSyncExternalStore(subscribe, () => window.localStorage.getItem(key), serverSnapshot);
  const state = useMemo<DayState>(() => (raw ? (JSON.parse(raw) as DayState) : EMPTY), [raw]);
  return {
    ...state,
    markDone: (id: string, text: string) =>
      save(userId, (s) => ({
        done: s.done.some((d) => d.id === id) ? s.done : [{ id, text, at: new Date().toISOString() }, ...s.done],
        later: s.later.filter((x) => x !== id),
      })),
    markLater: (id: string) => save(userId, (s) => (s.later.includes(id) ? s : { ...s, later: [...s.later, id] })),
  };
}
