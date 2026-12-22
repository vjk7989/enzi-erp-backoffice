import type { JobberBill } from "@enzi/domain/procurement/jobber-bill";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";

import { invoiceRepo } from "../../buying/invoices/data";
import { jobberBillRepo } from "../../buying/jobber-bills/data";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { tdsAtApproval } from "../../buying/tds";
import { journalRepo } from "../data";
import { Payables } from "../payables/page";
import { postNewEvents } from "../posting";
import { TdsList } from "./tds-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const FARAH = "usr-farah";
const finance: Ctx = { user: { id: FARAH, name: "Farah Khan", role: "finance" }, at: "2026-12-22T04:30:00.000Z" };

const approveInvoice = async () => {
  const tds = await tdsAtApproval("invoice", "inv-000007");
  await invoiceRepo.update("inv-000007", { status: "approved", tds });
};
const bill = (number: string, deductedOn: string, amount: number) =>
  jobberBillRepo.create({
    number,
    supplierId: "sup-kavya",
    companyId: "co-in",
    supplierRef: number,
    billDate: deductedOn,
    taxPct: 5,
    lines: [{ orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 690, rate: 60 }],
    status: "approved",
    history: [],
    tds: { section: "194C", pct: 2, base: 41400, taxedBase: 41400, amount, caughtUp: [], deductedOn, note: "" },
  } as Omit<JobberBill, "id" | "createdAt" | "updatedAt">);

const rows = async () => (await screen.findAllByRole("row")).slice(1);
const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

describe("TDS payable", () => {
  it("says so when the quarter has no deduction", async () => {
    renderAs(<TdsList />, FARAH);
    expect(await screen.findByText("No TDS deducted in Q3 2026-27 (Oct–Dec).")).toBeInTheDocument();
    expect(screen.getByText(/TDS is worked out when/)).toBeInTheDocument();
  });

  it("lists the quarter newest first, and says what is posted", async () => {
    await approveInvoice();
    const jb = await bill("JB-000001", "2026-12-20", 828);
    renderAs(<TdsList />, FARAH);
    expect(await screen.findByText("2 deductions · ₹5,868 TDS")).toBeInTheDocument();
    const [first, second] = await rows();
    expect(cells(first!)).toEqual(["22 Dec", "INV-000007", "Kavya Apparels Tiruppur", "AAACK5678D", "194C Job work and contracts", "2 %", "₹2,52,000", "₹5,040", "No", "07 Jan 2027"]);
    expect(cells(second!)[1]).toBe(jb.number);
    expect(screen.getByRole("link", { name: "INV-000007" })).toHaveAttribute("href", "/buying/invoices/view?id=inv-000007");
    expect(screen.getByRole("link", { name: jb.number })).toHaveAttribute("href", "/buying/jobber-bills");

    cleanup();
    await postNewEvents(finance);
    renderAs(<TdsList />, FARAH);
    await screen.findByText("2 deductions · ₹5,868 TDS");
    expect(cells((await rows())[0]!)[8]).toBe("Yes");
    const inJournal = (await journalRepo.list({ pageSize: 10_000 })).items.find((j) => j.companyId === "co-in" && j.source !== "manual" && j.source.id === "inv-000007")!;
    expect(inJournal.lines.find((l) => l.account === "2170")!.credit).toBe(504000);
  });

  it("moves rows with the quarter, and leaves out a zero deduction", async () => {
    await bill("JB-000001", "2026-12-20", 828);
    await bill("JB-000002", "2026-03-15", 500);
    await bill("JB-000003", "2026-12-21", 0);
    renderAs(<TdsList />, FARAH);
    expect(await screen.findByText("1 deduction · ₹828 TDS")).toBeInTheDocument();
    expect(screen.queryByText("JB-000003")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("combobox", { name: "Quarter" }));
    fireEvent.click(await screen.findByRole("option", { name: "Q4 2025-26 (Jan–Mar)" }));
    expect(await screen.findByText("1 deduction · ₹500 TDS")).toBeInTheDocument();
    expect(cells((await rows())[0]!).at(-1)).toBe("30 Apr 2026");
    expect(screen.queryByText("JB-000001")).not.toBeInTheDocument();
  });

  it("is closed to a role without Money, and reached from Payables", async () => {
    renderAs(<TdsList />, "usr-sujith");
    expect(await screen.findByText("TDS payable")).toBeInTheDocument();
    cleanup();
    localStorage.clear();
    renderAs(<TdsList />, "usr-priya");
    expect(await screen.findByText("You don't have access to Money.")).toBeInTheDocument();
    cleanup();
    renderAs(<Payables />, FARAH);
    expect(await screen.findByRole("link", { name: "TDS payable" })).toHaveAttribute("href", "/money/tds");
  });
});
