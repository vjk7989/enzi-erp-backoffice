import invoicesSeed from "@/src/data/seed/buying/invoices.json";
import posSeed from "@/src/data/seed/buying/purchase-orders.json";
import runsSeed from "@/src/data/seed/money/payment-runs.json";
import suppliers from "@/src/data/seed/suppliers.json";
import { toPayableInvoice } from "../money/payment-runs/data";
import { loadPostingData, pendingPostings } from "../money/posting";
import type { Person } from "./engine";
import { moneyItems } from "./money-items";

const users = [
  { id: "usr-f", role: "founder", name: "F" },
  { id: "usr-fin", role: "finance", name: "Fin" },
  { id: "usr-fin2", role: "finance", name: "Fin2" },
] as Person[];
const base = { pos: [], users, supplierName: (id: string) => id };
const TODAY = "2026-12-15";
const run = (over: object) => ({ id: "r1", number: "PMT-SG-0009", currency: "SGD", payDate: TODAY, status: "draft", items: [], madeBy: { id: "usr-f", name: "F" }, history: [], ...over });

describe("moneyItems", () => {
  it("a draft run goes to someone other than its maker, never the maker", () => {
    const [i] = moneyItems({ ...base, paymentRuns: [run({})] } as never, TODAY);
    expect(i?.kind).toBe("payment-approval");
    expect(i?.ownerId).toBe("usr-fin");
  });
  it("a paid run gives nothing", () => {
    expect(moneyItems({ ...base, paymentRuns: [run({ status: "paid" })] } as never, TODAY)).toEqual([]);
  });
  const payable = (dueDate: string, id = "inv-1") => ({ id, number: id, supplierId: "s", poId: "p", dueDate, status: "approved", currency: "INR", totalMinor: 100 });
  it("an overdue invoice is finance's, warning at 30 days and critical beyond", () => {
    const d = { ...base, payables: [payable("2026-11-15", "a"), payable("2026-11-14", "b"), payable("2026-12-20", "c")] } as never;
    const items = moneyItems(d, TODAY);
    expect(items.map((i) => [i.id, i.severity, i.ownerId])).toEqual([
      ["payment-overdue-b", "critical", "usr-fin"],
      ["payment-overdue-a", "warning", "usr-fin"],
    ]);
  });
  it("an overdue jobber bill is named as one and links to the jobber bills page", () => {
    const [i] = moneyItems({ ...base, payables: [{ ...payable("2026-12-14", "JB-000001"), poId: "" }] } as never, TODAY);
    expect(i).toMatchObject({ title: "s jobber bill JB-000001 is 1 day overdue", recordHref: "/buying/jobber-bills", actions: [{ label: "Open jobber bills", href: "/buying/jobber-bills" }] });
  });
  it("an invoice already in a run is not overdue", () => {
    const d = { ...base, payables: [payable("2026-11-01")], paymentRuns: [run({ status: "approved", items: [{ invoiceIds: ["inv-1"], creditNoteIds: [] }] })] } as never;
    expect(moneyItems(d, TODAY).filter((i) => i.kind === "payment-overdue")).toEqual([]);
  });
  it("a posting exception links to its href", () => {
    const [i] = moneyItems({ ...base, postingExceptions: [{ sourceType: "receipt", sourceId: "x", label: "Receipt X", reason: "no rate", href: "/buying/receipts/view?id=x" }] } as never, TODAY);
    expect(i).toMatchObject({ kind: "posting-exception", ownerId: "usr-fin", recordHref: "/buying/receipts/view?id=x" });
  });
  it("an unverified bank change goes to other finance users, else the founder, and a verified one to nobody", () => {
    const sup = (bank: object) => [{ id: "s1", name: "S1", bank: { accountName: "a", accountNo: "1", ifsc: "SBIN0000456", ...bank } }];
    const owners = (changedBy: string, extra: object = {}, us: Person[] = users) => moneyItems({ ...base, users: us, suppliers: sup({ changedBy, ...extra }) } as never, TODAY).map((i) => i.ownerId).sort();
    expect(owners("usr-fin")).toEqual(["usr-fin2"]);
    expect(owners("usr-fin", {}, [users[0], users[1]])).toEqual(["usr-f"]);
    expect(owners("usr-f", {}, [users[0], users[1]].filter((u) => u.id !== "usr-fin"))).toEqual([""]);
    expect(owners("usr-x")).toEqual(["usr-fin", "usr-fin2"]);
    expect(owners("usr-fin", { verifiedBy: "usr-f" })).toEqual([]);
  });
});

describe("a late business customer", () => {
  const open = (dueOn: string, openMinor = 2_560_000) => ({ id: "inv-b", number: "MH-B-2627-000001", customerId: "c1", dueOn, openMinor });
  const items = (receivables: object[]) => moneyItems({ ...base, receivables, businesses: [{ id: "c1", name: "Sample Traders" }] } as never, TODAY);

  it("due yesterday is finance's item with the receipt button", () => {
    expect(items([open("2026-12-14")])).toMatchObject([
      { kind: "receivable-overdue", title: "Sample Traders owes ₹25,600.00, 1 day late", ownerId: "usr-fin", severity: "warning", actions: [{ label: "Record a receipt", href: "/money/receivables/new?customer=c1" }] },
    ]);
  });
  it("due today, or with nothing open, shows nothing", () => {
    expect(items([open(TODAY), open("2026-12-01", 0)])).toEqual([]);
  });
});

describe("moneyItems on the seed", () => {
  const seedUsers: Person[] = [
    { id: "usr-sujith", role: "founder", name: "Sujith", status: "active" },
    { id: "usr-farah", role: "finance", name: "Farah", status: "active" },
  ];
  it("yields a posting exception and sup-metro's bank to the founder; no run is waiting and nothing is overdue on 15 Dec", async () => {
    const payables = (invoicesSeed as never as Parameters<typeof toPayableInvoice>[0][]).flatMap((i) => {
      const po = (posSeed as never as (Parameters<typeof toPayableInvoice>[1] & { id: string })[]).find((p) => p.id === i.poId);
      return po ? [toPayableInvoice(i, po)] : [];
    });
    const exceptions = pendingPostings(await loadPostingData()).exceptions;
    const d = { pos: [], users: seedUsers, supplierName: (id: string) => id, paymentRuns: runsSeed, payables, postingExceptions: exceptions, suppliers };
    const of = (k: string, today = TODAY) => moneyItems(d as never, today).filter((i) => i.kind === k);
    expect(of("payment-approval")).toEqual([]);
    expect(of("payment-overdue")).toEqual([]);
    expect(of("posting-exception").length).toBeGreaterThan(0);
    expect(of("bank-unverified").map((i) => [i.recordId, i.ownerId])).toContainEqual(["sup-metro", "usr-sujith"]);
    // inv-000004 falls due on 31 Dec, inv-000005 on 14 Jan.
    expect(of("payment-overdue", "2027-01-20").map((i) => i.recordId)).toEqual(["inv-000004", "inv-000005"]);
    expect(of("payment-overdue", "2027-01-20").map((i) => i.severity)).toEqual(["warning", "warning"]);
  });
  it("a run finance makes becomes an approval item for the founder", () => {
    const made = { ...runsSeed[0], id: "PMT-SG-0005", number: "PMT-SG-0005", status: "draft", madeBy: { id: "usr-farah", name: "Farah Khan" } };
    const items = moneyItems({ pos: [], users: seedUsers, supplierName: (id: string) => id, paymentRuns: [...runsSeed, made] } as never, TODAY);
    expect(items.map((i) => [i.kind, i.ref, i.ownerId])).toEqual([["payment-approval", "PMT-SG-0005", "usr-sujith"]]);
  });
});

describe("unmatched settlement rows", () => {
  const settlements = [
    { id: "STL-000001", rows: [{ ref: "R1", status: "matched" }, { ref: "R2", status: "unmatched", reason: "No order has this ref." }] },
    { id: "STL-000002", rows: [{ ref: "R3", status: "unmatched", reason: "Gross differs." }, { ref: "R1", status: "unmatched", reason: "Already settled." }] },
  ];
  it("gives one finance item per unmatched row naming the number and ref, linking to Store money", () => {
    const items = moneyItems({ ...base, settlements } as never, TODAY).filter((i) => i.kind === "settlement-unmatched");
    expect(items.map((i) => [i.ref, i.ownerId, i.recordHref])).toEqual([
      ["R2", "usr-fin", "/money/store-money"],
      ["R3", "usr-fin", "/money/store-money"],
    ]);
    expect(items[0]?.title).toContain("STL-000001");
    expect(items[0]?.title).toContain("R2");
  });
  it("goes once the row is matched, and with no settlements there is nothing", () => {
    const fixed = [{ id: "STL-000003", rows: [{ ref: "R2", status: "matched" }] }, ...settlements];
    expect(moneyItems({ ...base, settlements: fixed } as never, TODAY).map((i) => i.ref)).toEqual(["R3"]);
    expect(moneyItems({ ...base } as never, TODAY)).toEqual([]);
  });
});
