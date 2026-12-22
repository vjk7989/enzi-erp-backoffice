import { describe, expect, it } from "vitest";

import type { JobberBill } from "../procurement/jobber-bill";
import type { PurchaseOrder } from "../procurement/purchase-order";
import { matchInvoice, type SupplierInvoice } from "../procurement/supplier-invoice";
import type { Book } from "./books";
import { validateJournal } from "./journal";
import { postJobberBill, postSupplierInvoice, type JournalDraft, type PostResult } from "./post-buying";
import type { Tds } from "./tds";

const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
const books = [book("co-sg", "SGD"), book("co-in", "INR")];
const env = { books, rates: [{ from: "INR", to: "SGD", date: "2026-11-01", rate: 0.016 }] };

const tds = (amount: number) => ({ amount }) as Tds;
const po = (kind?: "service") =>
  ({ id: "po1", number: "PO-1", companyId: "co-in", currency: "INR", kind, lines: [{ id: "l1", materialId: "m1", accountCode: "6200", qty: 600, rate: 420, taxPct: 5, receivedQty: 0 }] }) as unknown as PurchaseOrder;
const invoice = (t?: Tds) =>
  ({ id: "i1", number: "INV-1", poId: "po1", status: "approved", invoiceDate: "2026-11-28", lines: [{ poLineId: "l1", qty: 600, rate: 420 }], ...(t && { tds: t }) }) as SupplierInvoice;
const bill = (t?: Tds) =>
  ({ id: "jb-1", number: "JB-1", companyId: "co-in", status: "approved", billDate: "2026-11-28", taxPct: 5, lines: [{ qty: 600, rate: 420 }], ...(t && { tds: t }) }) as JobberBill;

const paths: [string, (t?: Tds) => PostResult][] = [
  ["goods invoice", (t) => postSupplierInvoice({ ...env, invoice: invoice(t), po: po(), match: matchInvoice(po(), invoice(t)), receipts: [] })],
  ["service invoice", (t) => postSupplierInvoice({ ...env, invoice: invoice(t), po: po("service"), match: matchInvoice(po("service"), invoice(t)), receipts: [] })],
  ["jobber bill", (t) => postJobberBill({ ...env, bill: bill(t) })],
];

const drafts = (r: PostResult): JournalDraft[] => {
  if ("refusal" in r) throw new Error(r.refusal);
  return r.drafts;
};

describe.each(paths)("TDS on a %s", (_name, run) => {
  it("credits 2170 with the TDS, 2500 with the rest, and Singapore owes the net", () => {
    const [inn, sg] = drafts(run(tds(5040)));
    expect(inn!.lines.find((l) => l.account === "2500")).toMatchObject({ credit: 25956000, fx: { currency: "INR", amount: 25956000 } });
    expect(inn!.lines.find((l) => l.account === "2170")).toMatchObject({ credit: 504000 });
    expect(sg!.lines.find((l) => l.account === "2000")).toMatchObject({ credit: 415296, fx: { currency: "INR", amount: 25956000 } });
    expect(validateJournal(inn!, books[1]!)).toBeUndefined();
    expect(validateJournal(sg!, books[0]!)).toBeUndefined();
  });

  it("is byte-identical for a zero amount and for none", () => {
    expect(JSON.stringify(run(tds(0)))).toBe(JSON.stringify(run()));
    expect(drafts(run()).flatMap((d) => d.lines).some((l) => l.account === "2170")).toBe(false);
  });
});

it("owes nothing when TDS takes a whole bill without GST", () => {
  const [inn, ...rest] = drafts(postJobberBill({ ...env, bill: { ...bill(tds(252000)), taxPct: 0 } }));
  expect(rest).toEqual([]);
  expect(inn!.source.key).toBe("jobber-bill:jb-1:in");
  expect(inn!.lines.map((l) => l.account)).toEqual(["1330", "2170"]);
  expect(validateJournal(inn!, books[1]!)).toBeUndefined();
});
