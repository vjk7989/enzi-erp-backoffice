import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/purchase-orders.json";
import { PurchaseOrderSchema, type PurchaseOrder } from "./domain";

export const poRepo = createLocalRepository<PurchaseOrder>({
  name: "purchase-orders",
  schema: PurchaseOrderSchema,
  seed: seed as never,
  version: 1,
});
export const poHooks = createEntityHooks("purchase-orders", poRepo);

export const ALL_ROWS = { pageSize: 500 };

/** Numbers run per buying company: India "PO-IN", Singapore "PO-SG". */
export const poPrefix = (companyId: string) => (companyId === "co-sg" ? "PO-SG" : "PO-IN");

export const todayIso = () => new Date().toISOString().slice(0, 10);
