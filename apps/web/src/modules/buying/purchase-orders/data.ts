import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/purchase-orders.json";
import { ValidationError } from "@enzi/domain";
import { PurchaseOrderSchema, type Actor, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { issueMaterials, issueMovements } from "@enzi/domain/procurement/work-order";
import { rollIssueProblem, rollRows } from "@enzi/domain/stock/roll";
import { ledgerRepo } from "../../stock/ledger/data";
import { receiptRepo } from "../receipts/data";

export const poRepo = createLocalRepository<PurchaseOrder>({
  name: "purchase-orders",
  schema: PurchaseOrderSchema,
  seed: seed as never,
  version: 2,
});
export const poHooks = createEntityHooks("purchase-orders", poRepo);

export const ALL_ROWS = { pageSize: 500 };

/** Numbers run per buying company: India "PO-IN", Singapore "PO-SG". */
export const poPrefix = (companyId: string) => (companyId === "co-sg" ? "PO-SG" : "PO-IN");

let issueQueue: Promise<unknown> = Promise.resolve(); // one issue at a time: the check and the writes of one issue finish before the next starts

/**
 * Hands materials to a job worker: the ledger first (transfer out of `fromLocationId`, in at the factory's place), then the order's issue record.
 * Anything that refuses (no factory place, not enough ready stock, over-issue) throws a plain Error before anything is written.
 */
export function issueToFactory(input: {
  poId: string;
  lines: { materialId: string; qty: number; lotId?: string }[];
  fromLocationId: string;
  factoryLocationId: string | undefined;
  user: Actor;
  at: string;
  note: string;
}): Promise<PurchaseOrder> {
  const run = async (): Promise<PurchaseOrder> => {
    const po = await poRepo.get(input.poId);
    if (!po) throw new Error("That order is no longer there");
    if (input.lines.some((l) => l.lotId)) {
      const ledger = (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
      const receipts = (await receiptRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
      const pos = (await poRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
      const rows = rollRows({ receipts, ledger, pos });
      const asked = new Map<string, number>();
      for (const l of input.lines) if (l.lotId) asked.set(l.lotId, (asked.get(l.lotId) ?? 0) + l.qty);
      for (const [code, qty] of asked) {
        const problem = rollIssueProblem(rows.find((r) => r.code === code), code, qty);
        if (problem) throw new Error(problem);
      }
    }
    const next = issueMaterials(po, input.lines, input.user, input.at, input.note);
    const movements = issueMovements(po, input.lines, input.fromLocationId, input.factoryLocationId, input.user.name, input.at);
    try {
      await ledgerRepo.append(movements);
    } catch (e) {
      if (e instanceof ValidationError) throw new Error(Object.values(e.fieldErrors).flat().join(" "));
      throw e;
    }
    return poRepo.update(po.id, { status: next.status, history: next.history, issues: next.issues });
  };
  const result = issueQueue.then(run);
  issueQueue = result.catch(() => undefined);
  return result;
}
