import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ValidationError } from "@enzi/domain";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/receipts.json";
import { useSession } from "@/src/data/session";
import { ledgerRepo, MOVEMENTS_KEY } from "../../stock/ledger/data";
import { styleRepo } from "../../stock/styles/data";
import { skusOf } from "@enzi/domain/product/style";
import { productionOrderRepo } from "../../making/production-orders/data";
import { inspectionRepo } from "../../making/inspections/data";
import { materialRepo } from "../materials/data";
import { poRepo } from "../purchase-orders/data";
import { incomingRepo } from "../shipments/data";
import { arrivalRepo } from "../../warehouse/arrivals/data";
import { expectedFrom } from "@enzi/domain/warehouse/incoming";
import { nextNumber } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { canReceive, type Actor, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { postReceipt, receiptLinesFromPo, receiptProblems, withStockQty, ReceiptSchema, type Receipt, type SizeQty } from "@enzi/domain/procurement/receipt";
import { receiptGate } from "@enzi/domain/production/gate";
import { receiptMovements } from "@enzi/domain/stock/receipt-stock";

export const receiptRepo = createLocalRepository<Receipt>({
  name: "receipts",
  schema: ReceiptSchema,
  seed: seed as never,
  version: 1,
});
export const receiptHooks = createEntityHooks("receipts", receiptRepo);

const firstProblem = (e: unknown) => {
  if (e instanceof ValidationError) return Object.values(e.fieldErrors).flat()[0] ?? "The stock could not be written.";
  return e instanceof Error ? e.message : "The stock could not be written.";
};

let posting: Promise<unknown> = Promise.resolve(); // one post at a time: a second post of the same draft sees it already posted

/** Reads what the gate needs and throws its refusal; used before any write. */
async function gateOrThrow(po: PurchaseOrder, lines: readonly { poLineId: string; qty: number }[], garmentIds: ReadonlySet<string>) {
  const refusal = receiptGate({
    po,
    lines,
    productionOrders: (await productionOrderRepo.list({ pageSize: 10_000 })).items,
    inspections: (await inspectionRepo.list({ pageSize: 10_000 })).items,
    receipts: (await receiptRepo.list({ pageSize: 10_000 })).items,
    garmentIds,
  });
  if (refusal) throw new Error(refusal);
}

/** The lines with their stock quantities (R2); throws the refusal when a unit cannot be converted (R3). */
function stockedOrThrow(lines: Receipt["lines"], materials: Parameters<typeof withStockQty>[1]): Receipt["lines"] {
  const stocked = withStockQty(lines, materials);
  if (!stocked.ok) throw new Error(stocked.error);
  return stocked.patch;
}

/**
 * Posts a draft receipt: the receipt and its purchase order are updated together, each with a history entry. The garment
 * pieces go into the ledger first, in one batch; when the ledger refuses it nothing else is written and the receipt stays a draft.
 */
async function postNow(receiptId: string, user: Actor): Promise<{ receipt: Receipt; po: PurchaseOrder }> {
  // Read inside the queue, so a post that was waiting sees the receipt the first one just posted.
  const receipt = await receiptRepo.get(receiptId);
  const po = receipt && (await poRepo.get(receipt.poId));
  if (!receipt || !po) throw new Error("That receipt or its purchase order no longer exists.");
  const at = new Date().toISOString();
  const materials = (await materialRepo.list({ pageSize: 10_000 })).items;
  const garmentIds = new Set(materials.filter((m) => m.kind === "garment").map((m) => m.id));
  await gateOrThrow(po, receipt.lines, garmentIds);
  const stocked = { ...receipt, lines: stockedOrThrow(receipt.lines, materials) };
  const out = postReceipt(stocked, po, user, at, garmentIds);
  const catalogue = new Set((await styleRepo.list({ pageSize: 10_000 })).items.flatMap(skusOf).map((s) => s.id));
  const movements = receiptMovements(stocked, po.companyId, materials, user.name, at, (id) => catalogue.has(id));
  if (movements.length > 0) {
    try {
      await ledgerRepo.append(movements);
    } catch (e) {
      throw new Error(firstProblem(e));
    }
  }
  await poRepo.update(po.id, { lines: out.po.lines, status: out.po.status, history: out.po.history });
  await receiptRepo.update(receipt.id, { status: out.receipt.status, lines: out.receipt.lines, history: out.receipt.history });
  return out;
}

const inPostingQueue = <T,>(run: () => Promise<T>): Promise<T> => {
  const result = posting.then(run);
  posting = result.catch(() => undefined);
  return result;
};

export function usePostReceipt() {
  const qc = useQueryClient();
  const { user } = useSession();
  return useMutation({
    mutationFn: (receiptId: string) => inPostingQueue(() => postNow(receiptId, user)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["receipts"] });
      void qc.invalidateQueries({ queryKey: ["purchase-orders"] });
      void qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] });
    },
  });
}

export interface CountedLine {
  poLineId: string;
  good: number;
  damaged: number;
  sizes?: { size: SizeQty["size"]; qty: number }[];
}

/**
 * The handheld "Finish": in one queued step it re-reads the order, its arrival's receipts and the receipt numbers, refuses
 * (writing nothing) if the arrival is already received, the order has nothing left, or a count is over what is left now, then
 * creates the draft and posts it. "Shipped" on each line is what the arrival's shipment still has on the way, or without a
 * shipment what the order still needs at that moment.
 */
export function useReceiveGoods() {
  const qc = useQueryClient();
  const { user } = useSession();
  return useMutation({
    mutationFn: (input: { poId: string; arrivalId?: string; counted: CountedLine[] }) =>
      inPostingQueue(async () => {
        const po = await poRepo.get(input.poId);
        if (!po) throw new Error("That purchase order no longer exists.");
        const receipts = (await receiptRepo.list({ pageSize: 10_000 })).items;
        if (input.arrivalId && receipts.some((r) => r.arrivalId === input.arrivalId && r.status === "posted")) throw new Error("This arrival has already been received.");
        const open = receiptLinesFromPo(po);
        if (!canReceive(po) || open.length === 0) throw new Error("This order has nothing left to receive.");
        const arrival = input.arrivalId ? await arrivalRepo.get(input.arrivalId) : undefined;
        const shipment = arrival?.shipmentId ? await incomingRepo.get(arrival.shipmentId) : undefined;
        const expected = arrival && expectedFrom(arrival, shipment ?? undefined, (await arrivalRepo.list({ pageSize: 10_000 })).items, receipts);
        for (const c of input.counted) {
          // the larger of what the order still owes and what the shipment has on the way (it may use the tolerance)
          const left = Math.max(open.find((l) => l.poLineId === c.poLineId)?.qty ?? 0, expected?.get(c.poLineId) ?? 0);
          if (c.good + c.damaged > left) throw new Error(`Too many — only ${left} expected now`);
        }
        const lines = open.map((l) => {
          const c = input.counted.find((x) => x.poLineId === l.poLineId);
          return { ...l, qty: c?.good ?? 0, shippedQty: expected ? (expected.get(l.poLineId) ?? 0) : l.qty, damagedQty: c?.damaged ?? 0, ...(c?.sizes ? { sizes: c.sizes } : {}) };
        });
        const now = new Date().toISOString();
        const draft = {
          number: nextNumber("GRN", receipts.map((r) => r.number)),
          status: "draft" as const,
          poId: po.id,
          ...(input.arrivalId ? { arrivalId: input.arrivalId } : {}),
          locationId: po.deliverToId,
          receivedOn: localToday(),
          receivedBy: user.name,
          notes: "",
          lines,
          history: [{ at: now, by: user.name, text: `Started against ${po.number}` }],
        };
        const materials = (await materialRepo.list({ pageSize: 10_000 })).items;
        const garmentIds = new Set(materials.filter((m) => m.kind === "garment").map((m) => m.id));
        const problems = receiptProblems(draft, po, user, garmentIds);
        if (problems.length > 0) throw new Error(problems[0]);
        await gateOrThrow(po, lines, garmentIds);
        stockedOrThrow(lines, materials); // before the draft is written
        const created = await receiptRepo.create(draft);
        return postNow(created.id, user);
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["receipts"] });
      void qc.invalidateQueries({ queryKey: ["purchase-orders"] });
      void qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] });
    },
  });
}
