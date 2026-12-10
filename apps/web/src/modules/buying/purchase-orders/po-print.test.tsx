import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { printHref } from "@/src/shell/links";
import { poRepo } from "./data";
import { approvalLines, isUnapproved, PurchaseOrderPrint } from "./po-print";
import { PO_212, renderAs } from "./test-utils";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const PENDING_SGD = "po-sg-000009";
beforeEach(() => localStorage.clear());

const level = (by?: string) => ({ role: "founder" as const, status: "approved" as const, by, at: "2026-11-02T10:00:00Z" });

describe("PurchaseOrderPrint", () => {
  it("shows the number, supplier, deliver-to, totals and the signature lines", async () => {
    renderAs(<PurchaseOrderPrint id={PO_212} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Purchase order" })).toBeInTheDocument();
    expect(screen.getByText("PO-IN-000212")).toBeInTheDocument();
    expect(screen.getByText("Shree Textiles Surat")).toBeInTheDocument();
    expect(screen.getByText("Subtotal")).toBeInTheDocument();
    expect(screen.getByText("Prepared by")).toBeInTheDocument();
    expect(screen.getByText("Authorised signatory")).toBeInTheDocument();
    expect(screen.queryByText("Exchange rate")).not.toBeInTheDocument();
    expect(screen.queryByText(/Rev \d/)).not.toBeInTheDocument();
  });

  it("shows rupee total and the rate for a foreign order, and the watermark while it waits for approval", async () => {
    renderAs(<PurchaseOrderPrint id={PENDING_SGD} />);
    expect(await screen.findByText("Total in rupees")).toBeInTheDocument();
    expect(screen.getByText("Exchange rate")).toBeInTheDocument();
    expect(screen.getByText("DRAFT — not approved")).toBeInTheDocument();
  });

  it("shows the revision only above zero", async () => {
    await poRepo.update(PO_212, { revision: 2 });
    renderAs(<PurchaseOrderPrint id={PO_212} />);
    expect(await screen.findByText(/Rev 2/)).toBeInTheDocument();
  });

  it("does not crash when addresses are missing", async () => {
    await poRepo.update(PO_212, { supplierId: "gone", deliverToId: "gone", companyId: "gone" });
    renderAs(<PurchaseOrderPrint id={PO_212} />);
    expect(await screen.findByText("Supplier not listed")).toBeInTheDocument();
    expect(screen.getByText("Delivery address not listed")).toBeInTheDocument();
  });

  it("calls window.print from the button", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    renderAs(<PurchaseOrderPrint id={PO_212} />);
    fireEvent.click(await screen.findByRole("button", { name: "Print or save as PDF" }));
    expect(print).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: "Back to the order" })).toHaveAttribute("href", "/buying/purchase-orders/view?id=po-in-000212");
  });
});

describe("approval stamp", () => {
  const base = { submittedBy: "a", submittedAt: "x", revision: 0, history: [] };
  it("lists each approved level, and nothing when no round exists", () => {
    expect(approvalLines({ status: "sent" })).toEqual([]);
    const lines = approvalLines({ status: "sent", approval: { ...base, outcome: "approved", levels: [level("Sujith"), { ...level("Ravi"), role: "finance" }, { role: "qc", status: "pending" }] } });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^Approved by Sujith, Founder, /);
    expect(lines[1]).toMatch(/^Approved by Ravi, Finance, /);
  });
  it("marks only draft and pending orders as unapproved", () => {
    expect(isUnapproved({ status: "draft" })).toBe(true);
    expect(isUnapproved({ status: "pending-approval" })).toBe(true);
    expect(isUnapproved({ status: "sent" })).toBe(false);
  });
});

describe("printHref", () => {
  it("round-trips an id that is not URL safe", () => {
    expect(printHref("po-in-000212")).toBe("/buying/purchase-orders/print?id=po-in-000212");
    expect(new URL(printHref("a&b=c/1"), "http://x").searchParams.get("id")).toBe("a&b=c/1");
  });
});

describe("PurchaseOrderPrint discount column", () => {
  it("adds a Discount column when a line is discounted, with net amounts", async () => {
    const po = (await poRepo.get(PO_212))!;
    await poRepo.update(po.id, { lines: po.lines.map((l) => ({ ...l, discountPct: 10 })) });
    renderAs(<PurchaseOrderPrint id={PO_212} />);
    expect(await screen.findByRole("columnheader", { name: "Discount" })).toBeInTheDocument();
    expect(screen.getByText("10%")).toBeInTheDocument();
    const net = po.lines.reduce((s, l) => s + Math.round(l.qty * l.rate * 0.9 * 100) / 100, 0);
    const cells = screen.getAllByRole("cell").map((c) => c.textContent ?? "");
    const rows = po.lines.map((l) => `₹${(Math.round(l.qty * l.rate * 0.9 * 100) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    for (const r of rows) expect(cells).toContain(r);
    expect(net).toBeGreaterThan(0);
  });

  it("has no Discount column when no line is discounted", async () => {
    renderAs(<PurchaseOrderPrint id={PO_212} />);
    await screen.findByRole("heading", { level: 1, name: "Purchase order" });
    expect(screen.queryByRole("columnheader", { name: "Discount" })).not.toBeInTheDocument();
  });
});
