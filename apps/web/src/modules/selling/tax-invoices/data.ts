import { ValidationError } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { hsnUseProblem, rateFor, rateForNet, ruleOn, type HsnCode } from "@enzi/domain/product/hsn";
import { registrationFor, type GstRegistration, STATE_CODES, STATE_NAMES, type StateAbbr } from "@enzi/domain/sales/gst";
import { CreditNoteSchema, creditShare, financialYear, InvoiceLineSchema, netLine, nextNumber, TaxInvoiceSchema, type NumberSeries, type TaxInvoice } from "@enzi/domain/sales/invoice";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { createLocalRepository } from "@/src/data/local-store";
import creditSeed from "@/src/data/seed/selling/credit-notes.json";
import posSeed from "@/src/data/seed/selling/tax-invoices-pos.json";
import webSeed from "@/src/data/seed/selling/tax-invoices-web.json";
import { loadRegistrations } from "@/src/modules/settings/gstins/data";
import { loadHsnCodes } from "@/src/modules/stock/tax/data";

/** A stored invoice also names the order, shipment or till sale it bills, so the same one is never billed twice. */
const stamps = { createdAt: z.string(), updatedAt: z.string() };
/** Stored lines also keep the SKU, so a credit note can be matched to what was invoiced. */
const lines = z.array(InvoiceLineSchema.extend({ skuId: z.string().min(1) })).min(1);
const StoredInvoiceSchema = TaxInvoiceSchema.extend({ ...stamps, lines, refType: z.string().min(1), refId: z.string().min(1), customerId: z.string().min(1).optional(), deliveredTo: z.string().min(1).optional(), dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
const StoredCreditNoteSchema = CreditNoteSchema.extend({ ...stamps, lines });
export type StoredCreditNote = z.infer<typeof StoredCreditNoteSchema>;
export type StoredInvoice = z.infer<typeof StoredInvoiceSchema>;

const invoiceStore = createLocalRepository<StoredInvoice>({
  name: "tax-invoices",
  schema: StoredInvoiceSchema,
  seed: [...webSeed, ...posSeed] as never,
  version: 1,
  idPrefix: "tin",
});
const creditStore = createLocalRepository<StoredCreditNote>({ name: "credit-notes", schema: StoredCreditNoteSchema, seed: creditSeed as never, version: 1, idPrefix: "cn" });

/** Invoices and credit notes are never edited or deleted: only read and issued. */
export const taxInvoiceRepo = { list: invoiceStore.list, get: invoiceStore.get };
export const creditNoteRepo = { list: creditStore.list, get: creditStore.get };

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };
export const TAX_INVOICES_KEY = "tax-invoices";
export const CREDIT_NOTES_KEY = "credit-notes";

export const useTaxInvoices = () => useQuery({ queryKey: [TAX_INVOICES_KEY, "list"], queryFn: async () => (await invoiceStore.list(ALL)).items });
export const useTaxInvoice = (id: string | undefined) =>
  useQuery({ queryKey: [TAX_INVOICES_KEY, "one", id], queryFn: async () => (await invoiceStore.get(id as string)) ?? null, enabled: !!id });
export const useCreditNotes = () => useQuery({ queryKey: [CREDIT_NOTES_KEY, "list"], queryFn: async () => (await creditStore.list(ALL)).items });
export const useCreditNote = (id: string | undefined) =>
  useQuery({ queryKey: [CREDIT_NOTES_KEY, "one", id], queryFn: async () => (await creditStore.get(id as string)) ?? null, enabled: !!id });

/** Each store has its own till series. */
export const STORE_SERIES: Record<string, Exclude<NumberSeries, "W" | "B" | "CN">> = { "loc-store-bandra": "BD", "loc-store-khan": "KM", "loc-store-indira": "IN", "loc-store-jubilee": "JH" };

export type SourceLine = { skuId: string; hsn: string; description: string; qty: number; unitPrice: number };
export type InvoiceSource = {
  series: Exclude<NumberSeries, "CN">;
  locationId: string;
  date: string;
  recipient: TaxInvoice["recipient"];
  placeOfSupplyState: StateAbbr;
  lines: SourceLine[];
  refType: string;
  refId: string;
  /** The line prices are without GST (business invoices). */
  netPrices?: true;
  customerId?: string;
  dueOn?: string;
  /** The delivery address, only when it differs from the billing one. */
  deliveredTo?: string;
};

/** A business invoice bills a delivery; its credit notes share out its own amounts (R15). */
const BUSINESS_REF = "business-delivery";

const r2 = (n: number) => Math.round(n * 100) / 100;

const refuse = (message: string): never => {
  throw new ValidationError({ _: [message] });
};

/** Web invoices come from Bhiwandi or HQ; business invoices only from Bhiwandi; a till series only from its own store. */
function checkSeries(series: InvoiceSource["series"], locationId: string) {
  const ok = series === "W" ? locationId === "loc-bhiwandi" || locationId === "loc-hq" : series === "B" ? locationId === "loc-bhiwandi" : STORE_SERIES[locationId] === series;
  if (!ok) refuse(`Series ${series} cannot be issued from ${locationId}`);
}

/** The GST percent of each line: the master's rule on the document date, or a rate already fixed (a credit note copies its invoice). Refuses a code the master does not have. */
function ratesOn(codes: HsnCode[], date: string, source: readonly (SourceLine & { rate?: number })[], rateOf = rateFor): number[] {
  return source.map((l) => {
    if (l.rate !== undefined) return l.rate;
    const problem = hsnUseProblem(l.hsn, codes, "sale");
    if (problem) return refuse(problem);
    const hit = ruleOn(codes.find((c) => c.code === l.hsn.trim())!, date);
    return "problem" in hit ? refuse(hit.problem) : rateOf(hit.rule, l.unitPrice);
  });
}

type Amounts = ReturnType<typeof netLine>;

/** A price that already includes GST (web and till): GST is worked out on the line value in paise. The rate follows the per-piece price, the split follows the line, so CGST and SGST differ by at most one paisa. */
function inclusiveLine(price: number, qty: number, rate: number, inter: boolean): Amounts {
  const paise = Math.round(price * 100) * qty;
  const taxable = Math.floor((paise * 100 * 2 + (100 + rate)) / (2 * (100 + rate)));
  const tax = paise - taxable;
  const cgst = inter ? 0 : Math.floor(tax / 2);
  const sgst = inter ? 0 : tax - cgst;
  const igst = inter ? tax : 0;
  return { taxable: taxable / 100, cgst: cgst / 100, sgst: sgst / 100, igst: igst / 100, total: paise / 100 };
}

/** One document body, its line amounts from `amountsOf`. */
function build(registrations: readonly GstRegistration[], gstin: string, number: string, date: string, recipient: TaxInvoice["recipient"], state: StateAbbr, source: readonly SourceLine[], rates: readonly number[], amountsOf: (l: SourceLine, rate: number, inter: boolean) => Amounts) {
  const reg = registrations.find((r) => r.gstin === gstin)!;
  const inter = state !== reg.state;
  const rows = source.map((l, i) => {
    const rate = rates[i];
    const { taxable, cgst, sgst, igst, total } = amountsOf(l, rate, inter);
    return { skuId: l.skuId, description: l.description, hsn: l.hsn, qty: l.qty, taxable, rate, cgst, sgst, igst, total };
  });
  const sum = (k: "taxable" | "cgst" | "sgst" | "igst" | "total") => r2(rows.reduce((a, r) => a + r[k], 0));
  return {
    number,
    date,
    supplierGstin: gstin,
    supplierAddress: reg.address,
    recipient,
    placeOfSupply: { name: STATE_NAMES[state], stateCode: STATE_CODES[state] },
    lines: rows,
    totals: { taxable: sum("taxable"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst"), total: sum("total") },
  };
}

let queue: Promise<unknown> = Promise.resolve(); // one number at a time
const inFlight = new Map<string, Promise<unknown>>(); // a double click joins the first request

function serialised<T>(key: string, run: () => Promise<T>): Promise<T> {
  const running = inFlight.get(key);
  if (running) return running as Promise<T>;
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  const guarded = result.finally(() => inFlight.delete(key));
  inFlight.set(key, guarded);
  return guarded;
}

const numbersOf = async () => [...(await invoiceStore.list(ALL)).items, ...(await creditStore.list(ALL)).items].map((d) => d.number);

/** The GSTINs that any invoice or credit note carries; those numbers can no longer change. */
export async function issuedGstins(): Promise<Set<string>> {
  const docs = [...(await invoiceStore.list(ALL)).items, ...(await creditStore.list(ALL)).items];
  return new Set(docs.map((d) => d.supplierGstin));
}

/** The one invoice already issued for this order, shipment, sale or delivery. */
const issuedFor = async (source: InvoiceSource) => (await invoiceStore.list(ALL)).items.find((i) => i.refType === source.refType && i.refId === source.refId);

/** The invoice as it would be stored. Writes nothing; throws what stops it. */
async function draft(source: InvoiceSource) {
  checkSeries(source.series, source.locationId);
  const registrations = await loadRegistrations();
  const net = source.netPrices;
  const rates = ratesOn(await loadHsnCodes(), source.date, source.lines, net ? rateForNet : rateFor);
  const reg = registrationFor(source.locationId, registrations);
  const number = nextNumber({ gstin: reg.gstin, fy: financialYear(source.date), series: source.series }, await numbersOf(), registrations);
  const doc = build(registrations, reg.gstin, number, source.date, source.recipient, source.placeOfSupplyState, source.lines, rates, (l, rate, inter) => (net ? netLine : inclusiveLine)(l.unitPrice, l.qty, rate, inter));
  const { refType, refId, customerId, dueOn, deliveredTo } = source;
  return { ...doc, refType, refId, ...(customerId && { customerId }), ...(dueOn && { dueOn }), ...(deliveredTo && { deliveredTo }) };
}

/** Issues a tax invoice with the next number for its GSTIN, year and series. The same order, shipment, sale or delivery gets the one invoice it already has. */
export function issueTaxInvoice(source: InvoiceSource): Promise<StoredInvoice> {
  return serialised(JSON.stringify(["inv", source.refType, source.refId]), async () => (await issuedFor(source)) ?? invoiceStore.create((await draft(source)) as never));
}

/** The totals the invoice for this source has or would have, or what issuing would refuse (GSTIN, HSN, rate). Writes nothing. */
export async function previewInvoice(source: InvoiceSource): Promise<{ totals: TaxInvoice["totals"] } | { error: string }> {
  try {
    return { totals: ((await issuedFor(source)) ?? (await draft(source))).totals };
  } catch (e) {
    return { error: e instanceof ValidationError ? e.fieldErrors._![0]! : (e as Error).message };
  }
}

/** What issuing would refuse, asked first; undefined when it can be issued. */
export async function invoiceProblem(source: InvoiceSource): Promise<string | undefined> {
  const preview = await previewInvoice(source);
  return "error" in preview ? preview.error : undefined;
}

const stateOf = (stateCode: string) => (Object.keys(STATE_CODES) as StateAbbr[]).find((k) => STATE_CODES[k] === stateCode)!;
const bySku = (lines: readonly { skuId: string; qty: number }[]) => {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.skuId, (m.get(l.skuId) ?? 0) + l.qty);
  return m;
};

/** For a business invoice each credit takes its share of what the invoice charged, not a new sum from the price. */
function creditedShares(invoice: StoredInvoice, notes: readonly StoredCreditNote[]) {
  const sumFor = (rows: StoredInvoice["lines"], skuId: string) =>
    rows.filter((l) => l.skuId === skuId).reduce((a, l) => ({ qty: a.qty + l.qty, taxable: r2(a.taxable + l.taxable), cgst: r2(a.cgst + l.cgst), sgst: r2(a.sgst + l.sgst), igst: r2(a.igst + l.igst) }), { qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0 });
  const credited = notes.flatMap((c) => c.lines);
  return (l: SourceLine, rate: number): Amounts => {
    const share = creditShare(sumFor(invoice.lines, l.skuId), sumFor(credited, l.skuId), l.qty);
    credited.push({ ...l, ...share, rate }); // a later line of the same SKU sees this one
    return share;
  };
}

/** Issues a credit note (series CN) for some lines of an issued invoice, naming it and keeping its place of supply. Refused when the invoice is unknown, the date is before the invoice, or a SKU would be credited beyond what was invoiced. */
export function issueCreditNote(original: TaxInvoice, lines: SourceLine[], date = localToday()): Promise<StoredCreditNote> {
  return serialised(JSON.stringify(["cn", original.id, date, lines]), async () => {
    const invoice = await invoiceStore.get(original.id);
    if (!invoice) return refuse(`Invoice ${original.number} was not issued here`);
    if (invoice.number !== original.number || invoice.supplierGstin !== original.supplierGstin) refuse("That is not the invoice that was issued");
    if (date < invoice.date) refuse("A credit note cannot be dated before its invoice");
    const invoiced = bySku(invoice.lines);
    const notes = (await creditStore.list(ALL)).items.filter((c) => c.originalInvoiceNumber === invoice.number);
    const credited = bySku(notes.flatMap((c) => c.lines));
    for (const [sku, qty] of bySku(lines)) {
      if (qty + (credited.get(sku) ?? 0) > (invoiced.get(sku) ?? 0)) refuse(`Cannot credit ${qty} of ${sku}: only ${(invoiced.get(sku) ?? 0) - (credited.get(sku) ?? 0)} left to credit`);
    }
    const registrations = await loadRegistrations();
    const copied = lines.map((l) => {
      const was = invoice.lines.find((x) => x.skuId === l.skuId)!;
      return { ...l, hsn: was.hsn, rate: was.rate };
    });
    const rates = ratesOn([], date, copied);
    const number = nextNumber({ gstin: invoice.supplierGstin, fy: financialYear(date), series: "CN" }, await numbersOf(), registrations);
    const doc = build(registrations, invoice.supplierGstin, number, date, invoice.recipient, stateOf(invoice.placeOfSupply.stateCode), copied, rates,
      invoice.refType === BUSINESS_REF ? creditedShares(invoice, notes) : (l, rate, inter) => inclusiveLine(l.unitPrice, l.qty, rate, inter));
    return creditStore.create({ ...doc, originalInvoiceNumber: invoice.number, originalInvoiceDate: invoice.date } as never);
  });
}

/** What `issueCreditNote` would refuse, asked first so a caller can check before it writes anything: the reason, or nothing when the note can be issued. */
export async function creditNoteProblem(originalId: string, lines: readonly { skuId: string; qty: number }[], date: string): Promise<string | undefined> {
  const invoice = await taxInvoiceRepo.get(originalId);
  if (!invoice) return "That invoice was not issued here";
  if (date < invoice.date) return "A credit note cannot be dated before its invoice";
  const invoiced = bySku(invoice.lines);
  const credited = bySku((await creditStore.list(ALL)).items.filter((c) => c.originalInvoiceNumber === invoice.number).flatMap((c) => c.lines));
  for (const [sku, qty] of bySku(lines)) {
    const left = (invoiced.get(sku) ?? 0) - (credited.get(sku) ?? 0);
    if (qty > left) return `Cannot credit ${qty} of ${sku}: only ${left} left to credit`;
  }
  return undefined;
}
