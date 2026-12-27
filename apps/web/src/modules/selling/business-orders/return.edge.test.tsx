// E25.10 edge cases on the stored data and the screen: credit note, receipts, stock and order together. Amounts worked out by hand from section 4 of the epic.
import { openInvoices, owedMinor, unusedMinor } from "@enzi/domain/finance/receivables";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { businessOrderStatus } from "@enzi/domain/sales/business-order";
import { onHand, type Movement, type NewMovement, type StockState } from "@enzi/domain/stock/ledger";
import { fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { cancelReceipt, receiptRepo, saveReceipt, writeOff } from "@/src/modules/money/receivables/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { businessRepo } from "../business-customers/data";
import { creditNoteRepo, taxInvoiceRepo } from "../tax-invoices/data";
import { businessOrderRepo, useCreateBusinessOrder, useDeliver, useGoodsBack, type ReturnInput } from "./data";
import { BusinessOrderDetail } from "./detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const FOUNDER = "usr-sujith";
const SUPPORT = "usr-neha";
const WAREHOUSE = "usr-rajesh";
const FINANCE = "usr-farah";
const AUDITOR = "usr-anil";
const DELIVERED = "2026-12-19T04:30:00.000Z"; // 10:00 in India
const BACK = "2026-12-24T04:30:00.000Z";
const SKU = "sku-pace-tee-bone-m"; // HSN 6109: 5%
const PLACE = { skuId: SKU, locationId: "loc-bhiwandi", ownerId: "co-in" };
const EVERY = { pageSize: Number.MAX_SAFE_INTEGER };
const as = (id: string, role: string) => ({ user: { id, name: role, role, status: "active" }, at: BACK }) as Ctx;
const finance = as(FINANCE, "finance");
const founder = as(FOUNDER, "founder");

const ledger = async () => (await ledgerRepo.list(EVERY)).items as Movement[];
const count = async (state: StockState) => onHand(await ledger(), { ...PLACE, state });
const notes = async () => (await creditNoteRepo.list(EVERY)).items.filter((x) => x.id !== "cn-seed-01").sort((a, b) => a.number.localeCompare(b.number));
const receipts = async () => (await receiptRepo.list(EVERY)).items;
const get = async (id: string) => (await businessOrderRepo.get(id))!;
const opens = async () => openInvoices((await taxInvoiceRepo.list(EVERY)).items, (await creditNoteRepo.list(EVERY)).items, await receipts(), "2026-12-24");
const openOf = async (invoiceId: string) => (await opens()).find((i) => i.id === invoiceId)!.openMinor;
const owed = async (customerId = "bc-001") => owedMinor(customerId, await opens(), await receipts());
/** All that a refusal must leave alone. */
const everything = async (id: string) => ({ order: await get(id), notes: await notes(), receipts: await receipts(), moves: (await ledger()).length });

/** Sets the SKU in Bhiwandi to exactly these ready pieces, in no bin, and nothing set aside. */
async function stockIs(qty: number) {
  const sums = new Map<string, number>();
  for (const m of await ledger()) {
    if (m.skuId !== SKU || m.locationId !== PLACE.locationId || m.ownerId !== PLACE.ownerId || (m.state !== "ready" && m.state !== "reserved")) continue;
    const key = `${m.state}|${m.binId ?? ""}|${m.lotId ?? ""}`;
    sums.set(key, (sums.get(key) ?? 0) + m.qty);
  }
  const row = (state: string, binId: string, lotId: string, n: number) => ({ ...PLACE, at: DELIVERED, by: "test", kind: "opening", state, qty: n, ...(binId ? { binId } : {}), ...(lotId ? { lotId } : {}) }) as NewMovement;
  const rows = [...sums].filter(([, q]) => q !== 0).map(([k, q]) => row(k.split("|")[0]!, k.split("|")[1]!, k.split("|")[2]!, -q));
  await ledgerRepo.append([...rows, row("ready", "", "", qty)]);
}

function hooks(userId = FOUNDER) {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => ({ create: useCreateBusinessOrder(), deliver: useDeliver(), back: useGoodsBack() }), { wrapper: AppProviders }).result.current;
}
const deliver = async (id: string, qty: number) => {
  const sent = await hooks().deliver(id, { lines: [{ skuId: SKU, qty }], ewb: { vehicleNo: "MH04AB1234", distanceKm: "150", ewbNo: "123456789012" }, overLimitReason: "" });
  if (!sent.ok) throw new Error(sent.error);
  return sent.invoiceId;
};
/** An order delivered on 19 December in these parts; 2 pieces stay ready (kept back for the website). It is 24 December afterwards. */
async function delivered(parts: number[], { customerId = "bc-001", unitPrice = 800 } = {}) {
  const qty = parts.reduce((s, x) => s + x, 0);
  await stockIs(qty + 2);
  await businessRepo.update(customerId, { creditLimit: 1_000_000 });
  const made = await hooks().create({ customerId, poRef: "", lines: [{ skuId: SKU, qty, unitPrice }] });
  if (!made.ok) throw new Error(made.error);
  const invoiceIds: string[] = [];
  for (const part of parts) invoiceIds.push(await deliver(made.id, part));
  vi.setSystemTime(new Date(BACK));
  return { id: made.id, invoiceIds, deliveryIds: (await get(made.id)).deliveries.map((d) => d.id) };
}
const pieces = (qty: number, good = true, note = ""): ReturnInput => ({ lines: [{ skuId: SKU, qty, good }], note });
const pay = async (amountMinor: number, invoiceId: string, on = "2026-12-20") => {
  const r = await saveReceipt({ customerId: "bc-001", on, amountMinor, ledgerCode: "1100", allocations: [{ invoiceId, amountMinor }] }, finance);
  if (!r.ok) throw new Error(r.error);
  return r.receipt.id;
};
const unused = async (id: string) => unusedMinor((await receiptRepo.get(id))!);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(DELIVERED) });
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("section 4: money", () => {
  it("10 of 100 back is a credit note of 8,400 at the invoice's price and rate, and leaves 25,600 open after 50,000 paid", async () => {
    const { id, invoiceIds, deliveryIds } = await delivered([100]);
    const receipt = await pay(5_000_000, invoiceIds[0]!);
    expect(await hooks(SUPPORT).back(id, deliveryIds[0]!, pieces(10))).toEqual({ ok: true, number: "MH-CN-2627-00002", total: 8400 });
    const [note, ...others] = await notes();
    expect(others).toEqual([]);
    const invoice = (await taxInvoiceRepo.get(invoiceIds[0]!))!;
    expect(note).toMatchObject({ date: "2026-12-24", originalInvoiceNumber: invoice.number, originalInvoiceDate: "2026-12-19", totals: { taxable: 8000, cgst: 200, sgst: 200, igst: 0, total: 8400 } });
    expect([await openOf(invoiceIds[0]!), await owed(), await unused(receipt)]).toEqual([2_560_000, 2_560_000, 0]);
    expect((await get(id)).deliveries[0]!.returns).toEqual([{ id: `${deliveryIds[0]}-R1`, on: "2026-12-24", lines: [{ skuId: SKU, qty: 10, good: true }], creditNoteId: note!.id }]);
  });

  it("a buyer in Karnataka gets IGST back: 400 on 8,000", async () => {
    const { id, deliveryIds } = await delivered([100], { customerId: "bc-002" });
    expect((await hooks().back(id, deliveryIds[0]!, pieces(10))).ok).toBe(true);
    expect((await notes())[0]!.totals).toEqual({ taxable: 8000, cgst: 0, sgst: 0, igst: 400, total: 8400 });
  });

  it("three single returns of 3 at 333.33 credit 350.00, 350.00 and 349.99: the last piece takes the rest and nothing stays open", async () => {
    // 999.99 and 5% = 49.9995, so 50.00: invoice 1,049.99; a third of the tax is 16.67, the last one 16.66
    const { id, invoiceIds, deliveryIds } = await delivered([3], { unitPrice: 333.33 });
    const { back } = hooks();
    const totals: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await back(id, deliveryIds[0]!, pieces(1));
      if (!r.ok) throw new Error(r.error);
      totals.push(r.total);
    }
    expect(totals).toEqual([350, 350, 349.99]);
    expect(await openOf(invoiceIds[0]!)).toBe(0);
    const made = await notes();
    const sum = (k: "cgst" | "sgst") => Math.round(made.reduce((s, x) => s + x.totals[k], 0) * 100);
    expect([sum("cgst"), sum("sgst")]).toEqual([2500, 2500]);
    expect((await get(id)).deliveries[0]!.returns.map((r) => r.id)).toEqual([1, 2, 3].map((x) => `${deliveryIds[0]}-R${x}`));
    expect((await back(id, deliveryIds[0]!, pieces(1))).ok).toBe(false);
    expect(await notes()).toHaveLength(3);
  });

  it("on an invoice paid by 60,000 and then 24,000, 40 back (33,600) free the newest money first and the invoice stays at zero", async () => {
    const { id, invoiceIds, deliveryIds } = await delivered([100]);
    const older = await pay(6_000_000, invoiceIds[0]!, "2026-12-20");
    const newer = await pay(2_400_000, invoiceIds[0]!, "2026-12-21");
    expect(await hooks().back(id, deliveryIds[0]!, pieces(40))).toMatchObject({ ok: true, total: 33600 });
    expect([await openOf(invoiceIds[0]!), await unused(newer), await unused(older)]).toEqual([0, 2_400_000, 960_000]);
    expect(await owed()).toBe(-3_360_000);
  });

  it("goods back from the second delivery credit the second invoice only", async () => {
    const { id, invoiceIds, deliveryIds } = await delivered([60, 40]);
    const { back } = hooks();
    expect((await back(id, deliveryIds[1]!, pieces(41))).ok).toBe(false);
    expect(await back(id, deliveryIds[1]!, pieces(40))).toMatchObject({ ok: true, total: 33600 });
    expect([await openOf(invoiceIds[0]!), await openOf(invoiceIds[1]!)]).toEqual([5_040_000, 0]);
    expect((await get(id)).deliveries.map((d) => d.returns.length)).toEqual([0, 1]);
  });
});

describe("write-off (R15a)", () => {
  it("is refused with nothing changed until the founder cancels the write-off; then the goods come back", async () => {
    const { id, invoiceIds, deliveryIds } = await delivered([100]);
    await pay(5_000_000, invoiceIds[0]!);
    const w = await writeOff(invoiceIds[0]!, "Closed down", founder);
    if (!w.ok) throw new Error(w.error);
    const before = await everything(id);
    const { back } = hooks();
    expect(await back(id, deliveryIds[0]!, pieces(10))).toEqual({ ok: false, error: expect.stringContaining("write-off") });
    expect(await everything(id)).toEqual(before);
    expect((await cancelReceipt(w.receipt.id, "They will pay", founder)).ok).toBe(true);
    expect((await back(id, deliveryIds[0]!, pieces(10))).ok).toBe(true);
    expect(await openOf(invoiceIds[0]!)).toBe(2_560_000);
  });

  it("a write-off of another invoice does not stop it", async () => {
    const { id, invoiceIds, deliveryIds } = await delivered([60, 40]);
    expect((await writeOff(invoiceIds[0]!, "Lost", founder)).ok).toBe(true);
    expect((await hooks().back(id, deliveryIds[1]!, pieces(1))).ok).toBe(true);
    expect([await openOf(invoiceIds[0]!), await openOf(invoiceIds[1]!)]).toEqual([0, 3_276_000]); // 33,600 - 840
  });

  it("a write-off at the same moment never leaves the invoice below zero", async () => {
    const { id, invoiceIds, deliveryIds } = await delivered([10]);
    const { back } = hooks();
    const [returned, off] = await Promise.all([back(id, deliveryIds[0]!, pieces(4)), writeOff(invoiceIds[0]!, "Lost", founder)]);
    expect(off).toMatchObject({ ok: true, receipt: { amountMinor: returned.ok ? 504_000 : 840_000 } }); // 8,400 less 3,360, or all of it
    expect(await notes()).toHaveLength(returned.ok ? 1 : 0);
    expect(await openOf(invoiceIds[0]!)).toBe(0);
  });
});

describe("a save that stopped half way", () => {
  it("note made, stock refused: other pieces are refused, and the same ones finish it, also after a write-off made in between", async () => {
    const { id, invoiceIds, deliveryIds } = await delivered([10]);
    const { back } = hooks();
    const before = await everything(id);
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new Error("disk full"));
    expect((await back(id, deliveryIds[0]!, pieces(4))).ok).toBe(false);
    const [note] = await notes();
    expect(note!.totals.total).toBe(3360);
    expect({ order: await get(id), moves: (await ledger()).length }).toEqual({ order: before.order, moves: before.moves });

    expect((await writeOff(invoiceIds[0]!, "Closed down", founder)).ok).toBe(true);
    expect(await back(id, deliveryIds[0]!, pieces(3))).toEqual({ ok: false, error: expect.stringContaining(note!.number) });
    expect((await ledger()).length).toBe(before.moves);

    vi.setSystemTime(new Date("2026-12-26T04:30:00.000Z"));
    expect(await back(id, deliveryIds[0]!, pieces(4))).toEqual({ ok: true, number: note!.number, total: 3360 });
    expect(await notes()).toEqual([note]);
    expect(await count("ready")).toBe(2 + 4);
    expect((await get(id)).deliveries[0]!.returns.map((r) => r.creditNoteId)).toEqual([note!.id]);
    expect((await get(id)).lines[0]!.returnedQty).toBe(4);
    expect(await openOf(invoiceIds[0]!)).toBe(0);
  });

  it("note made, receipt not freed: saving again frees the money once", async () => {
    const { id, invoiceIds, deliveryIds } = await delivered([10]);
    const receipt = await pay(840_000, invoiceIds[0]!);
    const { back } = hooks();
    vi.spyOn(receiptRepo, "update").mockRejectedValueOnce(new Error("disk full"));
    await expect(back(id, deliveryIds[0]!, pieces(4))).rejects.toThrow("disk full");
    expect(await count("ready")).toBe(2);
    expect((await back(id, deliveryIds[0]!, pieces(4))).ok).toBe(true);
    expect([await openOf(invoiceIds[0]!), await unused(receipt), (await notes()).length, await count("ready")]).toEqual([0, 336_000, 1, 6]);
  });

  it("after it is finished, the same pieces again are a new return with its own note and stock", async () => {
    const { id, deliveryIds } = await delivered([10]);
    const { back } = hooks();
    vi.spyOn(businessOrderRepo, "update").mockRejectedValueOnce(new Error("disk full"));
    await expect(back(id, deliveryIds[0]!, pieces(4))).rejects.toThrow("disk full");
    for (let i = 0; i < 2; i++) expect((await back(id, deliveryIds[0]!, pieces(4))).ok).toBe(true);
    expect((await notes()).map((x) => x.number)).toEqual(["MH-CN-2627-00002", "MH-CN-2627-00003"]);
    expect([await count("ready"), (await get(id)).lines[0]!.returnedQty]).toEqual([10, 8]);
  });
});

describe("two saves at once and rights", () => {
  it("6 and 5 of 10 at once: the second is refused; a double click makes one note", async () => {
    const { id, deliveryIds } = await delivered([10]);
    const { back } = hooks();
    const both = await Promise.all([back(id, deliveryIds[0]!, pieces(6)), back(id, deliveryIds[0]!, pieces(5))]);
    expect(both.map((r) => r.ok)).toEqual([true, false]);
    const twice = await Promise.all([back(id, deliveryIds[0]!, pieces(2)), back(id, deliveryIds[0]!, pieces(2))]);
    expect(twice[0]).toEqual(twice[1]);
    expect([(await notes()).length, await count("ready"), (await get(id)).lines[0]!.returnedQty]).toEqual([2, 10, 8]);
  });

  it("the warehouse and finance are refused with nothing changed, and see no button", async () => {
    const { id, deliveryIds } = await delivered([10]);
    const before = await everything(id);
    for (const user of [WAREHOUSE, FINANCE]) {
      expect((await hooks(user).back(id, deliveryIds[0]!, pieces(1))).ok).toBe(false);
      const page = renderAs(<BusinessOrderDetail id={id} />, user);
      expect(await screen.findByRole("heading", { name: before.order.number })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Goods back/ })).not.toBeInTheDocument();
      page.unmount();
    }
    expect(await everything(id)).toEqual(before);
  });
});

describe("stock", () => {
  it("good pieces can be sold at once and damaged ones not: of 3 good and 2 damaged, a new order for 5 gets 3", async () => {
    const { id, deliveryIds } = await delivered([10]);
    const { back, create } = hooks();
    const rejected = await count("rejected");
    expect((await back(id, deliveryIds[0]!, pieces(3))).ok).toBe(true);
    expect((await back(id, deliveryIds[0]!, pieces(2, false))).ok).toBe(true);
    expect([await count("ready"), (await count("rejected")) - rejected]).toEqual([5, 2]);
    const made = await create({ customerId: "bc-001", poRef: "", lines: [{ skuId: SKU, qty: 5, unitPrice: 800 }] });
    if (!made.ok) throw new Error(made.error);
    expect((await get(made.id)).lines[0]!.reservedQty).toBe(3); // 5 ready less 2 kept back
    expect(businessOrderStatus(await get(id))).toBe("delivered");
  });
});

describe("the screen", () => {
  it("refuses nothing, too many and half a piece, then takes damaged pieces once on a double click", async () => {
    const { id, deliveryIds } = await delivered([3]);
    const before = await everything(id);
    const rejected = await count("rejected");
    renderAs(<BusinessOrderDetail id={id} />, SUPPORT);
    const name = `Goods back from ${deliveryIds[0]}`;
    fireEvent.click(await screen.findByRole("button", { name }));
    const dialog = within(await screen.findByRole("dialog"));
    const save = () => fireEvent.click(dialog.getByRole("button", { name: "Take goods back" }));
    for (const typed of ["", "4", "1.5", "-1"]) {
      fireEvent.change(dialog.getByLabelText(/^Pieces back of/), { target: { value: typed } });
      expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
      save();
      expect(await dialog.findByRole("alert")).toHaveTextContent(/\S/);
      await waitFor(() => expect(dialog.getByRole("button", { name: "Take goods back" })).toBeEnabled());
    }
    expect(await everything(id)).toEqual(before);

    fireEvent.change(dialog.getByLabelText(/^Pieces back of/), { target: { value: "3" } });
    fireEvent.click(dialog.getByRole("checkbox", { name: "Damaged" }));
    save();
    save();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // All 3 are back, so there is nothing more to take.
    await waitFor(() => expect(screen.queryByRole("button", { name })).not.toBeInTheDocument());
    expect([(await notes()).length, (await count("rejected")) - rejected, await count("ready")]).toEqual([1, 3, 2]);
    const table = within(screen.getByRole("table", { name: /^1 line/ }));
    const cells = table.getAllByRole("row")[1]!;
    const heads = table.getAllByRole("columnheader").map((h) => h.textContent);
    expect(within(cells).getAllByRole("cell")[heads.indexOf("Back")]).toHaveTextContent(/^3$/);
  });
});

describe("the papers and the history on the order", () => {
  const cellsOf = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);

  it("lists two deliveries, one with goods back twice; each number opens its own paper, for everyone who may see the page", async () => {
    const { id, invoiceIds, deliveryIds } = await delivered([60, 40]);
    const { back } = hooks();
    for (const qty of [5, 3]) expect((await back(id, deliveryIds[0]!, pieces(qty, qty === 5))).ok).toBe(true);
    const [first, second] = await Promise.all(invoiceIds.map(async (x) => (await taxInvoiceRepo.get(x))!));
    const [a, b] = await notes();
    for (const user of [FINANCE, WAREHOUSE, SUPPORT, AUDITOR]) {
      const page = renderAs(<BusinessOrderDetail id={id} />, user);
      const table = within(await screen.findByRole("table", { name: "Deliveries" }));
      for (const [kind, paper] of [["tax-invoices", first!], ["tax-invoices", second!], ["credit-notes", a!], ["credit-notes", b!]] as const) {
        expect(await table.findByRole("link", { name: paper.number })).toHaveAttribute("href", `/selling/${kind}/view?id=${paper.id}`);
      }
      expect(table.getAllByRole("link")).toHaveLength(4);
      expect(table.getAllByRole("row").slice(1).map(cellsOf)).toEqual([
        [deliveryIds[0], "19 Dec", "60", first!.number, "8", `${a!.number}${b!.number}`],
        [deliveryIds[1], "19 Dec", "40", second!.number, "0", "—"],
      ]);
      expect(screen.queryAllByRole("button", { name: /^Goods back from/ })).toHaveLength(user === SUPPORT ? 2 : 0);
      page.unmount();
    }
  });

  it("has no deliveries table before the first delivery", async () => {
    await stockIs(5);
    const made = await hooks().create({ customerId: "bc-001", poRef: "", lines: [{ skuId: SKU, qty: 3, unitPrice: 800 }] });
    if (!made.ok) throw new Error(made.error);
    renderAs(<BusinessOrderDetail id={made.id} />);
    expect(await screen.findByRole("table", { name: /^1 line/ })).toBeInTheDocument();
    expect(screen.queryByText("Deliveries")).not.toBeInTheDocument();
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });

  it("shows the newest history first, also for entries of the same minute, and leaves the stored order alone", async () => {
    const { id, deliveryIds } = await delivered([6, 4]); // all at 10:00 on 19 December
    renderAs(<BusinessOrderDetail id={id} />);
    const list = (await screen.findByRole("heading", { name: "History" })).parentElement!;
    const shown = within(list).getAllByRole("listitem").map((li) => li.textContent);
    const texts = [`Delivered 4 pieces (${deliveryIds[1]}).`, `Delivered 6 pieces (${deliveryIds[0]}).`, "Set aside 10 of 10 pieces.", "Took the order."];
    expect(shown).toHaveLength(4);
    texts.forEach((text, i) => expect(shown[i]).toContain(text));
    expect((await get(id)).history.map((h) => h.text)).toEqual([...texts].reverse());
  });
});
