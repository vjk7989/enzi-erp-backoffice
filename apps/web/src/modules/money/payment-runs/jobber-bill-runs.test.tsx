import { fireEvent, render, screen } from "@testing-library/react";

import type { Ctx } from "@enzi/domain/procurement/requisition";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import fx from "@/src/data/seed/fx.json";

import { invoiceRepo } from "../../buying/invoices/data";
import { approveBill, jobberBillRepo } from "../../buying/jobber-bills/data";
import { JobberBillsPage } from "../../buying/jobber-bills/jobber-bills-page";
import { supplierRepo } from "../../buying/suppliers/data";
import { tdsAtApproval } from "../../buying/tds";
import { journalRepo } from "../data";
import { Payables } from "../payables/page";
import { postNewEvents } from "../posting";
import { RunList } from "./list";
import { approveRunNow, bankListNow, createRun, markPaidNow, runRepo, toPayableJobberBill } from "./data";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/payables"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));

const FARAH = { id: "usr-farah", name: "Farah Khan", role: "finance" } as Ctx["user"];
const SUJITH = { id: "usr-sujith", name: "Sujith", role: "founder" } as Ctx["user"];
const ctx = (user: Ctx["user"]): Ctx => ({ user, at: "2026-12-22T04:30:00.000Z" });

/** An approved Threadline bill of ₹42,000, over the 194C one-bill limit, so ₹800 is deducted. */
const approvedBill = async () => {
  const bill = await jobberBillRepo.create({
    number: "JB-000001",
    supplierId: "sup-threadline",
    companyId: "co-in",
    supplierRef: "TE-1",
    billDate: "2026-12-01",
    taxPct: 5,
    lines: [{ orderId: "o1", orderNumber: "MO-1", jobId: "j1", challan: "JWC-1", stage: "Embroidery", qty: 100, rate: 400 }],
    status: "recorded",
    history: [],
  });
  const r = await approveBill(bill.id, ctx(FARAH));
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};
const approveInvoice = async () => invoiceRepo.update("inv-000007", { status: "approved", tds: await tdsAtApproval("invoice", "inv-000007") });

const run = async (items: { supplierId: string; invoiceIds: string[] }[]) => {
  const made = await createRun({ companyId: "co-sg", currency: "INR", payDate: "2026-12-22", items: items.map((i) => ({ ...i, creditNoteIds: [] })) }, ctx(FARAH));
  if (!made.ok) throw new Error(made.error);
  expect(await approveRunNow(made.id, ctx(SUJITH))).toEqual({ ok: true });
  const list = await bankListNow(made.id, ctx(FARAH));
  if (!list.ok) throw new Error(list.error);
  return { id: made.id, csv: list.csv };
};
const pay = (id: string) => markPaidNow(id, "2026-12-22", fx, ctx(SUJITH));
const journals = async () => (await journalRepo.list({ pageSize: 10_000 })).items;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(SESSION_KEY, "usr-farah");
});

describe("jobber bills in payment runs", () => {
  it("is due by the supplier's terms, net of TDS", async () => {
    const bill = await approvedBill();
    const supplier = (await supplierRepo.get("sup-threadline"))!;
    expect(toPayableJobberBill(bill, supplier)).toMatchObject({ poId: "", dueDate: "2026-12-31", status: "approved", currency: "INR", grossMinor: 4_200_000, tdsMinor: 80_000, totalMinor: 4_120_000 });
    // A micro enterprise with longer terms is still paid within 45 days.
    expect(toPayableJobberBill(bill, { ...supplier, paymentTerms: "Net 90 days" }).dueDate).toBe("2027-01-15");
  });

  it("refuses a bill that is not posted and writes nothing", async () => {
    const bill = await approvedBill();
    const { id } = await run([{ supplierId: "sup-threadline", invoiceIds: [bill.id] }]);
    expect(await pay(id)).toEqual({ ok: false, error: "Post the jobber bill first (Money › Overview → Post new events): JB-000001 has no payable in the books." });
    expect((await runRepo.get(id))?.status).toBe("file-generated");
    expect((await jobberBillRepo.get(bill.id))?.paidIn).toBeUndefined();
    expect(await journals()).not.toEqual(expect.arrayContaining([expect.objectContaining({ source: expect.objectContaining({ type: "payment" }) })]));
  });

  it("pays a bill and an invoice with TDS at the booked net, one bank line per supplier", async () => {
    const bill = await approvedBill();
    // The invoice is approved first: a later invoice would catch up TDS on the untaxed Kavya bill.
    await approveInvoice();
    const kavya = await jobberBillRepo.create({ ...bill, number: "JB-000002", supplierId: "sup-kavya", tds: undefined });
    await postNewEvents(ctx(FARAH));
    const before = new Set((await journals()).map((j) => j.id));
    const owedOnInvoice = (await journals()).find((j) => j.companyId === "co-sg" && j.source !== "manual" && j.source.id === "inv-000007")!;
    expect(owedOnInvoice.lines.find((l) => l.account === "2000")?.fx?.amount).toBe(25_956_000);

    const { id, csv } = await run([
      { supplierId: "sup-threadline", invoiceIds: [bill.id] },
      { supplierId: "sup-kavya", invoiceIds: ["inv-000007", kavya.id] },
    ]);
    const items = (await runRepo.get(id))!.items;
    expect(items.map((i) => i.amountMinor)).toEqual([4_120_000, 25_956_000 + 4_200_000]);
    expect(csv.trim().split("\n")).toHaveLength(3);
    expect(await pay(id)).toEqual({ ok: true });

    const paidBill = (await jobberBillRepo.get(bill.id))!;
    expect(paidBill).toMatchObject({ status: "approved", paidIn: id });
    expect(paidBill.history.at(-1)?.text).toBe(`Paid in ${id}.`);
    const lines = (await journals()).filter((j) => !before.has(j.id)).flatMap((j) => j.lines);
    expect(lines.filter((l) => l.account === "2000").map((l) => l.fx?.amount)).toEqual([4_120_000, 25_956_000 + 4_200_000]);
    // Exchange loss is only the SGD rate moving (62.2 and 62.4 when booked, 62 when paid) on the net amounts:
    // 41,200 gives 214, and 2,59,560 + 42,000 gives 2,901. TDS adds nothing.
    expect(lines.filter((l) => l.account === "4900" || l.account === "6900").map((l) => [l.account, l.debit])).toEqual([["6900", 214], ["6900", 2901]]);

    const again = await createRun({ companyId: "co-sg", currency: "INR", payDate: "2026-12-22", items: [{ supplierId: "sup-threadline", invoiceIds: [bill.id], creditNoteIds: [] }] }, ctx(FARAH));
    expect(again).toMatchObject({ ok: false });
  });

  it("shows an approved bill in Payments due, but not a recorded one", async () => {
    const bill = await approvedBill();
    await jobberBillRepo.create({ ...bill, number: "JB-000002", status: "recorded", tds: undefined });
    render(
      <AppProviders>
        <Payables />
      </AppProviders>,
    );
    expect(await screen.findByRole("cell", { name: "₹42,000.00 less TDS ₹800.00 = ₹41,200.00" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "JB-000001" })).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "JB-000002" })).not.toBeInTheDocument();
  });

  it("names a bill and an invoice for what they are in the make dialog", async () => {
    await approvedBill();
    await approveInvoice();
    render(
      <AppProviders>
        <RunList />
      </AppProviders>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Make a payment run/ }));
    expect(await screen.findByRole("checkbox", { name: /^Jobber bill JB-000001 · due .* less TDS / })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /^Invoice INV-000007 · due / })).toBeInTheDocument();
  });

  it("shows TDS and Paid on the jobber bills page", async () => {
    const bill = await approvedBill();
    await jobberBillRepo.update(bill.id, { paidIn: "PMT-SG-0005" });
    render(
      <AppProviders>
        <JobberBillsPage />
      </AppProviders>,
    );
    expect(await screen.findByText("Paid")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "₹800.00" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve JB-000001" })).not.toBeInTheDocument();
  });
});
