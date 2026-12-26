// E20.7 edges: jobber bills as payables (R8 due date, B1 no paid status, B5 zero-owed), in runs, paid once, and on the jobber bills page.
import { formatDate } from "@enzi/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import PaymentRunsRoute from "@/app/(console)/money/payment-runs/page";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import fx from "@/src/data/seed/fx.json";

import { formatMinor } from "@enzi/domain/finance/money";
import type { JobberBill } from "@enzi/domain/procurement/jobber-bill";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { invoiceRepo } from "../../buying/invoices/data";
import { approveBill, jobberBillRepo } from "../../buying/jobber-bills/data";
import { JobberBillsPage } from "../../buying/jobber-bills/jobber-bills-page";
import { returnRepo } from "../../buying/returns/data";
import { supplierRepo } from "../../buying/suppliers/data";
import { tdsAtApproval } from "../../buying/tds";
import { journalRepo } from "../data";
import { Payables } from "../payables/page";
import { postNewEvents } from "../posting";
import { approveRunNow, bankListNow, createRun, markPaidNow, runRepo, toPayableJobberBill, toPayableNote } from "./data";
import { RunDetail } from "./detail";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/payment-runs"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));

const FARAH = { id: "usr-farah", name: "Farah Khan", role: "finance" } as Ctx["user"];
const SUJITH = { id: "usr-sujith", name: "Sujith", role: "founder" } as Ctx["user"];
const ctx = (user: Ctx["user"]): Ctx => ({ user, at: "2026-12-22T04:30:00.000Z" });
const ALL = { pageSize: 10_000 } as const;
const SENTENCE = "₹42,000.00 less TDS ₹800.00 = ₹41,200.00";

type BillInput = Omit<JobberBill, "id" | "createdAt" | "updatedAt">;
const billInput = (over: Partial<BillInput> = {}): BillInput => ({
  number: "JB-000001",
  supplierId: "sup-threadline",
  companyId: "co-in",
  supplierRef: "TE-1",
  billDate: "2026-12-01",
  taxPct: 5,
  lines: [{ orderId: "o1", orderNumber: "MO-1", jobId: "j1", challan: "JWC-1", stage: "Embroidery", qty: 100, rate: 400 }],
  status: "recorded",
  history: [],
  ...over,
});
/** A recorded bill approved through the app, so TDS is frozen as at approval (₹42,000 → ₹800 under 194C). */
const approved = async (over: Partial<BillInput> = {}) => {
  const bill = await jobberBillRepo.create(billInput(over));
  const r = await approveBill(bill.id, ctx(FARAH));
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};
const threadline = async () => (await supplierRepo.get("sup-threadline"))!;
const dueOf = async (over: Partial<BillInput>, supplier: Record<string, unknown>) =>
  toPayableJobberBill({ ...billInput(over), id: "b", createdAt: "", updatedAt: "" } as JobberBill, { ...(await threadline()), ...supplier } as never).dueDate;

const make = (items: { supplierId: string; invoiceIds: string[]; creditNoteIds?: string[] }[]) =>
  createRun({ companyId: "co-sg", currency: "INR", payDate: "2026-12-22", items: items.map((i) => ({ creditNoteIds: [], ...i })) }, ctx(FARAH));
/** A run through approval and bank list, ready to be marked paid. */
const ready = async (items: Parameters<typeof make>[0]) => {
  const made = await make(items);
  if (!made.ok) throw new Error(made.error);
  expect(await approveRunNow(made.id, ctx(SUJITH))).toEqual({ ok: true });
  const list = await bankListNow(made.id, ctx(FARAH));
  if (!list.ok) throw new Error(list.error);
  return { id: made.id, csv: list.csv };
};
const pay = (id: string) => markPaidNow(id, "2026-12-22", fx, ctx(SUJITH));
const journalNumbers = async () => (await journalRepo.list(ALL)).items.map((j) => j.number).sort();
const as = (user: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, user);
  return render(ui, { wrapper: AppProviders });
};
const rowWith = (text: string) => screen.getAllByRole("row").find((r) => r.querySelector("td") && r.textContent?.includes(text))!;
const cellsOf = (row: HTMLElement) => [...row.querySelectorAll("td")].map((c) => c.textContent?.trim() ?? "");
/** The column headers of the table that holds `row` (the jobber bills page has two tables). */
const headersOf = (row: HTMLElement) => within(row.closest("table")!).getAllByRole("columnheader").map((h) => h.textContent?.trim());

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(SESSION_KEY, "usr-farah");
});

describe("R8 due date", () => {
  it("terms with no 'Net N' and no MSME status fall back to 30 days", async () => {
    expect(await dueOf({}, { msme: undefined, paymentTerms: "LC at sight" })).toBe("2026-12-31");
    expect(await dueOf({}, { msme: "medium", paymentTerms: "" })).toBe("2026-12-31");
  });

  it("a micro or small supplier is capped by msmePayBy; a medium one is not", async () => {
    expect(await dueOf({}, { msme: "micro", paymentTerms: "Net 90 days" })).toBe("2027-01-15");
    expect(await dueOf({}, { msme: "small", paymentTerms: "Net 46 days" })).toBe("2027-01-15");
    // On the limit: terms and cap agree.
    expect(await dueOf({}, { msme: "micro", paymentTerms: "Net 45 days" })).toBe("2027-01-15");
    // Under the limit: the terms win.
    expect(await dueOf({}, { msme: "micro", paymentTerms: "Net 44 days" })).toBe("2027-01-14");
    expect(await dueOf({}, { msme: "medium", paymentTerms: "Net 90 days" })).toBe("2027-03-01");
    // A micro supplier with no "Net N" terms: msmePayBy gives 15 days, under the 30-day default.
    expect(await dueOf({}, { msme: "micro", paymentTerms: "LC at sight" })).toBe("2026-12-16");
  });

  it("rolls over month and year ends, and counts 29 February in a leap year", async () => {
    expect(await dueOf({ billDate: "2026-01-31" }, { msme: undefined, paymentTerms: "Net 30 days" })).toBe("2026-03-02");
    expect(await dueOf({ billDate: "2026-12-31" }, { msme: "micro", paymentTerms: "Net 60 days" })).toBe("2027-02-14");
    expect(await dueOf({ billDate: "2028-02-14" }, { msme: "micro", paymentTerms: "Advance" })).toBe("2028-02-29");
  });
});

describe("what can enter a run", () => {
  it("a bill whose TDS is capped at its whole value owes 0 (B5): kept out of Payments due, refused in a run, still approved", async () => {
    const bill = await approved();
    await jobberBillRepo.update(bill.id, { tds: { ...bill.tds!, amount: 42_000 } });
    const capped = (await jobberBillRepo.get(bill.id))!;
    expect(toPayableJobberBill(capped, await threadline())).toMatchObject({ status: "approved", totalMinor: 0, tdsMinor: 4_200_000 });
    expect(await make([{ supplierId: "sup-threadline", invoiceIds: [bill.id] }])).toEqual({ ok: false, error: "Threadline Embroidery Tiruppur nets to 0.00 INR; nothing to pay." });
    expect((await runRepo.list(ALL)).items.filter((r) => r.items.some((i) => i.invoiceIds.includes(bill.id)))).toEqual([]);
    as("usr-farah", <Payables />);
    expect(await screen.findByRole("cell", { name: "INV-000004" })).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "JB-000001" })).not.toBeInTheDocument();
  });

  it("a recorded bill is refused in a run as not approved", async () => {
    const bill = await jobberBillRepo.create(billInput({ number: "JB-000002" }));
    expect(await make([{ supplierId: "sup-threadline", invoiceIds: [bill.id] }])).toEqual({ ok: false, error: "Invoice JB-000002 is not approved." });
  });
});

describe("paying a bill", () => {
  it("an unposted bill mixed with a posted invoice is refused whole: nothing written, the invoice still approved", async () => {
    await invoiceRepo.update("inv-000007", { status: "approved", tds: await tdsAtApproval("invoice", "inv-000007") });
    await postNewEvents(ctx(FARAH));
    // Created after posting, so it has no payable in the books.
    const bill = await jobberBillRepo.create(billInput({ supplierId: "sup-kavya", status: "approved" }));
    const { id } = await ready([{ supplierId: "sup-kavya", invoiceIds: ["inv-000007", bill.id] }]);
    const before = { journals: await journalNumbers(), history: (await runRepo.get(id))!.history.length };

    expect(await pay(id)).toEqual({ ok: false, error: "Post the jobber bill first (Money › Overview → Post new events): JB-000001 has no payable in the books." });
    expect((await invoiceRepo.get("inv-000007"))?.status).toBe("approved");
    expect((await jobberBillRepo.get(bill.id))).toMatchObject({ status: "approved", history: [] });
    expect((await jobberBillRepo.get(bill.id))?.paidIn).toBeUndefined();
    expect((await runRepo.get(id))).toMatchObject({ status: "file-generated" });
    expect((await runRepo.get(id))!.history).toHaveLength(before.history);
    expect(await journalNumbers()).toEqual(before.journals);
  });

  it("marking the run paid twice: the second is refused and nothing doubles", async () => {
    const bill = await approved();
    await postNewEvents(ctx(FARAH));
    const { id } = await ready([{ supplierId: "sup-threadline", invoiceIds: [bill.id] }]);
    expect(await pay(id)).toEqual({ ok: true });
    const after = { journals: await journalNumbers(), bill: await jobberBillRepo.get(bill.id) };

    expect(await pay(id)).toMatchObject({ ok: false });
    expect(await journalNumbers()).toEqual(after.journals);
    expect(await jobberBillRepo.get(bill.id)).toEqual(after.bill);
    // And it cannot be put in a new run.
    expect(await make([{ supplierId: "sup-threadline", invoiceIds: [bill.id] }])).toMatchObject({ ok: false });
  });

  it("a paid bill keeps status approved (B1) with paidIn the run number and the history line; posting again adds nothing", async () => {
    const bill = await approved();
    await postNewEvents(ctx(FARAH));
    const { id } = await ready([{ supplierId: "sup-threadline", invoiceIds: [bill.id] }]);
    expect(await pay(id)).toEqual({ ok: true });

    const paid = (await jobberBillRepo.get(bill.id))!;
    const run = (await runRepo.get(id))!;
    expect(run.number).toMatch(/^PMT-SG-\d{4}$/);
    expect(paid).toMatchObject({ status: "approved", paidIn: run.number });
    expect(paid.history.at(-1)).toMatchObject({ by: "Sujith", text: `Paid in ${run.number}.` });
    expect(toPayableJobberBill(paid, await threadline()).status).toBe("paid");

    const journals = await journalNumbers();
    expect(await postNewEvents(ctx(FARAH))).toMatchObject({ posted: 0 });
    expect(await journalNumbers()).toEqual(journals);
  });

  it("a paid bill is out of Payments due and the make-run choices, yet still named in its run's detail", async () => {
    const bill = await approved();
    await postNewEvents(ctx(FARAH));
    const { id } = await ready([{ supplierId: "sup-threadline", invoiceIds: [bill.id] }]);
    expect(await pay(id)).toEqual({ ok: true });

    const due = as("usr-farah", <Payables />);
    expect(await screen.findByRole("cell", { name: "INV-000004" })).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "JB-000001" })).not.toBeInTheDocument();
    due.unmount();

    const list = as("usr-farah", <PaymentRunsRoute />);
    fireEvent.click(await screen.findByRole("button", { name: "Make a payment run" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("checkbox", { name: /Invoice INV-000004/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole("checkbox", { name: /JB-000001/ })).not.toBeInTheDocument();
    list.unmount();

    as("usr-farah", <RunDetail id={id} />);
    expect(await screen.findByText(`JB-000001: ${SENTENCE}`)).toBeInTheDocument();
    expect(rowWith("JB-000001")).toBeDefined();
  });

  it("a bill-only run for a supplier with a debit note applied to the bill: the note comes off, then both settle", async () => {
    const bill = await approved();
    const dn = (await returnRepo.get("ret-dn-1"))!;
    await returnRepo.update("ret-dn-1", { supplierId: "sup-threadline", status: "acknowledged", appliedTo: bill.id, lines: dn.lines.map((l) => ({ ...l, qty: 20 })) });
    const noteMinor = toPayableNote((await returnRepo.get("ret-dn-1"))!).totalMinor;
    expect(noteMinor).toBe(651_000);
    await postNewEvents(ctx(FARAH));

    const { id, csv } = await ready([{ supplierId: "sup-threadline", invoiceIds: [bill.id] }]);
    expect((await runRepo.get(id))!.items).toEqual([expect.objectContaining({ invoiceIds: [bill.id], creditNoteIds: ["ret-dn-1"], amountMinor: 4_120_000 - noteMinor })]);
    expect(csv).toContain(formatMinor(4_120_000 - noteMinor, "INR"));
    expect(await pay(id)).toEqual({ ok: true });
    expect((await jobberBillRepo.get(bill.id))?.paidIn).toBe(id);
    expect((await returnRepo.get("ret-dn-1"))?.status).toBe("settled");
  });

  it("an invoice and a bill of one supplier make one item; the bank list has one line for it, at the net", async () => {
    await invoiceRepo.update("inv-000007", { status: "approved", tds: await tdsAtApproval("invoice", "inv-000007") });
    const bill = await approved({ supplierId: "sup-kavya" });
    const billNet = toPayableJobberBill(bill, (await supplierRepo.get("sup-kavya"))!).totalMinor;
    const { id, csv } = await ready([
      { supplierId: "sup-kavya", invoiceIds: ["inv-000007", bill.id] },
      { supplierId: "sup-packcraft", invoiceIds: ["inv-000004"] },
    ]);
    const items = (await runRepo.get(id))!.items;
    expect(items.map((i) => i.supplierId)).toEqual(["sup-kavya", "sup-packcraft"]);
    expect(items[0]).toMatchObject({ invoiceIds: ["inv-000007", bill.id], amountMinor: 25_956_000 + billNet });
    const rows = csv.trim().split(/\r?\n/);
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.startsWith("Kavya Apparels Tiruppur,"))).toHaveLength(1);
    expect(rows.find((r) => r.startsWith("Kavya"))).toContain(`,${formatMinor(25_956_000 + billNet, "INR")},INR,`);
  });
});

describe("jobber bills page", () => {
  it("the TDS cell is blank for a bill with no TDS, and a recorded bill still reads Recorded", async () => {
    await jobberBillRepo.create(billInput({ number: "JB-000003" }));
    as("usr-farah", <JobberBillsPage />);
    expect(await screen.findByRole("cell", { name: "JB-000003" })).toBeInTheDocument();
    const row = rowWith("JB-000003");
    const tdsCol = headersOf(row).indexOf("TDS");
    expect(tdsCol).toBeGreaterThan(-1);
    const cells = cellsOf(row);
    expect(cells[tdsCol]).toBe("");
    expect(cells).toContain("Recorded");
    expect(cells).not.toContain("Paid");
  });

  it("an approved, unpaid bill shows its TDS and Approved, not Paid", async () => {
    await approved();
    as("usr-farah", <JobberBillsPage />);
    expect(await screen.findByRole("cell", { name: "JB-000001" })).toBeInTheDocument();
    const row = rowWith("JB-000001");
    const cells = cellsOf(row);
    expect(cells[headersOf(row).indexOf("TDS")]).toBe("₹800.00");
    expect(cells).toContain("Approved");
    expect(cells).not.toContain("Paid");
  });
});

// E38.4 AC 1: the make dialog names each kind, with and without TDS.
describe("the make dialog", () => {
  const openDialog = async () => {
    as("usr-farah", <PaymentRunsRoute />);
    fireEvent.click(await screen.findByRole("button", { name: "Make a payment run" }));
    return within(await screen.findByRole("dialog"));
  };

  it("names bills and invoices correctly, each with and without TDS", async () => {
    await invoiceRepo.update("inv-000007", { status: "approved", tds: await tdsAtApproval("invoice", "inv-000007") });
    await approved();
    // Approved with no TDS: 100 × ₹100 + 5% = ₹10,500.
    await jobberBillRepo.create(billInput({ number: "JB-000002", status: "approved", lines: [{ ...billInput().lines[0], rate: 100 }] }));
    const dialog = await openDialog();
    expect(await dialog.findByRole("checkbox", { name: `Jobber bill JB-000001 · due ${formatDate("2026-12-31")} · ${SENTENCE}` })).toBeInTheDocument();
    expect(dialog.getByRole("checkbox", { name: `Jobber bill JB-000002 · due ${formatDate("2026-12-31")} · ${formatMinor(1_050_000, "INR")} INR` })).toBeInTheDocument();
    expect(dialog.getByRole("checkbox", { name: /^Invoice INV-000007 · due .* · ₹2,64,600\.00 less TDS ₹5,040\.00 = ₹2,59,560\.00$/ })).toBeInTheDocument();
    expect(dialog.getByRole("checkbox", { name: /^Invoice INV-000004 · due 31 Dec.* · (?!.*less TDS)/ })).toBeInTheDocument();
    expect(dialog.queryByRole("checkbox", { name: /Invoice JB-|Jobber bill INV-/ })).not.toBeInTheDocument();
  });

  it("ticking a bill with TDS saves a draft run that holds it at the net", async () => {
    const bill = await approved();
    const dialog = await openDialog();
    fireEvent.click(await dialog.findByRole("checkbox", { name: /^Jobber bill JB-000001 / }));
    fireEvent.click(dialog.getByRole("button", { name: "Save as draft" }));
    const held = async () => (await runRepo.list(ALL)).items.filter((r) => r.items.some((i) => i.invoiceIds.includes(bill.id)));
    await waitFor(async () => expect(await held()).toHaveLength(1));
    expect((await held())[0]).toMatchObject({ status: "draft", items: [{ supplierId: "sup-threadline", invoiceIds: [bill.id], amountMinor: 4_120_000 }] });
  });
});
