"use client";

// The locations repository is owned by Buying's masters (one store for both modules); Stock re-exports it.
export { locationHooks, locationRepo } from "@/src/modules/buying/masters";
export const ALL = { pageSize: 10_000 } as const;
