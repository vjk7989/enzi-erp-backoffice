import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openInvoices, unusedMinor } from "@enzi/domain/finance/receivables";
import { onHand } from "@enzi/domain/stock/ledger";
import { localToday } from "@enzi/domain/dates";
import { AppProviders } from "@/src/data/providers";
import { receiptRepo } from "@/src/modules/money/receivables/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { businessRepo } from "../business-customers/data";
import { creditNoteRepo, taxInvoiceRepo } from "../tax-invoices/data";
import { businessOrderRepo, useCreateBusinessOrder, useDeliver, useGoodsBack } from "./data";
import { BusinessOrderDetail } from "./detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeEach(() => localStorage.clear());

const EVERY = { pageSize: Number.MAX_SAFE_INTEGER };
const stock = async () => (await ledgerRepo.list(EVERY)).items;
const notes = async () => (await creditNoteRepo.list(EVERY)).items.filter((n) => !n.id.startsWith("cn-seed"));
const AT = { locationId: "loc-bhiwandi", ownerId: "co-in" };

async function delivered(qty: number) {
  const rows = await stock();
  const skuId = rows.find((m) => onHand(rows, { ...AT, skuId: m.skuId, state: "ready" }) > qty + 2)!.skuId;
  await businessRepo.update("bc-001", { creditLimit: 10_000_000 });
  const create = renderHook(() => useCreateBusinessOrder(), { wrapper: AppProviders }).result;
  const made = await create.current({ customerId: "bc-001", poRef: "", lines: [{ skuId, qty, unitPrice: 800 }] });
  if (!made.ok) throw new Error(made.error);
  const deliver = renderHook(() => useDeliver(), { wrapper: AppProviders }).result;
  const sent = await deliver.current(made.id, { lines: [{ skuId, qty }], ewb: { vehicleNo: "MH04AB1234", distanceKm: "40", ewbNo: "123456789012" }, overLimitReason: "" });
  if (!sent.ok) throw new Error(sent.error);
  return { id: made.id, skuId, invoiceId: sent.invoiceId, deliveryId: (await businessOrderRepo.get(made.id))!.deliveries[0]!.id };
}

const pay = (invoiceId: string, amountMinor: number) =>
  receiptRepo.createWithId("rct-000001", { number: "RCT-000001", customerId: "bc-001", kind: "receipt", on: localToday(), amountMinor, ledgerCode: "1100", allocations: [{ invoiceId, amountMinor }] });

const open = async (invoiceId: string) =>
  openInvoices((await taxInvoiceRepo.list(EVERY)).items, await notes(), (await receiptRepo.list(EVERY)).items, localToday()).find((i) => i.id === invoiceId)!;

const hook = () => renderHook(() => useGoodsBack(), { wrapper: AppProviders }).result;

describe("goods back", () => {
  it("frees the money of a paid invoice, sorts good from damaged, and makes one note after a half save and a double click", async () => {
    const { id, skuId, invoiceId, deliveryId } = await delivered(10);
    const total = (await open(invoiceId)).totalMinor;
    await pay(invoiceId, total);
    const ready = onHand(await stock(), { ...AT, skuId, state: "ready" });
    const back = hook();
    const input = { lines: [{ skuId, qty: 4, good: true }], note: "" };
    const update = vi.spyOn(businessOrderRepo, "update").mockRejectedValueOnce(new Error("disk full"));
    await expect(back.current(id, deliveryId, input)).rejects.toThrow("disk full");
    update.mockRestore();
    const moved = (await stock()).length;
    expect((await back.current(id, deliveryId, { lines: [{ skuId, qty: 4, good: false }], note: "" })).ok).toBe(false);
    const results = await Promise.all([back.current(id, deliveryId, input), back.current(id, deliveryId, input)]);
    expect(results.map((r) => r.ok)).toEqual([true, true]);
    expect((await stock()).length).toBe(moved);
    expect(await notes()).toHaveLength(1);
    expect(onHand(await stock(), { ...AT, skuId, state: "ready" })).toBe(ready + 4);
    expect((await open(invoiceId)).openMinor).toBe(0);
    expect(unusedMinor((await receiptRepo.get("rct-000001"))!)).toBe((total * 4) / 10);
    const saved = (await businessOrderRepo.get(id))!;
    expect(saved.deliveries[0]!.returns).toHaveLength(1);
    expect(saved.lines[0]).toMatchObject({ shippedQty: 10, returnedQty: 4, reservedQty: 0 });
    expect(await back.current(id, deliveryId, { lines: [{ skuId, qty: 7, good: true }], note: "" })).toMatchObject({ ok: false });
  });

  it("refuses on a written-off invoice and changes nothing", async () => {
    const { id, skuId, invoiceId, deliveryId } = await delivered(3);
    const amountMinor = (await open(invoiceId)).openMinor;
    await receiptRepo.createWithId("rct-000001", { number: "RCT-000001", customerId: "bc-001", kind: "write-off", on: localToday(), amountMinor, ledgerCode: "6600", note: "gone", allocations: [{ invoiceId, amountMinor }] });
    const moved = (await stock()).length;
    const res = await hook().current(id, deliveryId, { lines: [{ skuId, qty: 1, good: true }], note: "" });
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("write-off") });
    expect(await notes()).toHaveLength(0);
    expect((await stock()).length).toBe(moved);
  });

  it("takes goods back from the screen", async () => {
    const { id, deliveryId } = await delivered(3);
    render(<BusinessOrderDetail id={id} />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: `Goods back from ${deliveryId}` }));
    fireEvent.change(screen.getByLabelText(/Pieces back of/), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Take goods back" }));
    await waitFor(async () => expect(await notes()).toHaveLength(1));
  });
});

describe("deliveries of an order", () => {
  it("lists each delivery with its tax invoice, what came back and the credit note", async () => {
    const { id, skuId, invoiceId, deliveryId } = await delivered(3);
    await hook().current(id, deliveryId, { lines: [{ skuId, qty: 1, good: true }], note: "" });
    render(<BusinessOrderDetail id={id} />, { wrapper: AppProviders });
    const invoice = (await taxInvoiceRepo.get(invoiceId))!;
    const note = (await notes())[0]!;
    expect(await screen.findByRole("link", { name: invoice.number })).toHaveAttribute("href", `/selling/tax-invoices/view?id=${invoiceId}`);
    expect(screen.getByRole("link", { name: note.number })).toHaveAttribute("href", `/selling/credit-notes/view?id=${note.id}`);
    const cells = within(within(screen.getByRole("table", { name: "Deliveries" })).getAllByRole("row")[1]!).getAllByRole("cell").map((c) => c.textContent);
    expect([cells[0], cells[2], cells[4]]).toEqual([deliveryId, "3", "1"]);
  });
});
