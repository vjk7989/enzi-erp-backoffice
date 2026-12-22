import { trialBalance, type Journal } from "@enzi/domain/finance/journal";
import type { Tds } from "@enzi/domain/finance/tds";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { invoiceRepo } from "../buying/invoices/data";
import { jobberBillRepo } from "../buying/jobber-bills/data";
import { tdsAtApproval } from "../buying/tds";
import { journalRepo } from "./data";
import { loadPostingData, pendingPostings, postNewEvents } from "./posting";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-22T04:30:00.000Z" };

const approveInvoice = async () => {
  const tds = await tdsAtApproval("invoice", "inv-000007");
  await invoiceRepo.update("inv-000007", { status: "approved", tds });
  return tds!;
};

/** A ₹50,000 job-work bill (5 % GST) with ₹1,000 TDS frozen on it; its line points at no production order. */
const BILL_TDS = 1000;
const addJobberBill = (id = "jb-edge", billDate = "2026-11-28") =>
  jobberBillRepo.createWithId(id, {
    number: `JB-${id}`,
    supplierId: "sup-kavya",
    companyId: "co-in",
    supplierRef: "KV-1",
    billDate,
    taxPct: 5,
    lines: [{ orderId: "pro-none", orderNumber: "PRO-NONE", jobId: "job-1", challan: "CH-1", stage: "stitching", qty: 100, rate: 500 }],
    status: "approved",
    history: [],
    tds: { section: "194C", pct: 2, base: 50000, taxedBase: 50000, amount: BILL_TDS, caughtUp: [], deductedOn: "2026-12-22", note: "194C at 2 %: ₹50,000 is over ₹30,000 in one bill." } satisfies Tds,
  });

const all = async (): Promise<Journal[]> => (await journalRepo.list({ pageSize: 10_000 })).items;
const of = (js: Journal[], id: string) => js.filter((j) => j.source !== "manual" && j.source.id === id);
const sum = (j: Journal, side: "debit" | "credit") => j.lines.reduce((s, l) => s + l[side], 0);

beforeEach(() => localStorage.clear());

describe("the runner with TDS documents (edges)", () => {
  it("posts an invoice and a jobber bill with TDS once each; every journal balances; a second run posts nothing", async () => {
    await approveInvoice();
    await addJobberBill();
    const first = await postNewEvents(finance);
    expect(first.exceptions.filter((e) => e.sourceId === "inv-000007" || e.sourceId === "jb-edge")).toEqual([]);
    const js = await all();
    const ours = [...of(js, "inv-000007"), ...of(js, "jb-edge")];
    expect(ours.map((j) => (j.source === "manual" ? "" : j.source.key)).sort()).toEqual([
      "jobber-bill:jb-edge:in",
      "jobber-bill:jb-edge:sg",
      "supplier-invoice:inv-000007:in",
      "supplier-invoice:inv-000007:sg",
    ]);
    for (const j of ours) expect(sum(j, "debit")).toBe(sum(j, "credit"));

    const second = await postNewEvents(finance);
    expect(second.posted).toBe(0);
    expect(await all()).toHaveLength(js.length);
  });

  it("splits the jobber bill: Dr 1330, Cr 2170 the TDS, Cr 2500 the rest, SG fx on the net", async () => {
    await addJobberBill();
    await postNewEvents(finance);
    const js = of(await all(), "jb-edge");
    const ind = js.find((j) => j.companyId === "co-in")!;
    const sgp = js.find((j) => j.companyId === "co-sg")!;
    // ₹50,000 + ₹2,500 GST = ₹52,500; ₹1,000 kept back.
    expect(ind.lines.find((l) => l.account === "1330")!.debit).toBe(5000000);
    expect(ind.lines.find((l) => l.account === "2170")!.credit).toBe(100000);
    expect(ind.lines.find((l) => l.account === "2500")!.credit).toBe(5150000);
    expect(sgp.lines.find((l) => l.account === "2000")!.fx).toEqual({ currency: "INR", amount: 5150000 });
  });

  it("the IN trial balance shows 2170 equal to the sum of posted TDS", async () => {
    const invTds = await approveInvoice();
    await addJobberBill();
    await postNewEvents(finance);
    const rows = trialBalance(await all(), { companyId: "co-in", from: "2026-04-01", to: "2027-03-31" });
    const row = rows.find((r) => r.code === "2170")!;
    expect(row.closing).toBe((invTds.amount + BILL_TDS) * 100);
    expect(row.debit).toBe(0);
    // Singapore never carries TDS.
    expect(trialBalance(await all(), { companyId: "co-sg", from: "2026-04-01", to: "2027-03-31" }).find((r) => r.code === "2170")).toBeUndefined();
  });

  it("a closed month makes both TDS documents exceptions, with no partial IN or SG draft", async () => {
    await postNewEvents(finance);
    await approveInvoice();
    await addJobberBill();
    const data = await loadPostingData();
    const periods = data.periods.map((p) => (p.id === "co-in-2026-08" ? { ...p, status: "closed" as const } : p));
    const pending = pendingPostings({ ...data, periods });
    for (const id of ["inv-000007", "jb-edge"]) {
      expect(pending.exceptions.find((e) => e.sourceId === id)?.reason).toBe("co-in-2026-08 is closed; nothing can be posted on 2026-11-28.");
      expect(pending.drafts.filter((d) => d.source.id === id)).toEqual([]);
    }
  });
});
