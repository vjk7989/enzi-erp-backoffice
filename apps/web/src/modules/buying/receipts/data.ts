import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/receipts.json";
import { useSession } from "@/src/data/session";
import { poRepo } from "../purchase-orders/data";
import { postReceipt, ReceiptSchema, type Receipt } from "@enzi/domain/procurement/receipt";

export const receiptRepo = createLocalRepository<Receipt>({
  name: "receipts",
  schema: ReceiptSchema,
  seed: seed as never,
  version: 1,
});
export const receiptHooks = createEntityHooks("receipts", receiptRepo);

/** Posts a draft receipt: the receipt and its purchase order are updated together, each with a history entry. */
export function usePostReceipt() {
  const qc = useQueryClient();
  const { user } = useSession();
  return useMutation({
    mutationFn: async (receiptId: string) => {
      const receipt = await receiptRepo.get(receiptId);
      const po = receipt && (await poRepo.get(receipt.poId));
      if (!receipt || !po) throw new Error("That receipt or its purchase order no longer exists.");
      const out = postReceipt(receipt, po, user, new Date().toISOString());
      await poRepo.update(po.id, { lines: out.po.lines, status: out.po.status, history: out.po.history });
      await receiptRepo.update(receipt.id, { status: out.receipt.status, history: out.receipt.history });
      return out;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["receipts"] });
      void qc.invalidateQueries({ queryKey: ["purchase-orders"] });
    },
  });
}
