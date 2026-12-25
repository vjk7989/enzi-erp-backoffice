"use client";

import { can } from "@enzi/domain/access";
import { POLICIES, policyProblem, setPolicySource, type PolicyKey } from "@enzi/domain/policy";
import { useSyncExternalStore } from "react";
import { z } from "zod";
import { createLocalRepository } from "./local-store";
import { notifySessionChange, subscribe } from "./users";

const RowSchema = z.object({ id: z.string(), value: z.number(), createdAt: z.string(), updatedAt: z.string() });
type Row = z.infer<typeof RowSchema>;
type Values = Readonly<Partial<Record<PolicyKey, number>>>;

/** Only the values that differ from the defaults. Written through the repository, so each change is audited. */
const repo = createLocalRepository<Row>({ name: "policies", schema: RowSchema, seed: [], version: 1 });
export const POLICIES_KEY = "enzi:v1:policies";

const NONE: Values = {};

/** Unreadable stored data means the defaults. */
function parse(raw: string | null): Values {
  if (raw === null) return NONE;
  try {
    return Object.fromEntries(z.array(RowSchema).parse(JSON.parse(raw)).map((r) => [r.id, r.value]));
  } catch {
    return NONE;
  }
}

let cache: { raw: string | null; values: Values } | undefined;
/** The same object until the stored text changes. `policy` reads this on every call, so it is synchronous. */
function readPolicies(): Values {
  const raw = typeof window === "undefined" ? null : window.localStorage.getItem(POLICIES_KEY);
  if (!cache || cache.raw !== raw) cache = { raw, values: parse(raw) };
  return cache.values;
}
setPolicySource(readPolicies);

let queue: Promise<unknown> = Promise.resolve(); // one save at a time, so two cannot both create the row

/** Stores a limit; the default itself is not stored. Returns a sentence when refused. */
export async function savePolicy(key: PolicyKey, value: number, user: Parameters<typeof can>[0]): Promise<string | undefined> {
  if (!can(user, "policy.manage")) return "Only the founder can change policies.";
  const problem = policyProblem(key, value);
  if (problem) return problem;
  const result = queue.then(async () => {
    if (value === POLICIES[key].default) await repo.remove(key);
    else if (await repo.get(key)) await repo.update(key, { value });
    else await repo.createWithId(key, { value });
    notifySessionChange();
  });
  queue = result.catch(() => undefined);
  await result;
}

export const usePolicies = (): Values => useSyncExternalStore(subscribe, readPolicies, () => NONE);
