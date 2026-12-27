"use client";

import { can } from "@enzi/domain/access";
import type { Actor } from "@enzi/domain/procurement/requisition";
import { StaffSchema, inMyTeam, nextStaffNumber, staffHistory, staffProblem, type Staff, type StaffInput, type StaffType } from "@enzi/domain/staff/staff";
import { useQueryClient } from "@tanstack/react-query";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/staff.json";
import { companyRepo, locationRepo } from "@/src/modules/buying/masters";

export const staffRepo = createLocalRepository<Staff>({
  name: "staff",
  schema: StaffSchema,
  seed: seed as Array<Omit<Staff, "createdAt" | "updatedAt">>,
  version: 1,
});

export const staffHooks = createEntityHooks("staff", staffRepo);

export const ALL = { pageSize: 10_000 } as const;

export const TYPE_LABEL: Record<StaffType, string> = { "full-time": "Full-time", contract: "Contract", "per-visit": "Per visit" };

export type SaveResult = { ok: true; row: Staff } | { ok: false; error: string };

let tail: Promise<unknown> = Promise.resolve();
/** Runs check-then-write work one at a time, so two new people cannot get the same number. */
function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work);
  tail = run.catch(() => undefined);
  return run;
}

/** Checks against fresh reads, then adds (no `id`) or saves the person with their history. */
export function useSaveStaff() {
  const qc = useQueryClient();
  return async (id: string | undefined, next: StaffInput, user: Actor & { locationId?: string }): Promise<SaveResult> => {
    const result = await serial(async (): Promise<SaveResult> => {
      if (!can(user, "staff.manage")) return { ok: false, error: "Only the founder and HR can change the staff list." };
      const before = id ? await staffRepo.get(id) : undefined;
      if (id && !before) return { ok: false, error: "This person is no longer on the list." };
      if ((before && !inMyTeam(user, before)) || !inMyTeam(user, next)) return { ok: false, error: "You can only change people in your own store." };
      const error = staffProblem(next, (await locationRepo.list(ALL)).items, (await companyRepo.list(ALL)).items);
      if (error) return { ok: false, error };
      const history = staffHistory(next, before ?? undefined, { user, at: new Date().toISOString() });
      if (before) return { ok: true, row: await staffRepo.update(before.id, { ...next, history }) };
      const number = nextStaffNumber((await staffRepo.list(ALL)).items.map((s) => s.number));
      return { ok: true, row: await staffRepo.create({ ...next, number, history }) };
    });
    await qc.invalidateQueries({ queryKey: ["staff"] });
    return result;
  };
}
