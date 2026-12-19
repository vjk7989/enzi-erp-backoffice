import { fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { latestRateToInr, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { FxRate } from "@enzi/domain";
import fx from "@/src/data/seed/fx.json";
import users from "@/src/data/seed/users.json";
import { grniRows } from "../../money/payables/grni";
import { loadPostingData, pendingPostings } from "../../money/posting";
import { fxRepo } from "../masters";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { BillForm } from "./bill-form";
import { invoiceRepo } from "./data";

// E14.3 edge cases for the Bill without a PO form (R6, §4.3) and GRNI without services (R7).
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  // 11:30 IST on 10 Dec 2026, so localToday() is 2026-12-10.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const SOURCING = "usr-aditi";
const DESIGNER = "usr-kabir";
const nameOf = (id: string) => users.find((u) => u.id === id)!.name;

const pick = async (id: string, option: RegExp) => {
  fireEvent.pointerDown(document.getElementById(id)!, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
const record = () => fireEvent.click(screen.getByRole("button", { name: "Record bill" }));
const alertText = async () => (await screen.findAllByRole("alert")).map((a) => a.textContent).join(" ");
const counts = async () => ({ pos: (await poRepo.list({ pageSize: 10_000 })).total, invoices: (await invoiceRepo.list({ pageSize: 10_000 })).total });
const totalShown = () => screen.getByText("Total").nextElementSibling!.textContent;

async function open(supplier = /^PackCraft Bhiwandi/, ref = "PB/EDGE/1") {
  renderAs(<BillForm />, SOURCING);
  await screen.findByRole("heading", { name: "Bill without a PO" });
  await pick("bill-supplier", supplier);
  type("bill-ref", ref);
}
async function addLine(i: number, service: RegExp, qty: string, rate: string, tax?: string) {
  if (i > 0) fireEvent.click(screen.getByRole("button", { name: "Add a line" }));
  await pick(`bill-service-${i}`, service);
  type(`bill-qty-${i}`, qty);
  type(`bill-rate-${i}`, rate);
  if (tax !== undefined) type(`bill-tax-${i}`, tax);
}
const savedInvoice = async (ref: string) => (await invoiceRepo.list({ pageSize: 10_000 })).items.find((i) => i.supplierRef === ref);

describe("Bill without a PO: who", () => {
  it("the designer gets no form fields and no Record bill button", async () => {
    renderAs(<BillForm />, DESIGNER);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record bill" })).not.toBeInTheDocument();
    expect(document.getElementById("bill-supplier")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to supplier invoices" })).toHaveAttribute("href", "/buying/invoices");
  });

  it("does not offer an on-hold supplier", async () => {
    renderAs(<BillForm />, SOURCING);
    await screen.findByRole("heading", { name: "Bill without a PO" });
    fireEvent.pointerDown(document.getElementById("bill-supplier")!, { button: 0, ctrlKey: false, pointerType: "mouse" });
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
    expect(names.some((n) => n.startsWith("PackCraft Bhiwandi"))).toBe(true);
    expect(names.some((n) => n.startsWith("Padma Garments Dhaka"))).toBe(false);
  });
});

describe("Bill without a PO: money", () => {
  it("a double click records one service record and one invoice", async () => {
    const before = await counts();
    await open();
    await addLine(0, /SVC-PACK-DESIGN/, "1", "60000");
    const button = screen.getByRole("button", { name: "Record bill" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(push).toHaveBeenCalledTimes(1);
    expect(await counts()).toEqual({ pos: before.pos + 1, invoices: before.invoices + 1 });
  });

  it("refuses a bill at exactly ₹2,00,000 with GST and saves nothing", async () => {
    const before = await counts();
    await open();
    await addLine(0, /SVC-PACK-DESIGN/, "1", "190476.19", "5");
    record();
    expect(await alertText()).toContain(
      "This bill comes to ₹2,00,000 with GST, which needs approval (founder). Raise a service order and send it for approval instead.",
    );
    expect(await counts()).toEqual(before);
    expect(push).not.toHaveBeenCalled();
  });

  it("records one rupee under the limit (₹1,99,999 with GST)", async () => {
    await open();
    await addLine(0, /SVC-PACK-DESIGN/, "1", "190475.24", "5");
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const inv = (await savedInvoice("PB/EDGE/1"))!;
    const po = (await poRepo.get(inv.poId))!;
    expect(po.approvedTotalInr).toBe(199999);
  });

  it("shows mixed-slab totals, and the posting is Dr each line's account, Dr 1400, Cr 2500, balanced, plus SG IC", async () => {
    await open();
    await addLine(0, /SVC-PACK-DESIGN/, "1", "10000");
    await addLine(1, /SVC-COURIER/, "1", "1000", "5");
    expect(screen.getByText("Subtotal").nextElementSibling).toHaveTextContent("₹11,000");
    expect(screen.getByText("GST").nextElementSibling).toHaveTextContent("₹1,850");
    expect(totalShown()).toBe("₹12,850");
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const inv = (await savedInvoice("PB/EDGE/1"))!;
    expect(inv.lines).toHaveLength(2);
    await invoiceRepo.update(inv.id, { status: "approved" });
    const pending = pendingPostings(await loadPostingData());
    expect(pending.exceptions.filter((e) => e.sourceId === inv.id)).toEqual([]);
    const drafts = pending.drafts.filter((d) => d.source.id === inv.id);
    const main = drafts.find((d) => d.companyId === "co-in")!;
    expect(main.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["6410", 1000000, 0],
      ["6420", 100000, 0],
      ["1400", 185000, 0],
      ["2500", 0, 1285000],
    ]);
    const sum = (k: "debit" | "credit") => main.lines.reduce((s, l) => s + l[k], 0);
    expect(sum("debit")).toBe(sum("credit"));
    expect(main.lines.some((l) => l.account === "2100" || l.account === "5100")).toBe(false);
    expect(drafts.find((d) => d.companyId === "co-sg")!.lines.map((l) => l.account)).toEqual(["1250", "2000"]);
  });

  it("shows the same rupee total that the record carries when line GST rounds up to the paisa", async () => {
    // 4.25 @18% = 0.765 -> 0.77 per line; with 0.48 @0% the record total is 5.50 -> ₹6.
    await open();
    await addLine(0, /SVC-PACK-DESIGN/, "1", "4.25");
    await addLine(1, /SVC-COURIER/, "1", "0.48", "0");
    const shown = totalShown();
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const po = (await poRepo.get((await savedInvoice("PB/EDGE/1"))!.poId))!;
    expect(po.approvedTotalInr).toBe(6);
    expect(shown).toBe("₹6");
  });
});

describe("Bill without a PO: foreign supplier", () => {
  it("defaults GST to 0, shows the rupee estimate, and records at the latest SGD→INR rate", async () => {
    await open(/^Blue Harbour Logistics/, "BH/EDGE/1");
    expect(document.getElementById("bill-tax-0")).toHaveValue("0");
    await addLine(0, /SVC-COURIER/, "1", "100");
    const rate = latestRateToInr(fx as FxRate[], "SGD")!;
    expect(screen.getByText(/^≈ ₹/)).toHaveTextContent(`≈ ₹${(100 * rate).toLocaleString("en-IN")}`);
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const po = (await poRepo.get((await savedInvoice("BH/EDGE/1"))!.poId))!;
    expect(po).toMatchObject({ currency: "SGD", fxRate: rate, approvedTotalInr: Math.round(100 * rate) });
  });

  it("without an SGD→INR rate refuses with the rate sentence and saves nothing", async () => {
    for (const r of (await fxRepo.list({ pageSize: 10_000 })).items) {
      if ([r.from, r.to].includes("SGD") && [r.from, r.to].includes("INR")) await fxRepo.remove(r.id);
    }
    const before = await counts();
    await open(/^Blue Harbour Logistics/, "BH/EDGE/2");
    await addLine(0, /SVC-COURIER/, "1", "100");
    record();
    expect(await alertText()).toContain("Add the SGD→INR rate first.");
    expect(await counts()).toEqual(before);
  });
});

describe("Bill without a PO: dates and record", () => {
  it("defaults the bill date to today and the due date to the terms (capped by MSME)", async () => {
    await open();
    expect(document.getElementById("bill-date")).toHaveValue("2026-12-10");
    // PackCraft: Net 30 (2027-01-09) is before the MSME 45-day limit (2027-01-24).
    expect(document.getElementById("bill-due")).toHaveValue("2027-01-09");
  });

  it("refuses a bill dated tomorrow and saves nothing", async () => {
    const before = await counts();
    await open();
    await addLine(0, /SVC-PACK-DESIGN/, "1", "500");
    type("bill-date", "2026-12-11");
    type("bill-due", "2027-01-10");
    record();
    expect(await alertText()).toContain("A bill cannot be dated after today.");
    expect(await counts()).toEqual(before);
  });

  it("allows a due date equal to the bill date", async () => {
    await open();
    await addLine(0, /SVC-PACK-DESIGN/, "1", "500");
    type("bill-due", "2026-12-10");
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await savedInvoice("PB/EDGE/1")).toMatchObject({ invoiceDate: "2026-12-10", dueDate: "2026-12-10", status: "matched" });
  });

  it("refuses a due date past the MSME limit for a small supplier", async () => {
    await open();
    await addLine(0, /SVC-PACK-DESIGN/, "1", "500");
    type("bill-due", "2027-01-25");
    record();
    expect(await alertText()).toMatch(/PackCraft Bhiwandi is a small enterprise \(MSME\), so pay by/);
  });

  it("refuses an empty quantity and a negative rate", async () => {
    await open();
    await addLine(0, /SVC-PACK-DESIGN/, "", "500");
    record();
    expect(await alertText()).toContain("Enter a quantity above zero");
    type("bill-qty-0", "1");
    type("bill-rate-0", "-5");
    record();
    expect(await alertText()).toContain("Enter a rate above zero.");
  });

  it("records the acting user's name, a received service record and a matched invoice linked to it", async () => {
    await open();
    await addLine(0, /SVC-COURIER/, "2", "750");
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const inv = (await savedInvoice("PB/EDGE/1"))!;
    const po = (await poRepo.get(inv.poId))!;
    expect(po).toMatchObject({ kind: "service", status: "received", ownerId: SOURCING });
    expect(po.lines[0]).toMatchObject({ qty: 2, receivedQty: 2, invoicedQty: 2, accountCode: "6420" });
    expect(inv).toMatchObject({ status: "matched", poId: po.id });
    expect(inv.lines[0]!.poLineId).toBe(po.lines[0]!.id);
    expect(inv.history[0]!.text).toBe(`${nameOf(SOURCING)} recorded the bill PB/EDGE/1 without a purchase order.`);
  });

  it("an SG buying company moves the place to loc-sg and numbers the record PO-SG", async () => {
    await open();
    await pick("bill-company", /^ENZI Singapore/);
    await addLine(0, /SVC-PACK-DESIGN/, "1", "500");
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const po = (await poRepo.get((await savedInvoice("PB/EDGE/1"))!.poId))!;
    expect(po).toMatchObject({ companyId: "co-sg", deliverToId: "loc-sg" });
    expect(po.number).toMatch(/^PO-SG-\d{6}$/);
  });
});

describe("GRNI without services", () => {
  it("leaves out done-unbilled and partly-done service lines but still lists a goods line", async () => {
    await open();
    await addLine(0, /SVC-PACK-DESIGN/, "1", "500");
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const service = (await poRepo.get((await savedInvoice("PB/EDGE/1"))!.poId))!;
    const unbilled = (po: PurchaseOrder, over: Partial<PurchaseOrder>): PurchaseOrder => ({ ...po, ...over, lines: po.lines.map((l) => ({ ...l, invoicedQty: 0 })) });
    const doneService = unbilled(service, {});
    const partlyService = unbilled(service, { id: "po-svc-partly", number: "PO-IN-999998", status: "partly-received" });
    const goods = unbilled(service, { id: "po-goods", number: "PO-IN-999999", kind: undefined });
    const rows = grniRows([doneService, partlyService, goods], fx as never, "2026-12-10");
    expect(rows.map((r) => r.poId)).toEqual(["po-goods"]);
    expect(rows[0]).toMatchObject({ qty: 1, valueMinor: 50000 });
  });
});
