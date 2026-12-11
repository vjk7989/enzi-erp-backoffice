"use client";

import { CustomerReturnSchema, type CustomerReturn } from "@enzi/domain/sales/customer-return";
import { z } from "zod";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

/** A till return also names the credit note issued for it. */
const ReturnRowSchema = CustomerReturnSchema.extend({ creditNoteId: z.string().min(1).optional() });
export type ReturnRow = CustomerReturn & { creditNoteId?: string; createdAt: string; updatedAt: string };

export const customerReturnRepo = createLocalRepository<ReturnRow>({
  name: "customer-returns",
  schema: ReturnRowSchema as never,
  seed: [],
  version: 1,
  idPrefix: "ret",
});
export const customerReturnHooks = createEntityHooks("customer-returns", customerReturnRepo);
