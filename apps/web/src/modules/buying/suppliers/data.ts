"use client";

import { SupplierSchema, type Supplier } from "@enzi/domain";
import { logActivity } from "@/src/data/activity";
import { localToday } from "@enzi/domain/dates";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/suppliers.json";

export const supplierRepo = createLocalRepository<Supplier>({
  name: "suppliers",
  schema: SupplierSchema,
  seed: seed as Array<Omit<Supplier, "createdAt" | "updatedAt">>,
  version: 2,
});

export const supplierHooks = createEntityHooks("suppliers", supplierRepo);

export const ALL = { pageSize: 10_000 } as const;

let tail: Promise<unknown> = Promise.resolve();
/** Runs check-then-write work one at a time, so two tabs cannot both pass the same check. */
function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work);
  tail = run.catch(() => undefined);
  return run;
}

/** Re-reads the stored supplier, then stamps the bank as verified once. `nameOf` turns a user id into a name. */
export function verifyBank(
  id: string,
  user: { id: string; name: string },
  nameOf: (userId: string) => string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return serial(async () => {
    const bank = (await supplierRepo.get(id))?.bank;
    if (!bank) return { ok: false as const, error: "This supplier has no bank details to verify." };
    if (bank.verifiedBy) return { ok: false as const, error: `Already verified by ${nameOf(bank.verifiedBy)}.` };
    if (bank.changedBy === user.id) return { ok: false as const, error: "A different person must verify these bank details, because you changed them." };
    await supplierRepo.update(id, { bank: { ...bank, verifiedBy: user.id, verifiedAt: localToday() } });
    await logActivity({ recordType: "supplier", recordId: id, by: user.name, text: "Verified the bank details" });
    return { ok: true as const };
  });
}
