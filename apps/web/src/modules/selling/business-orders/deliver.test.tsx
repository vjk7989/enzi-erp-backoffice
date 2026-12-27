import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { onHand } from "@enzi/domain/stock/ledger";
import { businessRepo } from "../business-customers/data";
import { taxInvoiceRepo } from "../tax-invoices/data";
import { TaxInvoicePrint } from "../tax-invoices/tax-invoice-print";
import { businessOrderRepo, useCreateBusinessOrder, useDeliver } from "./data";
import { BusinessOrderDetail } from "./detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeEach(() => localStorage.clear());

const EVERY = { pageSize: Number.MAX_SAFE_INTEGER };
const stock = async () => (await ledgerRepo.list(EVERY)).items;
const business = async () => (await taxInvoiceRepo.list(EVERY)).items.filter((i) => i.refType === "business-delivery");

async function order(qty: number, unitPrice = 800) {
  const rows = await stock();
  const at = { locationId: "loc-bhiwandi", ownerId: "co-in" };
  const skuId = rows.find((m) => onHand(rows, { ...at, skuId: m.skuId, state: "ready" }) > 10)!.skuId;
  await businessRepo.update("bc-001", { creditLimit: 100_000 });
  const create = renderHook(() => useCreateBusinessOrder(), { wrapper: AppProviders }).result;
  const made = await create.current({ customerId: "bc-001", poRef: "PO-7", lines: [{ skuId, qty, unitPrice }] });
  if (!made.ok) throw new Error(made.error);
  return { id: made.id, skuId };
}

const none = { vehicleNo: "", distanceKm: "", ewbNo: "" };

describe("deliver", () => {
  it("delivers once on a double click and finishes a half-saved delivery without a second invoice or stock move", async () => {
    const { id, skuId } = await order(5);
    const deliver = renderHook(() => useDeliver(), { wrapper: AppProviders }).result;
    const input = { lines: [{ skuId, qty: 2 }], ewb: none, overLimitReason: "" };
    const update = vi.spyOn(businessOrderRepo, "update").mockRejectedValueOnce(new Error("disk full"));
    await expect(deliver.current(id, input)).rejects.toThrow("disk full");
    const moved = (await stock()).length;
    const results = await Promise.all([deliver.current(id, input), deliver.current(id, input)]);
    expect(results.map((r) => r.ok)).toEqual([true, true]);
    update.mockRestore();
    expect((await stock()).length).toBe(moved);
    expect(await business()).toHaveLength(1);
    const saved = (await businessOrderRepo.get(id))!;
    expect(saved.deliveries).toHaveLength(1);
    expect(saved.lines[0]).toMatchObject({ shippedQty: 2, reservedQty: 3 });
  });

  it("prints the delivery address when it differs from the billing one", async () => {
    const { id, skuId } = await order(2);
    const { billing } = (await businessRepo.get("bc-001"))!;
    await businessRepo.update("bc-001", { delivery: { ...billing, line: "Shed 9, Sample Yard" } });
    const deliver = renderHook(() => useDeliver(), { wrapper: AppProviders }).result;
    const res = await deliver.current(id, { lines: [{ skuId, qty: 2 }], ewb: none, overLimitReason: "" });
    if (!res.ok) throw new Error(res.error);
    render(<TaxInvoicePrint id={res.invoiceId} />, { wrapper: AppProviders });
    expect(await screen.findByRole("heading", { name: "Delivered to" })).toBeInTheDocument();
    expect(screen.getByText(`Shed 9, Sample Yard, ${billing.city} ${billing.pin}`)).toBeInTheDocument();
    const invoice = (await business())[0]!;
    for (const [label, day] of [["Date", invoice.date], ["Due date", invoice.dueOn!]]) {
      expect(screen.getByText(new RegExp(`^${label} \\d{1,2} \\w{3} ${day!.slice(0, 4)}$`))).toBeInTheDocument();
    }
  });

  it("does not send e-way details that are no longer shown", async () => {
    const { id } = await order(2, 30_000);
    render(<BusinessOrderDetail id={id} />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: "Deliver" }));
    fireEvent.change(await screen.findByLabelText("Vehicle number"), { target: { value: "not a number plate" } });
    fireEvent.change(screen.getByLabelText(/^Pieces of/), { target: { value: "1" } });
    await screen.findByText("Total with GST");
    const buttons = screen.getAllByRole("button", { name: "Deliver" });
    fireEvent.click(buttons[buttons.length - 1]!);
    expect(await screen.findByRole("link", { name: "Print tax invoice" })).toBeInTheDocument();
    expect((await businessOrderRepo.get(id))!.deliveries[0]!.ewb).toBeUndefined();
  });

  it("delivers from the screen and offers the print", async () => {
    const { id } = await order(3);
    render(<BusinessOrderDetail id={id} />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: "Deliver" }));
    expect(await screen.findByText("Total with GST")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: "Deliver" });
    fireEvent.click(buttons[buttons.length - 1]!);
    expect(await screen.findByRole("link", { name: "Print tax invoice" })).toBeInTheDocument();
    expect(await business()).toHaveLength(1);
  });
});
