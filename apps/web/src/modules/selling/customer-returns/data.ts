"use client";

import { CustomerReturnSchema, type CustomerReturn } from "@enzi/domain/sales/customer-return";
import { z } from "zod";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/selling/customer-returns.json";

/** A till return also names the credit note issued for it. Web and RTO returns are numbered RET-000001; an RTO also names its shipment. */
const ReturnRowSchema = CustomerReturnSchema.extend({
  creditNoteId: z.string().min(1).optional(),
  number: z.string().regex(/^RET-\d{6}$/).optional(),
  shipmentId: z.string().min(1).optional(),
});
export type ReturnRow = CustomerReturn & { creditNoteId?: string; number?: string; shipmentId?: string; createdAt: string; updatedAt: string };

export const customerReturnRepo = createLocalRepository<ReturnRow>({
  name: "customer-returns",
  schema: ReturnRowSchema as never,
  seed: seed as never,
  version: 1,
  idPrefix: "ret",
});
export const customerReturnHooks = createEntityHooks("customer-returns", customerReturnRepo);

/** The next number after the highest one issued. */
export function nextReturnNumber(existing: readonly (string | undefined)[]): string {
  const max = existing.reduce((m, n) => (n && /^RET-\d{6}$/.test(n) ? Math.max(m, Number(n.slice(4))) : m), 0);
  return `RET-${String(max + 1).padStart(6, "0")}`;
}
