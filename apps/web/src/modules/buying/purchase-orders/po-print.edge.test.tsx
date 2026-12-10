// SB2.2 edges: the printable PO, from the diff and the accepted spec (statuses, approval stamps, money, missing masters).
import { configure, screen, within } from "@testing-library/react";
import { formatDate } from "@enzi/ui";
import { PO_STATUS_LABELS, type PoLine, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { ApprovalState } from "@enzi/domain/procurement/approvals";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { materialRepo } from "../materials/data";
import { poRepo } from "./data";
import { approvalLines, isUnapproved, PurchaseOrderPrint } from "./po-print";
import { PO_212, renderAs } from "./test-utils";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => localStorage.clear());

const WATERMARK = "DRAFT — not approved";
const heading = () => screen.findByRole("heading", { level: 1, name: "Purchase order" });
const approvalBlock = () => screen.getByRole("heading", { level: 2, name: "Approval" }).parentElement!;
const totals = () => screen.getByText("Subtotal").closest("dl")!;
const totalRow = (label: string) => within(totals()).getByText(label, { selector: "dt" }).nextElementSibling!.textContent;
const cellTexts = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);
const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

const line = (i: number, patch: Partial<PoLine> = {}): PoLine => ({
  id: `l-${i}`,
  materialId: "mat-jer-ember",
  qty: 10,
  uom: "m",
  rate: 100,
  taxPct: 5,
  tolerancePct: 5,
  dueDate: "2026-12-20",
  receivedQty: 0,
  invoicedQty: 0,
  ...patch,
});

const round = (levels: ApprovalState["levels"], outcome: ApprovalState["outcome"], history: ApprovalState["history"] = []): ApprovalState => ({
  levels,
  outcome,
  submittedBy: "usr-aditi",
  submittedAt: "2026-12-01T10:00:00.000Z",
  revision: 0,
  history,
});
const ok = (role: "founder" | "finance", by: string, at: string) => ({ role, status: "approved" as const, by, at });

const show = async (id: string, patch?: Partial<PurchaseOrder>) => {
  if (patch) await poRepo.update(id, patch);
  renderAs(<PurchaseOrderPrint id={id} />);
  await heading();
};

/* ---------- every status ---------- */

// One seed order per status; only draft and waiting-for-approval carry the watermark.
const BY_STATUS = [
  ["draft", "po-in-000219"],
  ["pending-approval", "po-sg-000009"],
  ["sent", "po-in-000218"],
  ["confirmed", "po-in-000216"],
  ["in-production", "po-in-000214"],
  ["shipped", "po-in-000211"],
  ["partly-received", "po-in-000212"],
  ["received", "po-in-000204"],
  ["closed", "po-in-000201"],
  ["cancelled", "po-in-000221"],
] as const;

describe("every PO status prints", () => {
  it.each(BY_STATUS)("%s: status label, watermark only while unapproved, one approval sentence", async (status, id) => {
    await show(id);
    expect(screen.getByText(`Status: ${PO_STATUS_LABELS[status]}`)).toBeInTheDocument();
    const unapproved = status === "draft" || status === "pending-approval";
    expect(screen.queryByText(WATERMARK) !== null).toBe(unapproved);
    expect(within(approvalBlock()).getByText(unapproved ? "Not yet approved" : "No approval needed")).toBeInTheDocument();
    expect(screen.getByText("Prepared by")).toBeInTheDocument();
    expect(screen.getByText("Authorised signatory")).toBeInTheDocument();
  });

  it("isUnapproved is true only for draft and pending-approval across all ten statuses", () => {
    for (const [status] of BY_STATUS) expect(isUnapproved({ status }), status).toBe(status === "draft" || status === "pending-approval");
  });

  it("a cancelled order that had been approved keeps its stamp and has no watermark", async () => {
    await show("po-in-000221", { approval: round([ok("founder", "Sujith", "2026-11-02T10:00:00.000Z")], "approved") });
    expect(screen.getByText("Status: Cancelled")).toBeInTheDocument();
    expect(within(approvalBlock()).getByText(/^Approved by Sujith, Founder, /)).toBeInTheDocument();
    expect(screen.queryByText(WATERMARK)).not.toBeInTheDocument();
    expect(screen.queryByText("No approval needed")).not.toBeInTheDocument();
  });

  it("a closed order with a two-level approval prints both stamps in level order", async () => {
    await show("po-in-000201", {
      approval: round([ok("founder", "Sujith", "2026-11-02T10:00:00.000Z"), ok("finance", "Farah Khan", "2026-11-03T10:00:00.000Z")], "approved"),
    });
    const stamps = within(approvalBlock()).getAllByText(/^Approved by /);
    expect(stamps.map((s) => s.textContent)).toEqual([
      `Approved by Sujith, Founder, ${formatDate("2026-11-02T10:00:00.000Z")}`,
      `Approved by Farah Khan, Finance, ${formatDate("2026-11-03T10:00:00.000Z")}`,
    ]);
    expect(screen.queryByText(WATERMARK)).not.toBeInTheDocument();
  });
});

/* ---------- approval histories ---------- */

describe("approval stamp: partial, rejected, resubmitted, withdrawn", () => {
  it("two levels, level 1 approved and level 2 pending (seed PO-IN-000220): one stamp line plus the watermark", async () => {
    await show("po-in-000220");
    const stamps = within(approvalBlock()).getAllByText(/^Approved by /);
    expect(stamps).toHaveLength(1);
    expect(stamps[0]).toHaveTextContent(/^Approved by Sujith, Founder, /);
    expect(screen.getByText(WATERMARK)).toBeInTheDocument();
    expect(screen.queryByText("No approval needed")).not.toBeInTheDocument();
    expect(screen.queryByText(/Finance/)).not.toBeInTheDocument();
  });

  it("rejected at level 2 and back in draft: no level of a rejected round prints as approved", async () => {
    await show("po-in-000219", {
      status: "draft",
      approval: round([ok("founder", "Sujith", "2026-12-01T11:00:00.000Z"), { role: "finance", status: "rejected", by: "Farah Khan", at: "2026-12-01T12:00:00.000Z", note: "Too dear" }], "rejected"),
    });
    expect(screen.getByText(WATERMARK)).toBeInTheDocument();
    expect(within(approvalBlock()).getByText("Not yet approved")).toBeInTheDocument();
    expect(screen.queryByText(/^Approved by /)).not.toBeInTheDocument();
  });

  it("withdrawn after level 1 approved and back in draft: reads Not yet approved, no stamp", async () => {
    await show("po-in-000219", {
      status: "draft",
      approval: round([ok("founder", "Sujith", "2026-12-01T11:00:00.000Z"), { role: "finance", status: "pending" }], "withdrawn"),
    });
    expect(within(approvalBlock()).getByText("Not yet approved")).toBeInTheDocument();
    expect(screen.queryByText(/^Approved by /)).not.toBeInTheDocument();
  });

  it("rejected then resubmitted (a fresh round, all pending): Not yet approved, the old approver is not stamped", async () => {
    await show("po-in-000219", {
      status: "pending-approval",
      approval: round([{ role: "founder", status: "pending" }, { role: "finance", status: "pending" }], "pending", [
        { at: "2026-12-02T09:00:00.000Z", by: "Aditi Rao", text: "Sent for approval · 2 levels" },
        { at: "2026-12-01T12:00:00.000Z", by: "Farah Khan", text: "Rejected: Too dear" },
        { at: "2026-12-01T11:00:00.000Z", by: "Sujith", text: "Approved at level 1 of 2" },
      ]),
    });
    expect(within(approvalBlock()).getByText("Not yet approved")).toBeInTheDocument();
    expect(screen.queryByText(/^Approved by /)).not.toBeInTheDocument();
    expect(screen.queryByText(/Rejected/)).not.toBeInTheDocument();
    expect(screen.getByText(WATERMARK)).toBeInTheDocument();
  });

  it("rejected then resubmitted and approved: only the new round's dates are stamped, no watermark", async () => {
    await show("po-in-000219", {
      status: "sent",
      approval: round([ok("founder", "Sujith", "2026-12-05T10:00:00.000Z"), ok("finance", "Farah Khan", "2026-12-06T10:00:00.000Z")], "approved", [
        { at: "2026-12-01T12:00:00.000Z", by: "Farah Khan", text: "Rejected: Too dear" },
      ]),
    });
    const stamps = within(approvalBlock()).getAllByText(/^Approved by /);
    expect(stamps).toHaveLength(2);
    expect(stamps[0]).toHaveTextContent(formatDate("2026-12-05T10:00:00.000Z"));
    expect(stamps[1]).toHaveTextContent(formatDate("2026-12-06T10:00:00.000Z"));
    expect(screen.queryByText(WATERMARK)).not.toBeInTheDocument();
  });

  it("approvalLines: a missing name, a missing date and an unknown role do not throw", () => {
    const lines = approvalLines({
      status: "sent",
      approval: round([{ role: "founder", status: "approved" }, { role: "nobody" as never, status: "approved", by: "X", at: "2026-12-01" }], "approved"),
    });
    expect(lines[0]).toBe("Approved by someone, Founder");
    expect(lines[1]).toBe(`Approved by X, nobody, ${formatDate("2026-12-01")}`);
  });

  it.each([
    ["draft, even with a pending round", "draft", "pending", 0],
    ["draft with an approved round", "draft", "approved", 0],
    ["sent with a rejected round", "sent", "rejected", 0],
    ["sent with a withdrawn round", "sent", "withdrawn", 0],
    ["pending-approval with a pending round", "pending-approval", "pending", 1],
    ["sent with an approved round", "sent", "approved", 1],
  ] as const)("approvalLines only stamps a live round: %s → %s line(s)", (_w, status, outcome, n) => {
    expect(approvalLines({ status, approval: round([ok("founder", "Sujith", "2026-12-01T11:00:00.000Z"), { role: "finance", status: "pending" }], outcome) })).toHaveLength(n);
  });

  it("approvalLines: no round at all → no lines", () => {
    expect(approvalLines({ status: "sent" })).toEqual([]);
  });

  it("approvalLines: returned and rejected levels are never stamped", () => {
    expect(approvalLines({ status: "sent", approval: round([{ role: "founder", status: "returned", by: "S" }, { role: "finance", status: "rejected", by: "F" }], "returned") })).toEqual([]);
  });
});

/* ---------- money ---------- */

describe("currency, fx and rounding", () => {
  it("a foreign order: every figure in USD to two decimals, the rupee total to two decimals and 1 USD = ₹83.6", async () => {
    // 600 m × USD 4.40 = 2,640; tax 5% = 132; charges 480 + 60 = 540; total 3,312; × 83.6 = 2,76,883.2 → ₹2,76,883
    await show("po-sg-000009");
    expect(totalRow("Subtotal")).toBe("USD 2,640.00");
    expect(totalRow("Charges")).toBe("USD 540.00");
    expect(totalRow("Tax")).toBe("USD 132.00");
    expect(totalRow("Total")).toBe("USD 3,312.00");
    expect(totalRow("Total in rupees")).toBe("₹2,76,883.00");
    expect(totalRow("Exchange rate")).toBe("1 USD = ₹83.6");
    expect(cellTexts(bodyRows()[0]).slice(3, 5)).toEqual(["USD 4.40", "USD 2,640.00"]);
  });

  it("a rupee order prints every total to two decimals with Indian grouping (PO-IN-000212)", async () => {
    await show(PO_212);
    expect(totalRow("Subtotal")).toBe("₹3,74,400.00");
    expect(totalRow("Charges")).toBe("₹0.00");
    expect(totalRow("Tax")).toBe("₹18,720.00");
    expect(totalRow("Total")).toBe("₹3,93,120.00");
  });

  it("an EUR order with a fractional rate shows 1 EUR = ₹90.4", async () => {
    await show("po-sg-000004");
    expect(totalRow("Exchange rate")).toBe("1 EUR = ₹90.4");
  });

  it("a rupee order has no rupee-total or exchange-rate rows", async () => {
    await show(PO_212);
    expect(screen.queryByText("Total in rupees")).not.toBeInTheDocument();
    expect(screen.queryByText("Exchange rate")).not.toBeInTheDocument();
  });

  it("a cents line amount is not rounded away: 3 m × USD 1.50 prints USD 4.50, and so do the totals", async () => {
    await show("po-sg-000009", { lines: [line(1, { qty: 3, rate: 1.5, taxPct: 0 })], charges: { freight: 0, insurance: 0, duty: 0, other: 0 } });
    expect(cellTexts(bodyRows()[0]).slice(3, 5)).toEqual(["USD 1.50", "USD 4.50"]);
    expect(totalRow("Subtotal")).toBe("USD 4.50");
    expect(totalRow("Total")).toBe("USD 4.50");
    expect(totalRow("Total in rupees")).toBe("₹376.00"); // 4.5 × 83.6 = 376.2, rupee total is whole rupees
  });

  it("rupee paise are kept: 3 m × ₹312.50 prints ₹937.50, not ₹938", async () => {
    await show(PO_212, { lines: [line(1, { qty: 3, rate: 312.5, taxPct: 0 })] });
    expect(cellTexts(bodyRows()[0]).slice(3, 5)).toEqual(["₹312.50", "₹937.50"]);
    expect(totalRow("Total")).toBe("₹937.50");
  });

  it("half-paisa rounding: 3 × ₹0.255 = ₹0.77 per line, and the subtotal is the sum of the printed lines", async () => {
    await show(PO_212, { lines: [line(1, { qty: 3, rate: 0.255 }), line(2, { qty: 3, rate: 0.255 })] });
    for (const r of bodyRows()) expect(cellTexts(r)[4]).toBe("₹0.77");
    expect(totalRow("Subtotal")).toBe("₹1.54");
    expect(totalRow("Tax")).toBe("₹0.08");
    expect(totalRow("Total")).toBe("₹1.62");
  });

  it("zero charges still print a Charges row of ₹0", async () => {
    await show(PO_212, { charges: { freight: 0, insurance: 0, duty: 0, other: 0 } });
    expect(totalRow("Charges")).toBe("₹0.00");
  });

  it("all four charges add up into the one Charges row and the total", async () => {
    await show(PO_212, { charges: { freight: 100, insurance: 20, duty: 3, other: 7 } });
    expect(totalRow("Charges")).toBe("₹130.00");
    expect(totalRow("Total")).toBe("₹3,93,250.00");
  });

  it("a zero rate prints ₹0 rate and amount and a ₹0 total without crashing", async () => {
    await show(PO_212, { lines: [line(1, { rate: 0, taxPct: 18 })], charges: { freight: 0, insurance: 0, duty: 0, other: 0 } });
    expect(cellTexts(bodyRows()[0]).slice(3)).toEqual(["₹0", "₹0.00", "18%"]);
    expect(totalRow("Tax")).toBe("₹0.00");
    expect(totalRow("Total")).toBe("₹0.00");
  });

  it("tax column shows 0% for a zero-tax line", async () => {
    await show(PO_212, { lines: [line(1, { taxPct: 0 })] });
    expect(within(bodyRows()[0]).getAllByRole("cell")[5]).toHaveTextContent(/^0%$/);
  });
});

/* ---------- lines ---------- */

describe("lines", () => {
  it("columns: #, material in colour, qty with unit, rate, amount, tax", async () => {
    await show(PO_212);
    const headers = within(screen.getByRole("table")).getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["#", "Material", "Quantity", "Rate", "Amount", "Tax"]);
    const cells = within(bodyRows()[0]).getAllByRole("cell").map((c) => c.textContent);
    expect(cells).toEqual(["1", "Single jersey 180 gsm in Ember", "1,200 m", "₹312", "₹3,74,400.00", "5%"]);
  });

  it("many lines (60): every line printed and numbered 1..60 in order", async () => {
    await show(PO_212, { lines: Array.from({ length: 60 }, (_, i) => line(i + 1, { qty: i + 1 })) });
    const rows = bodyRows();
    expect(rows).toHaveLength(60);
    rows.forEach((r, i) => expect(within(r).getAllByRole("cell")[0]).toHaveTextContent(String(i + 1)));
    rows.forEach((r, i) => expect(within(r).getAllByRole("cell")[2]).toHaveTextContent(`${i + 1} m`));
  });

  it("a long material name is printed in full, not cut", async () => {
    const long = `Organic ${"supima ".repeat(30)}cotton`;
    await materialRepo.update("mat-jer-ember", { name: long });
    await show(PO_212);
    expect(within(bodyRows()[0]).getAllByRole("cell")[1].textContent).toBe(`${long} in Ember`);
  });

  it("a material that no longer exists prints Unknown material, not a crash", async () => {
    await show(PO_212, { lines: [line(1, { materialId: "mat-gone" })] });
    expect(within(bodyRows()[0]).getAllByRole("cell")[1]).toHaveTextContent("Unknown material");
  });

  it("due dates are listed once each, oldest first", async () => {
    await show(PO_212, {
      lines: [line(1, { dueDate: "2027-01-09" }), line(2, { dueDate: "2026-12-20" }), line(3, { dueDate: "2027-01-09" })],
    });
    expect(screen.getByText(`Due ${formatDate("2026-12-20")}, ${formatDate("2027-01-09")}`)).toBeInTheDocument();
  });
});

/* ---------- header, parties, text ---------- */

describe("header, parties and text", () => {
  it("letterhead: company name and country; Purchase order, number, order date", async () => {
    await show("po-sg-000009");
    expect(screen.getByText("ENZI Singapore")).toBeInTheDocument();
    expect(screen.getByText("Singapore")).toBeInTheDocument();
    expect(screen.getByText("PO-SG-000009")).toBeInTheDocument();
    expect(screen.getByText(`Order date ${formatDate("2026-12-10")}`)).toBeInTheDocument();
  });

  it.each([
    [0, false],
    [1, true],
    [12, true],
  ])("revision %s → Rev shown: %s", async (revision, shown) => {
    await show(PO_212, { revision });
    expect(screen.queryByText(new RegExp(`Rev ${revision}`)) !== null).toBe(shown);
  });

  it("a missing revision reads as 0: no Rev", async () => {
    await show(PO_212);
    expect(screen.queryByText(/Rev/)).not.toBeInTheDocument();
  });

  it("supplier: name, country and first contact only", async () => {
    await show(PO_212);
    const block = screen.getByRole("heading", { level: 2, name: "Supplier" }).parentElement!;
    expect(block).toHaveTextContent("Shree Textiles Surat");
    expect(block).toHaveTextContent("India");
    expect(block).toHaveTextContent("Ravi Shah, +00 000 000 0000, shree@example.com");
  });

  it("deliver-to with no city prints the country with no stray comma", async () => {
    await show(PO_212);
    const block = screen.getByRole("heading", { level: 2, name: "Deliver to" }).parentElement!;
    expect(block).toHaveTextContent("Kavya Apparels Tiruppur");
    expect(within(block).getByText("India")).toBeInTheDocument();
    expect(block.textContent).not.toMatch(/,\s*India|^,/);
  });

  it("deliver-to with a city prints city, country", async () => {
    await show("po-sg-000009");
    const block = screen.getByRole("heading", { level: 2, name: "Deliver to" }).parentElement!;
    expect(block).toHaveTextContent("Bhiwandi warehouse");
    expect(block).toHaveTextContent("Bhiwandi, India");
  });

  it("a missing company only: letterhead falls back, no country line, the rest prints", async () => {
    await show(PO_212, { companyId: "co-gone" });
    expect(screen.queryByText("ENZI India")).not.toBeInTheDocument();
    expect(screen.getByText("Shree Textiles Surat")).toBeInTheDocument();
    expect(screen.getByText("Prepared by")).toBeInTheDocument();
  });

  it("a missing location only: Delivery address not listed, supplier still shown", async () => {
    await show(PO_212, { deliverToId: "loc-gone" });
    expect(screen.getByText("Delivery address not listed")).toBeInTheDocument();
    expect(screen.getByText("Shree Textiles Surat")).toBeInTheDocument();
  });

  it("empty payment terms read Not stated; multi-line notes keep their lines", async () => {
    await show(PO_212, { paymentTerms: "", notes: "Pack in 50 m rolls.\nLabel each roll." });
    expect(screen.getByText("Payment terms: Not stated")).toBeInTheDocument();
    const notes = screen.getByText(/Pack in 50 m rolls\./);
    expect(notes.textContent).toBe("Pack in 50 m rolls.\nLabel each roll.");
    expect(notes).toHaveClass("whitespace-pre-line");
  });

  it("no notes: no empty notes paragraph", async () => {
    await show(PO_212, { notes: "" });
    const terms = screen.getByRole("heading", { level: 2, name: "Terms" }).parentElement!;
    expect(terms.querySelectorAll("p")).toHaveLength(2);
  });

  it("the Print and Back controls are hidden in print, the document is not", async () => {
    await show(PO_212);
    expect(screen.getByRole("button", { name: "Print or save as PDF" }).parentElement).toHaveClass("print:hidden");
    expect(screen.getByRole("heading", { level: 1 }).closest("article")!.closest(".print\\:hidden")).toBeNull();
  });
});

/* ---------- missing records ---------- */

describe("missing, unknown or empty id", () => {
  it.each([
    ["an unknown id", "po-does-not-exist"],
    ["an id with odd characters", "po/../../x?id=1&#"],
    ["an empty id", ""],
    ["whitespace", "   "],
  ])("%s shows the not-found state, not a crash", async (_what, id) => {
    renderAs(<PurchaseOrderPrint id={id} />);
    expect(await screen.findByText("We can't find that purchase order.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to purchase orders" })).toHaveAttribute("href", "/buying/purchase-orders");
    expect(screen.queryByRole("button", { name: "Print or save as PDF" })).not.toBeInTheDocument();
  });

  it("an order deleted after the link was made shows not found", async () => {
    await poRepo.remove(PO_212);
    renderAs(<PurchaseOrderPrint id={PO_212} />);
    expect(await screen.findByText("We can't find that purchase order.")).toBeInTheDocument();
  });
});
