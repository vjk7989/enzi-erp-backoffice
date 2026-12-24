"use client";

import { RightSchema, setOverrideSource, type Right } from "@enzi/domain/access";
import { useSyncExternalStore } from "react";
import { z } from "zod";
import { createLocalRepository } from "./local-store";
import { notifySessionChange, subscribe } from "./users";

const RowSchema = RightSchema.extend({ id: z.string(), createdAt: z.string(), updatedAt: z.string() });
type Row = z.infer<typeof RowSchema>;

/** The stored differences from the default rights. Written through the repository, so each change is audited. */
const repo = createLocalRepository<Row>({ name: "role-permissions", schema: RowSchema, seed: [], version: 1 });
export const ROLE_PERMISSIONS_KEY = "enzi:v1:role-permissions";

const NONE: readonly Right[] = [];

/** Unreadable stored data means the defaults. */
function parse(raw: string | null): readonly Right[] {
  if (raw === null) return NONE;
  try {
    return z.array(RowSchema).parse(JSON.parse(raw));
  } catch {
    return NONE;
  }
}

let cache: { raw: string | null; rows: readonly Right[] } | undefined;
/** The same array until the stored text changes. `can` calls this on every check, so it is synchronous. */
export function readRights(): readonly Right[] {
  const raw = typeof window === "undefined" ? null : window.localStorage.getItem(ROLE_PERMISSIONS_KEY);
  if (!cache || cache.raw !== raw) cache = { raw, rows: parse(raw) };
  return cache.rows;
}
setOverrideSource(readRights);

const idOf = (r: Right) => `${r.role}:${r.kind}:${r.key}`;

/** Replaces the stored differences with `next` (built with `applyRight`). */
export async function saveRights(next: readonly Right[]): Promise<void> {
  const stored = new Map((await repo.list({ pageSize: 10_000 })).items.map((r) => [r.id, r]));
  for (const right of next) {
    const row = stored.get(idOf(right));
    if (!row) await repo.createWithId(idOf(right), right);
    else if (row.allowed !== right.allowed) await repo.update(row.id, { allowed: right.allowed });
    stored.delete(idOf(right));
  }
  for (const id of stored.keys()) await repo.remove(id);
  notifySessionChange();
}

export const useRolePermissions = (): readonly Right[] => useSyncExternalStore(subscribe, readRights, () => NONE);
