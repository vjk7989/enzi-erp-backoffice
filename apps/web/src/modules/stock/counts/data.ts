"use client";

import { ValidationError } from "@enzi/domain";
import {
  CountSchema,
  approvalMovements,
  canMoveCount,
  isComplete,
  countLineKey,
  nextCountNumber,
  recountDraft,
  snapshot,
  type Count,
  type CountLine,
} from "@enzi/domain/stock/count";
import { localToday } from "@enzi/domain/dates";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/stock/counts.json";
import { MOVEMENTS_KEY, ledgerRepo } from "../ledger/data";

export const ALL = { pageSize: 10_000 } as const;

export const countRepo = createLocalRepository<Count>({
  name: "stock-counts",
  schema: CountSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "cnt",
});
export const countHooks = createEntityHooks("stock-counts", countRepo);

export type NewCount = Pick<Count, "type" | "locationId" | "zones" | "bins" | "dueDate" | "counterId" | "createdBy">;

let queue: Promise<unknown> = Promise.resolve(); // decisions run one at a time, each re-reading the count, so nothing posts twice
const serial = <R>(fn: () => Promise<R>): Promise<R> => {
  const result = queue.then(fn);
  queue = result.catch(() => undefined);
  return result;
};

const load = async (id: string): Promise<Count> => {
  const c = await countRepo.get(id);
  if (!c) throw new ValidationError({ _: ["We could not find this count."] });
  return c;
};

const move = (c: Count, to: Count["status"]) => {
  if (c.status === to) throw new ValidationError({ _: [`This count was already ${to}.`] });
  if (!canMoveCount(c.status, to)) throw new ValidationError({ _: [`A count that is ${c.status} cannot become ${to}.`] });
};

export async function planCount(input: NewCount): Promise<Count> {
  const existing = (await countRepo.list(ALL)).items;
  return countRepo.create({ ...input, status: "planned", lines: [], number: nextCountNumber(existing.map((c) => c.number)) });
}

/** Freezes the expected quantities from the ledger at this moment. */
export async function startCount(id: string, placeBins: { code: string; zone: string }[]): Promise<Count> {
  const c = await load(id);
  move(c, "counting");
  const snap = snapshot(c, (await ledgerRepo.list(ALL)).items, new Date().toISOString(), placeBins);
  return countRepo.update(id, { status: "counting", ...snap });
}

export async function saveCounted(id: string, lines: CountLine[]): Promise<Count> {
  const c = await load(id);
  if (c.status !== "counting") throw new ValidationError({ _: ["Only a count in progress can be filled in."] });
  return countRepo.update(id, { lines });
}

/**
 * Writes what a handheld session counted. The count is re-read first, and only the lines of the bins visited in the session change;
 * a line in a visited bin that was never scanned is counted as 0. Lines in other bins are left as they are.
 */
export const saveVisited = (id: string, session: CountLine[], visited: string[]): Promise<Count> => serial(() => saveVisitedNow(id, session, visited));

async function saveVisitedNow(id: string, session: CountLine[], visited: string[]): Promise<Count> {
  const c = await load(id);
  if (c.status !== "counting") throw new ValidationError({ _: ["Only a count in progress can be filled in."] });
  const mine = (l: CountLine) => visited.includes(l.binId ?? "");
  const mineNow = session.filter(mine);
  const merged = c.lines.map((l) => (mine(l) ? { ...l, counted: mineNow.find((s) => countLineKey(s) === countLineKey(l))?.counted ?? 0 } : l));
  const added = mineNow.filter((s) => !c.lines.some((l) => countLineKey(l) === countLineKey(s))).map((s) => ({ ...s, counted: s.counted ?? 0 }));
  return countRepo.update(id, { lines: [...merged, ...added] });
}

export async function submitCount(id: string, lines: CountLine[]): Promise<Count> {
  const c = await load(id);
  move(c, "submitted");
  if (!isComplete({ lines })) throw new ValidationError({ _: ["Enter a counted quantity on every line before submitting."] });
  return countRepo.update(id, { lines, status: "submitted", submittedAt: new Date().toISOString() });
}

export async function startReview(id: string): Promise<Count> {
  const c = await load(id);
  move(c, "review");
  return countRepo.update(id, { status: "review" });
}

/** One count-correction per differing line, then the count is approved. */
export const approveCount = (id: string, by: { id: string; name: string }): Promise<Count> => serial(() => approve(id, by));

async function approve(id: string, by: { id: string; name: string }): Promise<Count> {
  const c = await load(id);
  move(c, "approved");
  const at = new Date().toISOString();
  const batch = approvalMovements(c, by.name, at);
  if (batch.length > 0) await ledgerRepo.append(batch);
  return countRepo.update(id, { status: "approved", decidedAt: at, decidedBy: by.id });
}

/** Sends the chosen lines back as a new count; nothing is posted. */
export const requestRecount = (id: string, keys: string[], by: { id: string }): Promise<Count> => serial(() => recount(id, keys, by));

async function recount(id: string, keys: string[], by: { id: string }): Promise<Count> {
  const c = await load(id);
  move(c, "recount-requested");
  if (!c.lines.some((l) => keys.includes(countLineKey(l)))) throw new ValidationError({ _: ["Choose at least one line to count again."] });
  const existing = (await countRepo.list(ALL)).items;
  const child = await countRepo.create(
    recountDraft(c, keys, { dueDate: localToday(), number: nextCountNumber(existing.map((x) => x.number)), createdBy: by.id }),
  );
  await countRepo.update(id, { status: "recount-requested", decidedAt: new Date().toISOString(), decidedBy: by.id, recountId: child.id });
  return child;
}

/** Cancelling writes nothing to the ledger. */
export const cancelCount = (id: string): Promise<Count> => serial(() => cancel(id));

async function cancel(id: string): Promise<Count> {
  const c = await load(id);
  move(c, "cancelled");
  return countRepo.update(id, { status: "cancelled" });
}

/** One mutation hook for the count actions; every one refreshes counts and, for approvals, balances. */
export function useCountAction<A, R>(fn: (arg: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["stock-counts"] });
      qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] });
    },
  });
}

export const countHref = (id: string) => `/stock/counts/view?id=${encodeURIComponent(id)}`;
