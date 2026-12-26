import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

const fields = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  supplierId: z.string().min(1),
  materialId: z.string().min(1),
  rate: z.number().positive(),
  currency: z.string().min(1),
  validFrom: date,
  validTo: date.optional(),
  /** The smallest quantity this rate applies to; none means every quantity. */
  minQty: z.number().positive().optional(),
  /** The smallest quantity the supplier sells of this material, in the material's unit. Not the same as `minQty`. */
  moq: z.number().positive("Enter a quantity above zero.").optional(),
  /** Days from order to delivery; suggested buys use it for the due date. */
  leadDays: z.number().int("Enter lead time as whole days from 1 to 365.").min(1, "Enter lead time as whole days from 1 to 365.").max(365, "Enter lead time as whole days from 1 to 365.").optional(),
});
const endsAfterStart = (p: { validFrom: string; validTo?: string }) => !p.validTo || p.validTo >= p.validFrom;
const endMessage = { path: ["validTo"], message: "The end date cannot be before the start date" };

export const PriceListSchema = fields.refine(endsAfterStart, endMessage);
export const PriceListInputSchema = fields.omit({ id: true, createdAt: true, updatedAt: true }).refine(endsAfterStart, endMessage);
export type PriceListEntry = z.infer<typeof PriceListSchema>;
type Key = Pick<PriceListEntry, "supplierId" | "materialId" | "validFrom" | "validTo" | "minQty">;

/** The entry in force on `date` for this quantity: the latest `validFrom` wins, then the higher minimum. None when nothing applies. */
export function agreedRate(lists: readonly PriceListEntry[], supplierId: string, materialId: string, date: string, qty?: number): PriceListEntry | null {
  const live = lists.filter(
    (p) =>
      p.supplierId === supplierId &&
      p.materialId === materialId &&
      p.validFrom <= date &&
      (!p.validTo || date <= p.validTo) &&
      (p.minQty ?? 0) <= (qty ?? 0),
  );
  live.sort((a, b) => (a.validFrom === b.validFrom ? (b.minQty ?? 0) - (a.minQty ?? 0) : a.validFrom < b.validFrom ? 1 : -1));
  return live[0] ?? null;
}

/** The smallest quantity this supplier sells of this material on `date`: the largest among the rows in force; undefined when none has one (R1). */
export function supplierMoq(lists: readonly PriceListEntry[], supplierId: string, materialId: string, date: string): number | undefined {
  const all = lists
    .filter((p) => p.supplierId === supplierId && p.materialId === materialId && p.validFrom <= date && (!p.validTo || date <= p.validTo))
    .flatMap((p) => p.moq ?? []);
  return all.length ? Math.max(...all) : undefined;
}

/** `supplierMoq` as it is bought: pieces are counted whole. */
export function buyingMoq(lists: readonly PriceListEntry[], supplierId: string, materialId: string, uom: string, date: string): number | undefined {
  const moq = supplierMoq(lists, supplierId, materialId, date);
  return moq !== undefined && uom === "pcs" ? Math.ceil(moq) : moq;
}

/** The warning for a quantity below the smallest order; undefined when it is not below (R3: a warning, never a block). */
export function belowMoqText(qty: number, moq: number | undefined, uom: string): string | undefined {
  return moq !== undefined && qty > 0 && qty < moq ? `Below the supplier's smallest order of ${moq.toLocaleString("en-IN")} ${uom}` : undefined;
}

/** An existing entry for the same supplier, material and minimum quantity whose dates overlap the candidate's; none when it is clear. */
export function findOverlap(lists: readonly PriceListEntry[], candidate: Key & { id?: string }): PriceListEntry | undefined {
  return lists.find(
    (p) =>
      p.id !== candidate.id &&
      p.supplierId === candidate.supplierId &&
      p.materialId === candidate.materialId &&
      (p.minQty ?? 0) === (candidate.minQty ?? 0) &&
      p.validFrom <= (candidate.validTo ?? "9999-12-31") &&
      candidate.validFrom <= (p.validTo ?? "9999-12-31"),
  );
}

export type PriceStatus = "scheduled" | "active" | "expired";

export function priceStatus(p: Pick<PriceListEntry, "validFrom" | "validTo">, today: string): PriceStatus {
  if (p.validFrom > today) return "scheduled";
  return p.validTo && p.validTo < today ? "expired" : "active";
}
