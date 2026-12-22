// E20.8 edges: the quarterly TDS payable list (R9, AC 1-6). Rows key on tds.deductedOn; a paid bill is approved + paidIn.
import type { Tds } from "@enzi/domain/finance/tds";
import type { JobberBill } from "@enzi/domain/procurement/jobber-bill";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";

import { invoiceRepo } from "../../buying/invoices/data";
import { jobberBillRepo } from "../../buying/jobber-bills/data";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { tdsAtApproval } from "../../buying/tds";
import { TdsList } from "./tds-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const FARAH = "usr-farah";
const TODAY = "2026-12-22T10:00:00+05:30";

const tds = (deductedOn: string, amount: number, over: Partial<Tds> = {}): Tds => ({ section: "194C", pct: 2, base: 41400, taxedBase: 41400, amount, caughtUp: [], deductedOn, note: "", ...over });

type BillOpts = { billDate?: string; supplierId?: string; companyId?: string; paidIn?: string; tds?: Tds | null };
const bill = (number: string, deductedOn: string, amount: number, o: BillOpts = {}) =>
  jobberBillRepo.create({
    number,
    supplierId: o.supplierId ?? "sup-kavya",
    companyId: o.companyId ?? "co-in",
    supplierRef: number,
    billDate: o.billDate ?? deductedOn,
    taxPct: 5,
    lines: [{ orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 690, rate: 60 }],
    status: "approved",
    history: [],
    ...(o.paidIn ? { paidIn: o.paidIn } : {}),
    ...(o.tds === null ? {} : { tds: o.tds ?? tds(deductedOn, amount) }),
  } as Omit<JobberBill, "id" | "createdAt" | "updatedAt">);

const bodyRows = () => screen.queryAllByRole("row").slice(1);
const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);
const docNumbers = () => bodyRows().map((r) => cells(r)[1]);
const pick = async (name: string) => {
  fireEvent.click(screen.getByRole("combobox", { name: "Quarter" }));
  fireEvent.click(await screen.findByRole("option", { name }));
};

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(TODAY));
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

describe("quarter edges (AC 3)", () => {
  it("30 Jun is Q1 and 1 Jul is Q2, each due on the 7th of the next month", async () => {
    await bill("JB-000101", "2026-06-30", 100);
    await bill("JB-000102", "2026-07-01", 200);
    renderAs(<TdsList />, FARAH);
    await screen.findByText("No TDS deducted in Q3 2026-27 (Oct–Dec).");
    await pick("Q1 2026-27 (Apr–Jun)");
    expect(await screen.findByText("1 deduction · ₹100 TDS")).toBeInTheDocument();
    expect(docNumbers()).toEqual(["JB-000101"]);
    expect(cells(bodyRows()[0]!).at(-1)).toBe("07 Jul 2026");
    await pick("Q2 2026-27 (Jul–Sep)");
    expect(await screen.findByText("1 deduction · ₹200 TDS")).toBeInTheDocument();
    expect(docNumbers()).toEqual(["JB-000102"]);
    expect(cells(bodyRows()[0]!).at(-1)).toBe("07 Aug 2026");
  });

  it("31 Mar closes the FY (due 30 Apr) and 1 Apr opens the next FY's Q1 (due 7 May)", async () => {
    await bill("JB-000201", "2027-03-31", 300);
    await bill("JB-000202", "2027-04-01", 400);
    renderAs(<TdsList />, FARAH);
    await screen.findByText("No TDS deducted in Q3 2026-27 (Oct–Dec).");
    await pick("Q4 2026-27 (Jan–Mar)");
    expect(await screen.findByText("1 deduction · ₹300 TDS")).toBeInTheDocument();
    expect(cells(bodyRows()[0]!).at(-1)).toBe("30 Apr 2027");
    await pick("Q1 2027-28 (Apr–Jun)");
    expect(await screen.findByText("1 deduction · ₹400 TDS")).toBeInTheDocument();
    expect(docNumbers()).toEqual(["JB-000202"]);
    expect(cells(bodyRows()[0]!).at(-1)).toBe("07 May 2027");
  });

  it("31 Dec stays in Q3 (due 07 Jan of the next year) and 1 Jan moves to Q4 of the same FY", async () => {
    await bill("JB-000301", "2026-12-31", 500);
    await bill("JB-000302", "2027-01-01", 600);
    renderAs(<TdsList />, FARAH);
    expect(await screen.findByText("1 deduction · ₹500 TDS")).toBeInTheDocument();
    expect(docNumbers()).toEqual(["JB-000301"]);
    expect(cells(bodyRows()[0]!).at(-1)).toBe("07 Jan 2027");
    await pick("Q4 2026-27 (Jan–Mar)");
    expect(await screen.findByText("1 deduction · ₹600 TDS")).toBeInTheDocument();
    expect(cells(bodyRows()[0]!).at(-1)).toBe("07 Feb 2027");
  });

  it("a row keys on tds.deductedOn, not on its bill date", async () => {
    await bill("JB-000401", "2026-10-02", 700, { billDate: "2026-09-30" });
    renderAs(<TdsList />, FARAH);
    expect(await screen.findByText("1 deduction · ₹700 TDS")).toBeInTheDocument();
    expect(docNumbers()).toEqual(["JB-000401"]);
    // Q2 (the bill date's quarter) has no row keyed on deductedOn, so it is not offered.
    fireEvent.click(screen.getByRole("combobox", { name: "Quarter" }));
    expect(await screen.findByRole("option", { name: "Q3 2026-27 (Oct–Dec)" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Q2 2026-27 (Jul–Sep)" })).not.toBeInTheDocument();
  });

  it("the default quarter follows today: 1 Apr 2027 opens on Q1 2027-28", async () => {
    vi.setSystemTime(new Date("2027-04-01T10:00:00+05:30"));
    await bill("JB-000501", "2027-03-31", 800);
    renderAs(<TdsList />, FARAH);
    expect(await screen.findByText("No TDS deducted in Q1 2027-28 (Apr–Jun).")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Quarter" })).toHaveTextContent("Q1 2027-28 (Apr–Jun)");
  });

  it("'All quarters' lists every quarter newest first; with none it says 'any quarter'", async () => {
    renderAs(<TdsList />, FARAH);
    await screen.findByText("No TDS deducted in Q3 2026-27 (Oct–Dec).");
    await pick("All quarters");
    expect(await screen.findByText("No TDS deducted in any quarter.")).toBeInTheDocument();
    cleanup();
    localStorage.clear();
    await bill("JB-000601", "2026-06-30", 10);
    await bill("JB-000602", "2027-01-01", 20);
    await bill("JB-000603", "2026-12-01", 30);
    renderAs(<TdsList />, FARAH);
    await screen.findByText("1 deduction · ₹30 TDS");
    await pick("All quarters");
    expect(await screen.findByText("3 deductions · ₹60 TDS")).toBeInTheDocument();
    expect(docNumbers()).toEqual(["JB-000602", "JB-000603", "JB-000601"]);
  });

  it("the Quarter options run newest quarter first (Q4 before Q3 of the same FY)", async () => {
    await bill("JB-000701", "2027-01-05", 10);
    await bill("JB-000702", "2026-08-05", 20);
    renderAs(<TdsList />, FARAH);
    await screen.findByText("No TDS deducted in Q3 2026-27 (Oct–Dec).");
    fireEvent.click(screen.getByRole("combobox", { name: "Quarter" }));
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toEqual(["All quarters", "Q4 2026-27 (Jan–Mar)", "Q3 2026-27 (Oct–Dec)", "Q2 2026-27 (Jul–Sep)"]);
  });
});

describe("which documents are listed (AC 2, 3)", () => {
  it("leaves out an amount-0 document and a document with no tds, keeps a paid (paidIn) bill", async () => {
    await bill("JB-000801", "2026-12-10", 0);
    await bill("JB-000802", "2026-12-11", 0, { tds: null });
    await bill("JB-000803", "2026-12-12", 900, { paidIn: "PR-000001" });
    renderAs(<TdsList />, FARAH);
    expect(await screen.findByText("1 deduction · ₹900 TDS")).toBeInTheDocument();
    expect(docNumbers()).toEqual(["JB-000803"]);
    await pick("All quarters");
    expect(await screen.findByText("1 deduction · ₹900 TDS")).toBeInTheDocument();
    expect(screen.queryByText("JB-000801")).not.toBeInTheDocument();
    expect(screen.queryByText("JB-000802")).not.toBeInTheDocument();
  });

  it("a co-sg bill approved through tdsAtApproval carries no tds and is never listed", async () => {
    const sg = await bill("JB-000901", "2026-12-15", 0, { companyId: "co-sg", tds: null });
    const frozen = await tdsAtApproval("jobber-bill", sg.id);
    expect(frozen).toBeUndefined();
    await jobberBillRepo.update(sg.id, { status: "approved", tds: frozen });
    renderAs(<TdsList />, FARAH);
    expect(await screen.findByText("No TDS deducted in Q3 2026-27 (Oct–Dec).")).toBeInTheDocument();
    await pick("All quarters");
    expect(await screen.findByText("No TDS deducted in any quarter.")).toBeInTheDocument();
  });

  it("ties on the same date keep a stable order (higher number first), after the newer date", async () => {
    await bill("JB-001001", "2026-12-18", 1);
    await bill("JB-001003", "2026-12-18", 3);
    await bill("JB-001002", "2026-12-18", 2);
    await bill("JB-001004", "2026-12-19", 4);
    renderAs(<TdsList />, FARAH);
    expect(await screen.findByText("4 deductions · ₹10 TDS")).toBeInTheDocument();
    expect(docNumbers()).toEqual(["JB-001004", "JB-001003", "JB-001002", "JB-001001"]);
  });
});

describe("cells and caption (AC 2, 4)", () => {
  it("the caption totals in lakh format", async () => {
    await bill("JB-001101", "2026-12-01", 100_000);
    await bill("JB-001102", "2026-12-02", 23_456);
    renderAs(<TdsList />, FARAH);
    expect(await screen.findByText("2 deductions · ₹1,23,456 TDS")).toBeInTheDocument();
  });

  it("shows the PAN, a dash for a missing PAN, the Section label and the rate", async () => {
    await bill("JB-001201", "2026-12-05", 50, { tds: tds("2026-12-05", 50, { section: "194J-professional", pct: 10, taxedBase: 500 }) });
    await bill("JB-001202", "2026-12-04", 60, { supplierId: "sup-lanka", tds: tds("2026-12-04", 60, { section: "194Q", pct: 0.1 }) });
    renderAs(<TdsList />, FARAH);
    await screen.findByText("2 deductions · ₹110 TDS");
    const [withPan, noPan] = bodyRows();
    expect(cells(withPan!).slice(2, 7)).toEqual(["Kavya Apparels Tiruppur", "AAACK5678D", "194J Professional fees", "10 %", "₹500"]);
    expect(cells(noPan!).slice(3, 6)).toEqual(["—", "194Q Purchase of goods", "0.1 %"]);
  });

  it("links an invoice to its detail and a jobber bill to the jobber bills page", async () => {
    const t = await tdsAtApproval("invoice", "inv-000007");
    await invoiceRepo.update("inv-000007", { status: "approved", tds: t });
    await bill("JB-001301", "2026-12-21", 828);
    renderAs(<TdsList />, FARAH);
    await screen.findByText("2 deductions · ₹5,868 TDS");
    expect(screen.getByRole("link", { name: "INV-000007" })).toHaveAttribute("href", "/buying/invoices/view?id=inv-000007");
    expect(screen.getByRole("link", { name: "JB-001301" })).toHaveAttribute("href", "/buying/jobber-bills");
    expect(docNumbers()).toEqual(["INV-000007", "JB-001301"]);
  });
});

describe("access (AC 5)", () => {
  it("the store user is denied and the auditor sees the list", async () => {
    await bill("JB-001401", "2026-12-20", 828);
    renderAs(<TdsList />, "usr-priya");
    expect(await screen.findByText("You don't have access to Money.")).toBeInTheDocument();
    expect(screen.queryByText("JB-001401")).not.toBeInTheDocument();
    cleanup();
    renderAs(<TdsList />, "usr-anil");
    expect(await screen.findByText("1 deduction · ₹828 TDS")).toBeInTheDocument();
    expect(screen.getByText("TDS payable")).toBeInTheDocument();
  });
});
