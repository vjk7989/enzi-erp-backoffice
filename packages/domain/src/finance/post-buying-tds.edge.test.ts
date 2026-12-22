import { describe, expect, it } from "vitest";

import type { JobberBill } from "../procurement/jobber-bill";
import type { PurchaseOrder } from "../procurement/purchase-order";
import type { Receipt } from "../procurement/receipt";
import { matchInvoice, type SupplierInvoice } from "../procurement/supplier-invoice";
import type { Book } from "./books";
import { validateJournal } from "./journal";
import { postJobberBill, postSupplierInvoice, type JournalDraft, type PostResult } from "./post-buying";
import { tdsFor, type Tds, type TdsSectionCode } from "./tds";

const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
const books = [book("co-sg", "SGD"), book("co-in", "INR")];
const env = {
  books,
  rates: [
    { from: "INR", to: "SGD", date: "2026-11-01", rate: 0.016 },
    { from: "USD", to: "SGD", date: "2026-11-01", rate: 1.3 },
    { from: "USD", to: "SGD", date: "2026-11-20", rate: 1.4 },
  ],
};

const tds = (amount: number) => ({ amount }) as Tds;
/** A full frozen record with nothing deducted, as tdsFor gives for a small bill. */
const nothingDeducted: Tds = { section: "194C", pct: 2, base: 20000, taxedBase: 0, amount: 0, caughtUp: [], deductedOn: "2026-12-22", note: "194C: nothing deducted." };

const po = (kind?: "service", taxPct = 5) =>
  ({ id: "po1", number: "PO-1", companyId: "co-in", currency: "INR", kind, lines: [{ id: "l1", materialId: "m1", accountCode: "6200", qty: 600, rate: 420, taxPct, receivedQty: 0 }] }) as unknown as PurchaseOrder;
const invoice = (t?: Tds) =>
  ({ id: "i1", number: "INV-1", poId: "po1", status: "approved", invoiceDate: "2026-11-28", lines: [{ poLineId: "l1", qty: 600, rate: 420 }], ...(t && { tds: t }) }) as SupplierInvoice;
const bill = (t?: Tds, over: Partial<JobberBill> = {}) =>
  ({ id: "jb-1", number: "JB-1", companyId: "co-in", status: "approved", billDate: "2026-11-28", taxPct: 5, lines: [{ qty: 600, rate: 420 }], ...(t && { tds: t }), ...over }) as JobberBill;

const goods = (t?: Tds, taxPct = 5) => postSupplierInvoice({ ...env, invoice: invoice(t), po: po(undefined, taxPct), match: matchInvoice(po(undefined, taxPct), invoice(t)), receipts: [] });
const service = (t?: Tds, taxPct = 5) => postSupplierInvoice({ ...env, invoice: invoice(t), po: po("service", taxPct), match: matchInvoice(po("service", taxPct), invoice(t)), receipts: [] });
const jobber = (t?: Tds, taxPct = 5) => postJobberBill({ ...env, bill: bill(t, { taxPct }) });

const paths: [string, (t?: Tds, taxPct?: number) => PostResult][] = [
  ["goods invoice", goods],
  ["service invoice", service],
  ["jobber bill", jobber],
];

const drafts = (r: PostResult): JournalDraft[] => {
  if ("refusal" in r) throw new Error(r.refusal);
  return r.drafts;
};
const total = (d: JournalDraft, side: "debit" | "credit", account?: string) => d.lines.filter((l) => !account || l.account === account).reduce((s, l) => s + l[side], 0);
const bookFor = (d: JournalDraft) => books.find((b) => b.companyId === d.companyId)!;
/** Every draft balances, has no zero line, and is valid for its book. */
const sound = (ds: JournalDraft[]) =>
  ds.forEach((d) => {
    expect(total(d, "debit")).toBe(total(d, "credit"));
    expect(d.lines.filter((l) => l.debit === 0 && l.credit === 0)).toEqual([]);
    expect(validateJournal(d, bookFor(d))).toBeUndefined();
  });

/** ₹2,52,000 + 5 % GST = ₹2,64,600, in paise. */
const GROSS = 26460000;

describe.each(paths)("TDS edges on a %s", (_name, run) => {
  it.each([
    ["one rupee", 1],
    ["the worked 5,040", 5040],
    ["all but one rupee", 264599],
  ])("splits and balances in both books for %s of TDS", (_label, rupees) => {
    const ds = drafts(run(tds(rupees)));
    sound(ds);
    const [inn, sg] = ds;
    const net = GROSS - rupees * 100;
    expect(total(inn!, "credit", "2170")).toBe(rupees * 100);
    expect(total(inn!, "credit", "2500")).toBe(net);
    expect(inn!.lines.find((l) => l.account === "2500")!.fx).toEqual({ currency: "INR", amount: net });
    // Singapore owes the net, and its fx amount is the net in INR.
    for (const acc of ["1250", "2000"]) expect(sg!.lines.find((l) => l.account === acc)!.fx).toEqual({ currency: "INR", amount: net });
    expect(sg!.source.key).toBe(`${inn!.source.type}:${inn!.source.id}:sg`);
  });

  it("is byte-identical to the baseline for a full zero record and for an explicit undefined", () => {
    const baseline = JSON.stringify(run());
    expect(JSON.stringify(run(nothingDeducted))).toBe(baseline);
    expect(JSON.stringify(run({ ...nothingDeducted, amount: 0 }))).toBe(baseline);
    // Baseline keeps one Cr 2500 for the gross and an SG pair on the gross.
    const [inn, sg] = drafts(run());
    expect(total(inn!, "credit", "2500")).toBe(GROSS);
    expect(total(sg!, "credit", "2000")).toBe(Math.round(GROSS * 0.016));
  });

  it("owes nothing when TDS takes the whole document without GST: one IN journal, no zero lines", () => {
    const ds = drafts(run(tds(252000), 0));
    expect(ds).toHaveLength(1);
    sound(ds);
    expect(ds[0]!.lines.map((l) => l.account)).not.toContain("2500");
    expect(ds[0]!.lines.map((l) => l.account)).not.toContain("1250");
    expect(total(ds[0]!, "credit", "2170")).toBe(25200000);
  });
});

describe("the B5 cap, end to end through a jobber bill", () => {
  const kavyaNoPan = { name: "Kavya", country: "India", tdsSection: "194C" as TdsSectionCode };
  /** 20 % with no PAN on ₹2,52,000 plus four earlier undeducted bills: base × 5 is exactly the cap. */
  const capped = (extra: number) =>
    tdsFor({
      supplier: kavyaNoPan,
      companyId: "co-in",
      doc: { id: "jb-1", date: "2026-11-28", base: 252000 },
      earlier: [
        { id: "a", date: "2026-10-01", base: 252000 },
        { id: "b", date: "2026-10-02", base: 252000 },
        { id: "c", date: "2026-10-03", base: 252000 },
        { id: "d", date: "2026-10-04", base: 252000 + extra },
      ],
      today: "2026-12-22",
    })!;

  it("one rupee under the base is not capped", () => {
    const t = capped(-5);
    expect(t.amount).toBe(251999);
    expect(t.note).not.toContain("Capped");
  });

  it("exactly at the base deducts the base and adds no cap sentence", () => {
    const t = capped(0);
    expect(t.amount).toBe(252000);
    expect(t.note).not.toContain("Capped");
  });

  it("one rupee over the base is capped and the note names ₹1", () => {
    const t = capped(5);
    expect(t.amount).toBe(252000);
    expect(t.note.endsWith(" Capped at this bill's value; ₹1 not deducted.")).toBe(true);
  });

  it("far over the base names the short amount in Indian grouping", () => {
    const t = capped(1_000_000);
    expect(t.amount).toBe(252000);
    expect(t.note.endsWith(" Capped at this bill's value; ₹2,00,000 not deducted.")).toBe(true);
  });

  it("a capped bill with GST leaves only the GST owed; the SG pair carries it", () => {
    const ds = drafts(postJobberBill({ ...env, bill: bill(capped(5)) }));
    sound(ds);
    const [inn, sg] = ds;
    expect(inn!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["1330", 25200000, 0],
      ["1400", 1260000, 0],
      ["2500", 0, 1260000],
      ["2170", 0, 25200000],
    ]);
    expect(sg!.lines.find((l) => l.account === "2000")).toMatchObject({ credit: Math.round(1260000 * 0.016), fx: { currency: "INR", amount: 1260000 } });
  });

  it("a capped bill without GST posts 1330 against 2170 only", () => {
    const ds = drafts(postJobberBill({ ...env, bill: bill(capped(5), { taxPct: 0 }) }));
    expect(ds.map((d) => d.source.key)).toEqual(["jobber-bill:jb-1:in"]);
    expect(ds[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["1330", 25200000, 0],
      ["2170", 0, 25200000],
    ]);
  });

  it("a remainder of paise too small to convert to SGD posts no zero SG lines", () => {
    // ₹100.25 bill, no GST, TDS capped at ₹100: 25 paise is owed, which is 0.4 SGD cents.
    const ds = drafts(postJobberBill({ ...env, bill: bill(tds(100), { taxPct: 0, lines: [{ qty: 1, rate: 100.25 }] as JobberBill["lines"] }) }));
    sound(ds);
  });
});

describe("a Singapore USD invoice", () => {
  const sgPo = {
    id: "po1", number: "PO-1", companyId: "co-sg", currency: "USD", fxRate: 83,
    lines: [{ id: "l1", materialId: "m1", qty: 100, uom: "m", rate: 10, taxPct: 9, tolerancePct: 0, receivedQty: 100, invoicedQty: 0, dueDate: "2026-12-01" }],
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
  } as unknown as PurchaseOrder;
  const receipt = { id: "r1", number: "GRN-1", status: "posted", poId: "po1", receivedOn: "2026-11-01", lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 100, qc: "passed" }] } as unknown as Receipt;
  const sgInvoice = (t?: Tds) =>
    ({ id: "i1", number: "INV-1", poId: "po1", status: "approved", invoiceDate: "2026-11-20", dueDate: "2026-12-20", lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 100, rate: 10 }], ...(t && { tds: t }) }) as SupplierInvoice;
  const post = (t?: Tds) => postSupplierInvoice({ ...env, invoice: sgInvoice(t), po: sgPo, match: matchInvoice(sgPo, sgInvoice(t)), receipts: [receipt] });

  it("is untouched: one SG journal, Cr 2000 on the full USD amount, no 2170", () => {
    const ds = drafts(post());
    expect(ds).toHaveLength(1);
    sound(ds);
    const [sg] = ds;
    expect(sg!.companyId).toBe("co-sg");
    expect(sg!.lines.map((l) => l.account)).not.toContain("2170");
    // $1,000 + 9 % GST = $1,090, at the invoice-date rate 1.4.
    expect(sg!.lines.find((l) => l.account === "2000")).toMatchObject({ credit: 152600, fx: { currency: "USD", amount: 109000 } });
    expect(JSON.stringify(post(nothingDeducted))).toBe(JSON.stringify(post()));
  });
});
