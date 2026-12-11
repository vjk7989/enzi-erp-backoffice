import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ValidationError } from "@enzi/domain";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/receipts.json";
import { useSession } from "@/src/data/session";
import { ledgerRepo, MOVEMENTS_KEY } from "../../stock/ledger/data";
import { styleRepo } from "../../stock/styles/data";
import { skusOf } from "@enzi/domain/product/style";
import { materialRepo } from "../materials/data";
import { poRepo } from "../purchase-orders/data";
import { postReceipt, setClaim, ReceiptSchema, type ClaimStatus, type Receipt } from "@enzi/domain/procurement/receipt";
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

/**
 * Posts a draft receipt: the receipt and its purchase order are updated together, each with a history entry. The garment
 * pieces go into the ledger first, in one batch; when the ledger refuses it nothing else is written and the receipt stays a draft.
 */
export function usePostReceipt() {
  const qc = useQueryClient();
  const { user } = useSession();
  return useMutation({
    mutationFn: (receiptId: string) => {
      const run = async () => {
      // Read inside the queue, so a post that was waiting sees the receipt the first one just posted.
      const receipt = await receiptRepo.get(receiptId);
      const po = receipt && (await poRepo.get(receipt.poId));
      if (!receipt || !po) throw new Error("That receipt or its purchase order no longer exists.");
      const at = new Date().toISOString();
      const materials = (await materialRepo.list({ pageSize: 10_000 })).items;
      const out = postReceipt(receipt, po, user, at, new Set(materials.filter((m) => m.kind === "garment").map((m) => m.id)));
      const catalogue = new Set((await styleRepo.list({ pageSize: 10_000 })).items.flatMap(skusOf).map((s) => s.id));
      const movements = receiptMovements(receipt, po.companyId, materials, user.name, at, (id) => catalogue.has(id));
      if (movements.length > 0) {
        try {
          await ledgerRepo.append(movements);
        } catch (e) {
          throw new Error(firstProblem(e));
        }
      }
      await poRepo.update(po.id, { lines: out.po.lines, status: out.po.status, history: out.po.history });
      await receiptRepo.update(receipt.id, { status: out.receipt.status, history: out.receipt.history });
      return out;
      };
      const result = posting.then(run);
      posting = result.catch(() => undefined);
      return result;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["receipts"] });
      void qc.invalidateQueries({ queryKey: ["purchase-orders"] });
      void qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] });
    },
  });
}

/** Finance sets where the carrier claim stands. */
export function useSetClaim() {
  const qc = useQueryClient();
  const { user } = useSession();
  return useMutation({
    mutationFn: async ({ id, claim }: { id: string; claim: ClaimStatus }) => {
      const receipt = await receiptRepo.get(id);
      if (!receipt) throw new Error("That receipt no longer exists.");
      const next = setClaim(receipt, claim, user, new Date().toISOString());
      await receiptRepo.update(id, { claim: next.claim, history: next.history });
      return next;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["receipts"] }),
  });
}
