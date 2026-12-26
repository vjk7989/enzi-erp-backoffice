import type { PayableInvoice } from "@enzi/domain/finance/payables";
import type { PaymentRun } from "@enzi/domain/finance/payment-run";

import type { PostingException } from "../money/posting";
import { itemsFor, type AttentionData, type Person } from "./engine";
import { moneyItems, type MoneyData } from "./money-items";

const TODAY = "2026-12-15";

const founder: Person = { id: "usr-f", role: "founder", name: "F", status: "active" };
const fin: Person = { id: "usr-fin", role: "finance", name: "Fin", status: "active" };
const fin2: Person = { id: "usr-fin2", role: "finance", name: "Fin2", status: "active" };
const designer: Person = { id: "usr-d", role: "designer", name: "D", status: "active" };
const off = (p: Person): Person => ({ ...p, status: "inactive" });

type Data = AttentionData & MoneyData;
/** Only what money items read; the rest of AttentionData is not touched by moneyItems. */
const data = (over: Partial<MoneyData> & { users?: Person[] }): Data =>
  ({ pos: [], users: [founder, fin, fin2], supplierName: (id: string) => `Sup ${id}`, ...over }) as unknown as Data;

const run = (over: Partial<Omit<PaymentRun, "items">> & { items?: { invoiceIds: string[]; creditNoteIds: string[]; amountMinor?: number }[] } = {}): PaymentRun =>
  ({ id: "r1", number: "PMT-SG-0009", currency: "SGD", payDate: TODAY, status: "draft", items: [], madeBy: { id: fin.id, name: fin.name }, history: [], ...over }) as unknown as PaymentRun;

const payable = (dueDate: string, over: Partial<PayableInvoice> = {}): PayableInvoice => ({
  id: "inv-1", number: "INV-1", supplierId: "s1", poId: "p1", dueDate, status: "approved", currency: "INR", totalMinor: 10_000, ...over,
});

const exception = (over: Partial<PostingException> = {}): PostingException => ({ sourceType: "receipt", sourceId: "rcp-1", label: "Receipt RCP-1", reason: "No FX rate.", ...over });

const bankOf = (bank: Record<string, string | undefined> | undefined) => [{ id: "sup-1", name: "Sup One", bank: bank && { accountName: "A", accountNo: "1", ifsc: "SBIN0000456", ...bank } }] as MoneyData["suppliers"];

const of = (d: Data, kind: string, today = TODAY) => moneyItems(d, today).filter((i) => i.kind === kind);

describe("payment-approval (AC1)", () => {
  it("a draft run made by finance goes to the founder", () => {
    const [i, ...rest] = of(data({ paymentRuns: [run()] }), "payment-approval");
    expect(rest).toEqual([]);
    expect(i).toMatchObject({ ownerId: founder.id, recordHref: "/money/payment-runs/view?id=r1", ref: "PMT-SG-0009", dueAt: TODAY });
  });

  it("a run the founder made goes to an active finance user, not the founder", () => {
    const [i] = of(data({ paymentRuns: [run({ madeBy: { id: founder.id, name: "F" } })] }), "payment-approval");
    expect(i?.ownerId).toBe(fin.id);
  });

  it("founder maker with the first finance user inactive skips to the next active finance user", () => {
    const [i] = of(data({ users: [founder, off(fin), fin2], paymentRuns: [run({ madeBy: { id: founder.id, name: "F" } })] }), "payment-approval");
    expect(i?.ownerId).toBe(fin2.id);
  });

  it("an inactive founder is skipped: a finance user other than the maker approves", () => {
    const [i] = of(data({ users: [off(founder), fin, fin2], paymentRuns: [run({ madeBy: { id: fin.id, name: "Fin" } })] }), "payment-approval");
    expect(i?.ownerId).toBe(fin2.id);
  });

  it("maker is the only finance user and the founder is inactive: an item with no owner, no crash", () => {
    const items = of(data({ users: [off(founder), fin], paymentRuns: [run()] }), "payment-approval");
    expect(items).toHaveLength(1);
    expect(items[0]?.ownerId).toBe("");
  });

  it("never the maker, whoever the users are", () => {
    for (const us of [[founder], [fin], [founder, fin], [fin, founder, fin2]]) {
      for (const maker of us) {
        const [i] = of(data({ users: us, paymentRuns: [run({ madeBy: { id: maker.id, name: maker.name } })] }), "payment-approval");
        expect(i?.ownerId).not.toBe(maker.id);
      }
    }
  });

  it("a designer is never the approver even when nobody else is left", () => {
    const [i] = of(data({ users: [designer, fin], paymentRuns: [run()] }), "payment-approval");
    expect(i?.ownerId).toBe("");
  });

  it.each(["approved", "file-generated", "paid", "cancelled"] as const)("a %s run gives no approval item", (status) => {
    expect(of(data({ paymentRuns: [run({ status })] }), "payment-approval")).toEqual([]);
  });

  it("one item per draft run, with distinct ids", () => {
    const items = of(data({ paymentRuns: [run({ id: "r1" }), run({ id: "r2", number: "PMT-SG-0010" })] }), "payment-approval");
    expect(items.map((i) => i.id)).toEqual(["payment-approval-r1", "payment-approval-r2"]);
  });

  it("the founder's queue has it; the maker's queue does not", () => {
    const all = moneyItems(data({ paymentRuns: [run()] }), TODAY);
    expect(itemsFor(all, founder).map((i) => i.kind)).toEqual(["payment-approval"]);
    expect(itemsFor(all, fin)).toEqual([]);
  });

  it("no runs at all (undefined) gives nothing", () => {
    expect(moneyItems(data({}), TODAY)).toEqual([]);
  });
});

describe("payment-overdue (AC2)", () => {
  const sev = (dueDate: string, today = TODAY) => of(data({ payables: [payable(dueDate)] }), "payment-overdue", today).map((i) => i.severity);

  it("due today is not overdue; due yesterday is a warning", () => {
    expect(sev(TODAY)).toEqual([]);
    expect(sev("2026-12-14")).toEqual(["warning"]);
  });

  it("exactly 30 days past due is a warning, 31 is critical", () => {
    expect(sev("2026-11-15")).toEqual(["warning"]); // 30 days
    expect(sev("2026-11-14")).toEqual(["critical"]); // 31 days
  });

  it("the 30/31 boundary holds across a year end", () => {
    expect(sev("2026-12-31", "2027-01-30")).toEqual(["warning"]);
    expect(sev("2026-12-31", "2027-01-31")).toEqual(["critical"]);
  });

  it("the title counts days in local dates: 1 day (singular), 31 days", () => {
    expect(of(data({ payables: [payable("2026-12-14")] }), "payment-overdue")[0]?.title).toMatch(/is 1 day overdue$/);
    expect(of(data({ payables: [payable("2026-11-14")] }), "payment-overdue")[0]?.title).toMatch(/is 31 days overdue$/);
  });

  it("a not-yet-due invoice gives nothing", () => {
    expect(sev("2026-12-16")).toEqual([]);
  });

  it.each(["paid", "on-hold", "draft"])("a %s invoice is not overdue", (status) => {
    expect(of(data({ payables: [payable("2026-11-01", { status } as Partial<PayableInvoice>)] }), "payment-overdue")).toEqual([]);
  });

  it.each(["draft", "approved", "file-generated", "paid"] as const)("an invoice held by a %s run is not overdue", (status) => {
    const d = data({ payables: [payable("2026-11-01")], paymentRuns: [run({ status, items: [{ invoiceIds: ["inv-1"], creditNoteIds: [], amountMinor: 10_000 }] })] });
    expect(of(d, "payment-overdue")).toEqual([]);
  });

  it("a cancelled run frees the invoice: overdue again", () => {
    const d = data({ payables: [payable("2026-11-01")], paymentRuns: [run({ status: "cancelled", items: [{ invoiceIds: ["inv-1"], creditNoteIds: [], amountMinor: 10_000 }] })] });
    expect(of(d, "payment-overdue").map((i) => i.recordId)).toEqual(["inv-1"]);
  });

  it("goes to the first active finance user; inactive finance is skipped; no finance falls back to the founder; nobody gives ''", () => {
    const owner = (users: Person[]) => of(data({ users, payables: [payable("2026-12-01")] }), "payment-overdue")[0]?.ownerId;
    expect(owner([founder, fin, fin2])).toBe(fin.id);
    expect(owner([founder, off(fin), fin2])).toBe(fin2.id);
    expect(owner([founder, off(fin)])).toBe(founder.id);
    expect(owner([off(founder), designer])).toBe("");
  });

  it("links to the invoice and carries the supplier name", () => {
    const [i] = of(data({ payables: [payable("2026-12-01")] }), "payment-overdue");
    expect(i).toMatchObject({ recordHref: "/buying/invoices/view?id=inv-1", ref: "INV-1", dueAt: "2026-12-01" });
    expect(i?.title).toContain("Sup s1");
    expect(`${i?.title} ${i?.detail}`).not.toMatch(/undefined|NaN/);
  });
});

describe("a late jobber bill beside an invoice (E38.4)", () => {
  const bill = payable("2026-12-12", { id: "jb-1", number: "JB-000001", poId: "" });

  it("each keeps its own name, link, button and id, for the same supplier", () => {
    const items = of(data({ payables: [payable("2026-12-12"), bill] }), "payment-overdue");
    expect(items.map((i) => [i.id, i.title, i.recordHref, i.actions[0]?.label])).toEqual([
      ["payment-overdue-inv-1", "Sup s1 invoice INV-1 is 3 days overdue", "/buying/invoices/view?id=inv-1", "Open the invoice"],
      ["payment-overdue-jb-1", "Sup s1 jobber bill JB-000001 is 3 days overdue", "/buying/jobber-bills", "Open jobber bills"],
    ]);
  });

  it("with no active finance user the bill goes to the founder; a bill that owes nothing gives no item", () => {
    expect(of(data({ users: [founder, off(fin)], payables: [bill] }), "payment-overdue").map((i) => i.ownerId)).toEqual([founder.id]);
    expect(of(data({ payables: [{ ...bill, totalMinor: 0 }] }), "payment-overdue")).toEqual([]);
  });
});

describe("posting-exception (AC3)", () => {
  it("one item per refusal, finance's, linking to the exception's href", () => {
    const items = of(data({ postingExceptions: [exception({ href: "/buying/receipts/view?id=rcp-1" }), exception({ sourceType: "till-close", sourceId: "ses-1", label: "Till close ses-1", href: "/selling/till-sessions/view?id=ses-1" })] }), "posting-exception");
    expect(items.map((i) => [i.ownerId, i.recordHref])).toEqual([
      [fin.id, "/buying/receipts/view?id=rcp-1"],
      [fin.id, "/selling/till-sessions/view?id=ses-1"],
    ]);
    expect(new Set(items.map((i) => i.id)).size).toBe(2);
  });

  it("without an href it links to /money", () => {
    const [i] = of(data({ postingExceptions: [exception({ href: undefined })] }), "posting-exception");
    expect(i?.recordHref).toBe("/money");
    expect(i?.actions[0]?.href).toBe("/money");
  });

  it("refusals in two books with the same label are two items, not merged", () => {
    const items = of(data({ postingExceptions: [exception({ sourceId: "a", companyId: "co-in", label: "Same" }), exception({ sourceId: "b", companyId: "co-sg", label: "Same" })] }), "posting-exception");
    expect(items).toHaveLength(2);
  });

  it("the reason is in the title; no finance falls back to the founder", () => {
    const [i] = of(data({ users: [founder, off(fin)], postingExceptions: [exception()] }), "posting-exception");
    expect(i).toMatchObject({ ownerId: founder.id, dueAt: TODAY });
    expect(i?.title).toContain("No FX rate.");
  });

  it("an empty exception list gives nothing", () => {
    expect(of(data({ postingExceptions: [] }), "posting-exception")).toEqual([]);
  });
});

describe("bank-unverified (AC4)", () => {
  const owners = (bank: Record<string, string | undefined> | undefined, users: Person[] = [founder, fin, fin2]) =>
    of(data({ users, suppliers: bankOf(bank) }), "bank-unverified").map((i) => i.ownerId);

  it("two finance users: only the non-changer gets it", () => {
    expect(owners({ changedBy: fin.id })).toEqual([fin2.id]);
  });

  it("an inactive finance user is excluded", () => {
    expect(owners({ changedBy: "usr-sourcing" }, [founder, fin, off(fin2)])).toEqual([fin.id]);
  });

  it("the only finance user changed it: the founder", () => {
    expect(owners({ changedBy: fin.id }, [founder, fin, off(fin2)])).toEqual([founder.id]);
  });

  it("verified after the change: the item is gone", () => {
    expect(owners({ changedBy: fin.id, verifiedBy: fin2.id })).toEqual([]);
  });

  it("no bank, or a bank nobody changed, gives nothing", () => {
    expect(owners(undefined)).toEqual([]);
    expect(owners({})).toEqual([]);
  });

  it("each owner gets a distinct item on the supplier, due two days after the change", () => {
    const items = of(data({ suppliers: bankOf({ changedBy: "usr-x", changedAt: "2026-12-30" }) }), "bank-unverified");
    expect(items.map((i) => [i.id, i.dueAt, i.recordHref])).toEqual([
      ["bank-unverified-sup-1-usr-fin", "2027-01-01", "/buying/suppliers/view?id=sup-1"],
      ["bank-unverified-sup-1-usr-fin2", "2027-01-01", "/buying/suppliers/view?id=sup-1"],
    ]);
  });

  it("without a change date it is due today and the detail has no 'on undefined'", () => {
    const [i] = of(data({ suppliers: bankOf({ changedBy: fin.id }) }), "bank-unverified");
    expect(i?.dueAt).toBe(TODAY);
    expect(i?.detail).toBe("Changed · not verified");
  });

  it("no finance and no active founder: one item with no owner, no crash", () => {
    expect(owners({ changedBy: "usr-x" }, [off(founder), designer])).toEqual([""]);
  });
});

describe("the seed (AC5)", () => {
  it("money kinds on the seed are covered in money-items.test.ts; the overdue line starts on 1 Jan 2027", async () => {
    const [{ default: invoicesSeed }, { default: posSeed }, { default: runsSeed }, { default: suppliers }, { toPayableInvoice }] = await Promise.all([
      import("@/src/data/seed/buying/invoices.json"),
      import("@/src/data/seed/buying/purchase-orders.json"),
      import("@/src/data/seed/money/payment-runs.json"),
      import("@/src/data/seed/suppliers.json"),
      import("../money/payment-runs/data"),
    ]);
    type Inv = Parameters<typeof toPayableInvoice>[0];
    type Po = Parameters<typeof toPayableInvoice>[1] & { id: string };
    const payables = (invoicesSeed as unknown as Inv[]).flatMap((i) => {
      const po = (posSeed as unknown as Po[]).find((p) => p.id === i.poId);
      return po ? [toPayableInvoice(i, po)] : [];
    });
    const d = data({
      users: [{ id: "usr-sujith", role: "founder", name: "Sujith", status: "active" }, { id: "usr-farah", role: "finance", name: "Farah", status: "active" }],
      paymentRuns: runsSeed as unknown as PaymentRun[],
      payables,
      suppliers: suppliers as unknown as MoneyData["suppliers"],
    });
    expect(of(d, "payment-approval")).toEqual([]);
    expect(of(d, "payment-overdue", "2026-12-31")).toEqual([]);
    expect(of(d, "payment-overdue", "2027-01-01").map((i) => [i.recordId, i.severity])).toEqual([["inv-000004", "warning"]]);
    // Farah changed sup-metro's bank and is the only finance user: the founder verifies.
    expect(of(d, "bank-unverified").map((i) => [i.recordId, i.ownerId])).toEqual([["sup-metro", "usr-sujith"]]);
  });
});

// S6.24 round 2 edges (AC c): each unmatched settlement row is one finance item linking to Store money, gone once its ref is matched.
describe("settlement-unmatched (S6.24)", () => {
  type Row = { ref: string; status: "matched" | "unmatched"; reason?: string };
  const stl = (id: string, rows: Row[]) => ({ id, rows });
  const um = (ref: string, reason?: string): Row => ({ ref, status: "unmatched", ...(reason ? { reason } : {}) });
  const ok = (ref: string): Row => ({ ref, status: "matched" });

  it("undefined, no settlements, a settlement with no rows, or only matched rows: nothing", () => {
    expect(of(data({}), "settlement-unmatched")).toEqual([]);
    expect(of(data({ settlements: [] }), "settlement-unmatched")).toEqual([]);
    expect(of(data({ settlements: [stl("S1", [])] }), "settlement-unmatched")).toEqual([]);
    expect(of(data({ settlements: [stl("S1", [ok("A"), ok("B")])] }), "settlement-unmatched")).toEqual([]);
  });

  it("one unmatched row: a warning for the first active finance user, due today, linking to Store money", () => {
    const [i, ...rest] = of(data({ settlements: [stl("STL-000009", [ok("A"), um("X-1", "No order or till session has this ref.")])] }), "settlement-unmatched");
    expect(rest).toEqual([]);
    expect(i).toMatchObject({ ownerId: fin.id, recordHref: "/money/store-money", severity: "warning", dueAt: TODAY, ref: "X-1", detail: "No order or till session has this ref." });
    expect(i!.title).toContain("STL-000009");
    expect(i!.actions).toEqual([expect.objectContaining({ href: "/money/store-money" })]);
    expect(i!.body).toContain("No order or till session has this ref.");
  });

  it("no reason: the detail says Unmatched and the body ends cleanly", () => {
    const [i] = of(data({ settlements: [stl("S1", [um("X")])] }), "settlement-unmatched");
    expect(i!.detail).toBe("Unmatched");
    expect(i!.body).toMatch(/matches it\.$/);
    expect(i!.body).not.toMatch(/undefined/);
  });

  it("one item per unmatched row across settlements, with unique ids", () => {
    const items = of(data({ settlements: [stl("S1", [um("A"), um("B")]), stl("S2", [um("C")])] }), "settlement-unmatched");
    expect(items.map((i) => i.ref)).toEqual(["A", "B", "C"]);
    expect(new Set(items.map((i) => i.id)).size).toBe(3);
  });

  it("the same unknown ref unmatched in two files is two items with different ids", () => {
    const items = of(data({ settlements: [stl("S1", [um("A")]), stl("S2", [um("A")])] }), "settlement-unmatched");
    expect(items).toHaveLength(2);
    expect(items[0]!.id).not.toBe(items[1]!.id);
  });

  it("the same ref unmatched twice in one file is still one item per row, with unique ids", () => {
    const items = of(data({ settlements: [stl("S1", [um("A", "first"), um("A", "This ref appears more than once in the file.")])] }), "settlement-unmatched");
    expect(items).toHaveLength(2);
    expect(new Set(items.map((i) => i.id)).size).toBe(2);
  });

  it("gone once the ref is matched in any settlement, earlier or later; refs match exactly (case and spaces count)", () => {
    expect(of(data({ settlements: [stl("S1", [um("A")]), stl("S2", [ok("A")])] }), "settlement-unmatched")).toEqual([]);
    expect(of(data({ settlements: [stl("S1", [ok("A")]), stl("S2", [um("A")])] }), "settlement-unmatched")).toEqual([]);
    expect(of(data({ settlements: [stl("S1", [um("A"), ok("a"), ok(" A")])] }), "settlement-unmatched").map((i) => i.ref)).toEqual(["A"]);
  });

  it("owner: an inactive first finance user is skipped; no finance falls to the founder; nobody gives an empty owner", () => {
    const s = [stl("S1", [um("A")])];
    expect(of(data({ users: [founder, off(fin), fin2], settlements: s }), "settlement-unmatched")[0]!.ownerId).toBe(fin2.id);
    expect(of(data({ users: [founder, designer], settlements: s }), "settlement-unmatched")[0]!.ownerId).toBe(founder.id);
    expect(of(data({ users: [designer], settlements: s }), "settlement-unmatched")[0]!.ownerId).toBe("");
  });

  it("finance gets it in their own list; a designer does not", () => {
    const all = moneyItems(data({ users: [founder, fin, designer], settlements: [stl("S1", [um("A")])] }), TODAY);
    expect(itemsFor(all, fin).map((i) => i.kind)).toContain("settlement-unmatched");
    expect(itemsFor(all, designer).map((i) => i.kind)).not.toContain("settlement-unmatched");
  });
});
