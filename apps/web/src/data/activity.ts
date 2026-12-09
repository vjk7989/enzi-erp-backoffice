"use client";

import { ActivitySchema, newestFirst, type Activity } from "@enzi/domain/activity";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createLocalRepository } from "./local-store";

export const activityRepo = createLocalRepository<Activity>({
  name: "activity",
  schema: ActivitySchema,
  seed: [],
  version: 1,
});

export interface ActivityEntry {
  recordType: string;
  recordId: string;
  by: string;
  text: string;
  /** Defaults to now. */
  at?: string;
}

/** Adds an entry to a record's history. Plain async function; use `useLogActivity` in components. */
export function logActivity({ at, ...entry }: ActivityEntry): Promise<Activity> {
  return activityRepo.create({ ...entry, at: at ?? new Date().toISOString() });
}

/** Like `logActivity`, and refreshes any mounted `useActivity` lists. */
export function useLogActivity(): (entry: ActivityEntry) => Promise<Activity> {
  const qc = useQueryClient();
  return async (entry) => {
    const row = await logActivity(entry);
    await qc.invalidateQueries({ queryKey: ["activity"] });
    return row;
  };
}

/** A record's history, newest first. */
export function useActivity(recordType: string, recordId: string | undefined) {
  return useQuery({
    queryKey: ["activity", "list", recordType, recordId],
    queryFn: async () =>
      newestFirst((await activityRepo.list({ filters: { recordType, recordId }, pageSize: 10_000 })).items),
    enabled: !!recordId,
  });
}
