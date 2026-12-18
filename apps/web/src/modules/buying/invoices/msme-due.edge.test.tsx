// E10.3 edges (R6): MSME pay-by default, cap and refusal on the supplier invoice form.
// Seeds: PO-IN-000202 Metro Net 30, GRN posted 24 Nov 2026 · PO-IN-000210 PackCraft, GRN posted 1 Dec 2026 ·
// PO-IN-000208 Shree Net 45, GRN posted 2 Dec 2026 · PO-SG-000001 Valbiella (Italy), GRN posted 2 Dec 2026.
import { configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "../purchase-orders/test-utils";
import { poRepo } from "../purchase-orders/data";
import { receiptRepo } from "../receipts/data";
import { supplierRepo } from "../suppliers/data";
import { invoiceRepo } from "./data";
import { InvoiceForm } from "./invoice-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const FARAH = "usr-farah";
const MICRO = { msme: "micro" as const, udyam: "UDYAM-MH-19-0012345" };

const at = (y: number, m: number, d: number) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(y, m - 1, d, 9, 0, 0) });
const count = async () => (await invoiceRepo.list({ pageSize: 10_000 })).items.length;
const dueInput = () => screen.getByLabelText("Due date") as HTMLInputElement;

const open = async (poId: string) => {
  search = `po=${poId}`;
  renderAs(<InvoiceForm />, FARAH);
  await screen.findByLabelText("Quantity billed, line 1");
};
const fillAndSave = async (due: string, ref = "EDGE-1") => {
  fireEvent.change(screen.getByLabelText("Quantity billed, line 1"), { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText("Number on their invoice"), { target: { value: ref } });
  fireEvent.change(dueInput(), { target: { value: due } });
  fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
};
const receiptOf = async (poId: string) => (await receiptRepo.list({ pageSize: 10_000, filters: { poId } })).items[0];
/** Adds another receipt for the order, copied from its seeded one. */
const addReceipt = async (poId: string, receivedOn: string, status: "draft" | "posted", number: string) => {
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = await receiptOf(poId);
  await receiptRepo.create({ ...rest, number, receivedOn, status });
};

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

describe("MSME due date: the form's default", () => {
  it("micro on Net 30 (worked 1): opened 25 Nov, default is the earlier date, 25 Dec, not 8 Jan", async () => {
    at(2026, 11, 25);
    await supplierRepo.update("sup-metro", MICRO);
    await open("po-in-000202");
    expect(dueInput().value).toBe("2026-12-25");
    expect(screen.getByText("Terms: Net 30 days. MSME: pay by 8 Jan at the latest.")).toBeInTheDocument();
  });

  it("micro on Net 60 (worked 2): the terms default of 24 Jan is capped at payBy, 8 Jan", async () => {
    at(2026, 11, 25);
    await supplierRepo.update("sup-metro", MICRO);
    await poRepo.update("po-in-000202", { paymentTerms: "Net 60 days" });
    await open("po-in-000202");
    expect(dueInput().value).toBe("2027-01-08");
  });

  it("a supplier with no MSME status keeps today + terms and the plain hint", async () => {
    at(2026, 11, 25);
    await supplierRepo.update("sup-metro", { msme: undefined, udyam: undefined });
    await open("po-in-000202");
    expect(dueInput().value).toBe("2026-12-25");
    expect(screen.getByText("Terms: Net 30 days.")).toBeInTheDocument();
    expect(screen.queryByText(/MSME: pay by/)).not.toBeInTheDocument();
  });
});

describe("MSME due date: the 15-day limit without Net terms (worked 3)", () => {
  beforeEach(async () => {
    at(2026, 12, 2);
    await supplierRepo.update("sup-packcraft", { msme: "small", udyam: "UDYAM-MH-17-0098765" });
    await poRepo.update("po-in-000210", { paymentTerms: "Advance" });
  });

  it("small on Advance: payBy is 16 Dec, which is also the default", async () => {
    await open("po-in-000210");
    expect(dueInput().value).toBe("2026-12-16");
    expect(screen.getByText("Terms: Advance. MSME: pay by 16 Dec at the latest.")).toBeInTheDocument();
  });

  it("17 Dec is refused with the exact sentence and nothing is saved", async () => {
    const before = await count();
    await open("po-in-000210");
    await fillAndSave("2026-12-17");
    expect(await screen.findByText("PackCraft Bhiwandi is a small enterprise (MSME), so pay by 16 Dec: 15 days after the goods arrived on 1 Dec.")).toBeInTheDocument();
    expect(await count()).toBe(before);
    expect(push).not.toHaveBeenCalled();
  });

  it("16 Dec itself saves", async () => {
    const before = await count();
    await open("po-in-000210");
    await fillAndSave("2026-12-16");
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await count()).toBe(before + 1);
  });
});

describe("MSME due date: suppliers with no limit", () => {
  it("medium (Shree, Net 45, worked 4): a far due date saves", async () => {
    at(2026, 12, 3);
    await supplierRepo.update("sup-shree", { msme: "medium", udyam: "UDYAM-GJ-22-0001234" });
    await open("po-in-000208");
    expect(dueInput().value).toBe("2027-01-17");
    await fillAndSave("2027-06-01");
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("a foreign supplier (Italy) is not limited even if marked micro (worked 5)", async () => {
    at(2026, 12, 3);
    await supplierRepo.update("sup-valbiella", MICRO);
    await open("po-sg-000001");
    expect(screen.queryByText(/MSME: pay by/)).not.toBeInTheDocument();
    await fillAndSave("2027-06-01");
    await waitFor(() => expect(push).toHaveBeenCalled());
  });
});

describe("MSME due date: which day the goods arrived", () => {
  beforeEach(async () => {
    at(2026, 12, 15);
    await supplierRepo.update("sup-metro", MICRO);
  });

  it("with no posted receipt, the invoice date counts, and changing it moves payBy", async () => {
    const grn = await receiptOf("po-in-000202");
    await receiptRepo.update(grn.id, { status: "draft" });
    await open("po-in-000202");
    fireEvent.change(screen.getByLabelText("Invoice date"), { target: { value: "2026-11-20" } });
    expect(await screen.findByText("Terms: Net 30 days. MSME: pay by 4 Jan at the latest.")).toBeInTheDocument();
    await fillAndSave("2027-01-05");
    expect(await screen.findByText("Metro Trims is a micro enterprise (MSME), so pay by 4 Jan: 45 days after the goods arrived on 20 Nov.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("with several posted receipts, the latest counts, whatever order they are stored in", async () => {
    await addReceipt("po-in-000202", "2026-12-01", "posted", "GRN-900001");
    await addReceipt("po-in-000202", "2026-11-01", "posted", "GRN-900002");
    await open("po-in-000202");
    expect(screen.getByText("Terms: Net 30 days. MSME: pay by 15 Jan at the latest.")).toBeInTheDocument();
    await fillAndSave("2027-01-16");
    expect(await screen.findByText("Metro Trims is a micro enterprise (MSME), so pay by 15 Jan: 45 days after the goods arrived on 1 Dec.")).toBeInTheDocument();
  });

  it("a later draft receipt is ignored: payBy stays 8 Jan from the posted 24 Nov", async () => {
    await addReceipt("po-in-000202", "2026-12-10", "draft", "GRN-900003");
    await open("po-in-000202");
    expect(screen.getByText("Terms: Net 30 days. MSME: pay by 8 Jan at the latest.")).toBeInTheDocument();
    expect(dueInput().value).toBe("2027-01-08");
  });

  it("a receipt of another order does not count", async () => {
    await addReceipt("po-in-000210", "2026-12-12", "posted", "GRN-900004");
    await open("po-in-000202");
    expect(screen.getByText("Terms: Net 30 days. MSME: pay by 8 Jan at the latest.")).toBeInTheDocument();
  });
});
