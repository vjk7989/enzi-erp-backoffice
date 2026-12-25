import { nextNumber, type FxRate, type Material, type Supplier } from "../masters";
import type { ApprovalRule } from "./approvals";
import { latestRateToInr, poRequiredLevels, poTotals, serviceLinesProblem, type PoLine, type PurchaseOrder } from "./purchase-order";
import { canMatchInvoice, duplicateRefProblem, type SupplierInvoice } from "./supplier-invoice";
import { msmeDueProblem, msmePayBy } from "./supplier-kyc";
import type { Ctx } from "./requisition";

export type BillInput = {
  companyId: string;
  supplier: Supplier;
  /** The number on the supplier's bill. */
  supplierRef: string;
  billDate: string;
  dueDate: string;
  /** The place the work was done. */
  deliverToId: string;
  lines: { materialId: string; qty: number; rate: number; taxPct: number }[];
};

export type BillDeps = {
  rules: readonly ApprovalRule[];
  materialOf: (id: string) => Pick<Material, "kind" | "name" | "expenseAccount" | "uom"> | undefined;
  existingInvoices: readonly (Pick<SupplierInvoice, "supplierId" | "supplierRef"> & Partial<Pick<SupplierInvoice, "status">>)[];
  poNumbers: readonly string[];
  invoiceNumbers: readonly string[];
  rates: readonly FxRate[];
  /** Today, YYYY-MM-DD (localToday). */
  today: string;
  /** Formats a day for the MSME sentence; the raw day when missing. */
  fmt?: (day: string) => string;
};

type NewPo = Omit<PurchaseOrder, "id" | "createdAt" | "updatedAt">;
/** The invoice waits for the saved record's id. */
type NewInvoice = Omit<SupplierInvoice, "id" | "createdAt" | "updatedAt" | "poId">;
export type BillResult = { ok: true; po: NewPo; invoice: NewInvoice } | { ok: false; error: string };

const refuse = (error: string): BillResult => ({ ok: false, error });
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/**
 * One form for a one-off service bill: builds the service record (a service order already Done) and its matched invoice together.
 * A bill that would need approval as a service order is refused; the user raises an order instead.
 */
export function billWithoutPo(input: BillInput, ctx: Ctx, deps: BillDeps): BillResult {
  const { supplier } = input;
  const ref = input.supplierRef.trim();
  if (!canMatchInvoice(ctx.user)) return refuse("Only sourcing, finance or the founder can record a bill.");
  if (supplier.status !== "active") return refuse(`${supplier.name} is on hold, so no new bill can be recorded.`);
  if (!ref) return refuse("Enter the number on the supplier's invoice");
  const duplicate = duplicateRefProblem(supplier.id, ref, deps.existingInvoices);
  if (duplicate) return refuse(duplicate);
  if (input.billDate > deps.today) return refuse("A bill cannot be dated after today.");
  if (input.dueDate < input.billDate) return refuse("The due date cannot be before the bill date.");
  const tooLate = msmeDueProblem(input.dueDate, supplier, msmePayBy(supplier, supplier.paymentTerms, input.billDate), deps.fmt ?? ((d) => d));
  if (tooLate) return refuse(tooLate);
  if (input.lines.length === 0) return refuse("Add at least one line");
  for (const l of input.lines) {
    if (!l.materialId) return refuse("Choose a service.");
    const problem = serviceLinesProblem({ kind: "service", lines: [{ materialId: l.materialId } as PoLine] }, deps.materialOf);
    if (problem) return refuse(problem);
    if (!(l.qty > 0)) return refuse("Enter a quantity above zero");
    if (!(l.rate > 0)) return refuse("Enter a rate above zero.");
  }
  const fxRate = latestRateToInr(deps.rates, supplier.currency);
  if (fxRate === undefined) return refuse(`Add the ${supplier.currency}→INR rate first.`);

  const number = nextNumber(input.companyId === "co-sg" ? "PO-SG" : "PO-IN", deps.poNumbers);
  const lines: PoLine[] = input.lines.map((l, i) => ({
    id: `${number}-L${i + 1}`,
    materialId: l.materialId,
    qty: l.qty,
    uom: deps.materialOf(l.materialId)!.uom,
    rate: l.rate,
    taxPct: l.taxPct,
    tolerancePct: 0,
    dueDate: input.billDate,
    receivedQty: l.qty,
    invoicedQty: l.qty,
    accountCode: deps.materialOf(l.materialId)!.expenseAccount,
  }));
  const charges = { freight: 0, insurance: 0, duty: 0, other: 0 };
  const record = { lines, charges, fxRate, supplierId: supplier.id, companyId: input.companyId, kind: "service" as const };
  const needs = poRequiredLevels(record, deps.rules, (id) => deps.materialOf(id)?.kind);
  const { totalInr } = poTotals(record);
  if (needs.length > 0) {
    return refuse(`This bill comes to ${inr(totalInr)} with GST, which needs approval (${needs.join(" then ")}). Raise a service order and send it for approval instead.`);
  }
  const po: NewPo = {
    number,
    status: "received",
    kind: "service",
    fromBill: true,
    companyId: input.companyId,
    supplierId: supplier.id,
    deliverToId: input.deliverToId,
    currency: supplier.currency,
    fxRate,
    paymentTerms: supplier.paymentTerms,
    purpose: `Bill ${ref}`,
    ownerId: ctx.user.id,
    orderDate: input.billDate,
    lines,
    charges,
    notes: "",
    history: [{ at: ctx.at, by: ctx.user.name, text: `Recorded from bill ${ref} without a purchase order` }],
    approvedTotalInr: totalInr,
  };
  const invoice: NewInvoice = {
    number: nextNumber("INV", deps.invoiceNumbers),
    supplierRef: ref,
    supplierId: supplier.id,
    invoiceDate: input.billDate,
    dueDate: input.dueDate,
    status: "matched",
    lines: lines.map((l) => ({ poLineId: l.id, materialId: l.materialId, uom: l.uom, qty: l.qty, rate: l.rate })),
    history: [{ at: ctx.at, by: ctx.user.name, text: `${ctx.user.name} recorded the bill ${ref} without a purchase order.` }],
  };
  return { ok: true, po, invoice };
}
