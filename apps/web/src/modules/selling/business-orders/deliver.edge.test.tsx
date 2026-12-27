// E25.8 edge cases on the stored data and the screens: stock, tax and credit in one step. Amounts worked out by hand from section 4 of the epic.
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { onHand, type Movement, type NewMovement } from "@enzi/domain/stock/ledger";
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { cancelReceipt, saveReceipt } from "@/src/modules/money/receivables/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { hsnRepo } from "@/src/modules/stock/tax/data";
import { businessRepo } from "../business-customers/data";
import { issueCreditNote, issueTaxInvoice, taxInvoiceRepo } from "../tax-invoices/data";
import { TaxInvoiceList } from "../tax-invoices/tax-invoice-list";
import { TaxInvoicePrint } from "../tax-invoices/tax-invoice-print";
import { businessOrderRepo, useBusinessOrderAction, useCreateBusinessOrder, useDeliver, type DeliveryInput } from "./data";
import { BusinessOrderDetail } from "./detail";

const nav = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.search) }));

const FOUNDER = "usr-sujith";
const WAREHOUSE = "usr-rajesh";
const FINANCE = "usr-farah";
const SUPPORT = "usr-neha";
const AT = "2026-12-19T04:30:00.000Z"; // 10:00 in India
const SKU = "sku-pace-tee-bone-m"; // HSN 6109: 5% up to 2,500 a piece, 18% above
const PLACE = { skuId: SKU, locationId: "loc-bhiwandi", ownerId: "co-in" };
const EVERY = { pageSize: Number.MAX_SAFE_INTEGER };
const EWB = { vehicleNo: "MH04AB1234", distanceKm: "150", ewbNo: "123456789012" };
const NO_EWB = { vehicleNo: "", distanceKm: "", ewbNo: "" };
const finance = { user: { id: FINANCE, name: "Farah", role: "finance", status: "active" }, at: AT } as Ctx;

const ledger = async () => (await ledgerRepo.list(EVERY)).items as Movement[];
const count = async (state: "ready" | "reserved") => onHand(await ledger(), { ...PLACE, state });
const invoices = async () => (await taxInvoiceRepo.list(EVERY)).items.filter((i) => i.refType === "business-delivery").sort((a, b) => a.number.localeCompare(b.number));
const get = async (id: string) => (await businessOrderRepo.get(id))!;
/** All that a refusal must leave alone. */
const everything = async (id: string) => ({ order: await get(id), invoices: await invoices(), moves: (await ledger()).length });

/** Sets the SKU in Bhiwandi to exactly these ready pieces, in no bin, and nothing set aside. */
async function stockIs(qty: number) {
  const sums = new Map<string, number>();
  for (const m of await ledger()) {
    if (m.skuId !== SKU || m.locationId !== PLACE.locationId || m.ownerId !== PLACE.ownerId || (m.state !== "ready" && m.state !== "reserved")) continue;
    const key = `${m.state}|${m.binId ?? ""}|${m.lotId ?? ""}`;
    sums.set(key, (sums.get(key) ?? 0) + m.qty);
  }
  const row = (state: string, binId: string, lotId: string, n: number) => ({ ...PLACE, at: AT, by: "test", kind: "opening", state, qty: n, ...(binId ? { binId } : {}), ...(lotId ? { lotId } : {}) }) as NewMovement;
  const rows = [...sums].filter(([, q]) => q !== 0).map(([k, q]) => row(k.split("|")[0]!, k.split("|")[1]!, k.split("|")[2]!, -q));
  await ledgerRepo.append([...rows, row("ready", "", "", qty)]);
}

function hooks(userId = FOUNDER) {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => ({ create: useCreateBusinessOrder(), act: useBusinessOrderAction(), deliver: useDeliver() }), { wrapper: AppProviders }).result.current;
}
/** An order with all its pieces set aside; 2 more stay ready for the website. */
async function take(qty: number, { customerId = "bc-001", unitPrice = 800, poRef = "" } = {}) {
  await stockIs(qty + 2);
  const made = await hooks().create({ customerId, poRef, lines: [{ skuId: SKU, qty, unitPrice }] });
  if (!made.ok) throw new Error(made.error);
  expect(await count("reserved")).toBe(qty);
  return made.id;
}
const pieces = (qty: number, over: Partial<DeliveryInput> = {}): DeliveryInput => ({ lines: [{ skuId: SKU, qty }], ewb: EWB, overLimitReason: "", ...over });
const pay = async (amountMinor: number, customerId = "bc-001", uses: Record<string, number> = {}) => {
  const r = await saveReceipt({ customerId, on: "2026-12-19", amountMinor, ledgerCode: "1100", allocations: Object.entries(uses).map(([invoiceId, a]) => ({ invoiceId, amountMinor: a })) }, finance);
  if (!r.ok) throw new Error(r.error);
  return r.receipt;
};
const openDialog = async (id: string, userId: string) => {
  renderAs(<BusinessOrderDetail id={id} />, userId);
  fireEvent.click(await screen.findByRole("button", { name: "Deliver" }));
  const dialog = within(await screen.findByRole("dialog"));
  await dialog.findByText("Total with GST");
  return dialog;
};
const press = (dialog: ReturnType<typeof within>) => fireEvent.click(dialog.getByRole("button", { name: "Deliver" }));

beforeEach(() => {
  vi.restoreAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  nav.search = "";
});
afterEach(() => vi.useRealTimers());

describe("the example of the epic", () => {
  it("84,000 delivered, 50,000 paid and 10 pieces back: the second 84,000 is 9,600 over and changes nothing, until the founder gives a reason", async () => {
    const id = await take(200);
    const { deliver } = hooks(WAREHOUSE);
    expect((await deliver(id, pieces(100))).ok).toBe(true);
    const [first] = await invoices();
    expect(first).toMatchObject({ number: "MH-B-2627-000001", date: "2026-12-19", dueOn: "2027-01-18", customerId: "bc-001", refId: "BO-000001-1", totals: { taxable: 80000, cgst: 2000, sgst: 2000, igst: 0, total: 84000 } });
    expect((await get(id)).deliveries).toMatchObject([{ id: "BO-000001-1", on: "2026-12-19", invoiceId: first!.id, lines: [{ skuId: SKU, qty: 100 }], returns: [] }]);
    await pay(5_000_000, "bc-001", { [first!.id]: 5_000_000 });
    await issueCreditNote(first!, [{ skuId: SKU, hsn: "6109", description: "Tee", qty: 10, unitPrice: 800 }], "2026-12-19");

    const before = await everything(id);
    expect(await deliver(id, pieces(100))).toEqual({ ok: false, error: "This delivery is ₹9,600.00 over the credit limit of Sample Traders. Record a payment, deliver less, or ask the founder." });
    expect(await everything(id)).toEqual(before);

    expect((await hooks(FOUNDER).deliver(id, pieces(100, { overLimitReason: "Paying on Monday" }))).ok).toBe(true);
    const saved = await get(id);
    expect(saved.deliveries.map((d) => [d.id, d.overLimitReason])).toEqual([["BO-000001-1", undefined], ["BO-000001-2", "Paying on Monday"]]);
    expect(saved.history.at(-1)!.text).toContain("Paying on Monday");
    expect((await invoices()).map((i) => i.number)).toEqual(["MH-B-2627-000001", "MH-B-2627-000002"]);
    expect([await count("ready"), await count("reserved")]).toEqual([2, 0]);
  });
});

describe("a save that stops half way", () => {
  // The limit is exactly this one invoice, so counting it twice would refuse the second press.
  const atLimit = async () => {
    await businessRepo.update("bc-001", { creditLimit: 84_000 });
    return take(120);
  };
  const finished = async (id: string) => {
    expect(await invoices()).toHaveLength(1);
    expect([await count("ready"), await count("reserved")]).toEqual([2, 20]);
    const o = await get(id);
    expect(o.lines[0]).toMatchObject({ shippedQty: 100, reservedQty: 20 });
    expect(o.deliveries).toMatchObject([{ id: "BO-000001-1", on: "2026-12-19", invoiceId: (await invoices())[0]!.id }]);
  };

  it("after the invoice: other pieces are refused in one sentence, the same pieces finish it the next day with the invoice's own dates", async () => {
    const id = await atLimit();
    const { deliver } = hooks(WAREHOUSE);
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new Error("disk full"));
    expect((await deliver(id, pieces(100))).ok).toBe(false);
    expect(await invoices()).toHaveLength(1);
    const half = await everything(id);
    expect(half.order.deliveries).toEqual([]);
    for (const qty of [99, 1]) expect(await deliver(id, pieces(qty)), String(qty)).toMatchObject({ ok: false, error: expect.stringMatching(/MH-B-2627-000001.*100.*\.$/) });
    expect(await everything(id)).toEqual(half);

    vi.setSystemTime(new Date("2026-12-20T04:30:00.000Z"));
    expect((await deliver(id, pieces(100))).ok).toBe(true);
    await finished(id);
    expect((await invoices())[0]).toMatchObject({ date: "2026-12-19", dueOn: "2027-01-18" });
  });

  it("after the stock step: the pieces do not leave twice and the limit does not count the invoice twice", async () => {
    const id = await atLimit();
    const { deliver } = hooks(WAREHOUSE);
    vi.spyOn(businessOrderRepo, "update").mockRejectedValueOnce(new Error("disk full"));
    await expect(deliver(id, pieces(100))).rejects.toThrow("disk full");
    expect([await count("ready"), await count("reserved")]).toEqual([2, 20]);
    const { moves } = await everything(id);
    expect((await deliver(id, pieces(50))).ok).toBe(false);
    expect((await deliver(id, pieces(100))).ok).toBe(true);
    expect((await ledger()).length).toBe(moves);
    await finished(id);
    // the next delivery is a new one, and now the first invoice does count
    expect(await deliver(id, pieces(20))).toMatchObject({ ok: false, error: expect.stringContaining("₹16,800.00 over") });
  });

  it("pieces that are on the invoice already cannot be cancelled away: pressing Deliver again still finishes them", async () => {
    const id = await atLimit();
    const { act, deliver } = hooks(FOUNDER);
    vi.spyOn(businessOrderRepo, "update").mockRejectedValueOnce(new Error("disk full"));
    await expect(deliver(id, pieces(100))).rejects.toThrow("disk full");
    await act(id, { kind: "cancel", cancels: [{ line: 0, qty: 120 }] });
    expect(await deliver(id, pieces(100))).toMatchObject({ ok: true });
    expect((await get(id)).lines[0]).toMatchObject({ shippedQty: 100 });
  });
});

describe("two at once", () => {
  it("two different deliveries of one order get their own invoice; a third that asks for more than is left gets nothing", async () => {
    const id = await take(10);
    const { deliver } = hooks(WAREHOUSE);
    const results = await Promise.all([deliver(id, pieces(4)), deliver(id, pieces(5)), deliver(id, pieces(2))]);
    expect(results.map((r) => r.ok)).toEqual([true, true, false]);
    expect((await invoices()).map((i) => [i.refId, i.totals.total])).toEqual([["BO-000001-1", 3360], ["BO-000001-2", 4200]]); // 4 and 5 x 840
    expect((await get(id)).lines[0]).toMatchObject({ shippedQty: 9, reservedQty: 1 });
    expect([await count("ready"), await count("reserved")]).toEqual([2, 1]);
  });

  it("two orders of one customer, 42,000 each against a limit of 60,000: only the first goes", async () => {
    await businessRepo.update("bc-001", { creditLimit: 60_000 });
    await stockIs(102);
    const { create, deliver } = hooks(FOUNDER);
    const line = { skuId: SKU, qty: 50, unitPrice: 800 };
    const ids = (await Promise.all([1, 2].map(() => create({ customerId: "bc-001", poRef: "", lines: [line] })))).map((r) => (r.ok ? r.id : ""));
    const results = await Promise.all(ids.map((id) => deliver(id, pieces(50))));
    expect(results).toMatchObject([{ ok: true }, { ok: false, error: expect.stringContaining("₹24,000.00 over") }]);
    expect(await invoices()).toHaveLength(1);
    expect(await count("reserved")).toBe(50);
  });
});

describe("the limits to the paisa", () => {
  // One piece at 18%: 42,372.88 + 7,627.12 = 50,000.00; 42,372.89 + 7,627.12 = 50,000.01
  it.each([
    [42_372.88, true],
    [42_372.89, false],
  ])("a price of %s against a credit limit of 50,000 and without an e-way bill: delivered is %s", async (unitPrice, goes) => {
    await businessRepo.update("bc-001", { creditLimit: 50_000 });
    const id = await take(1, { unitPrice });
    const { deliver } = hooks(WAREHOUSE);
    const before = await everything(id);
    const bare = await deliver(id, pieces(1, { ewb: NO_EWB }));
    expect(bare.ok).toBe(goes);
    if (goes) return expect((await invoices())[0]!.totals.total).toBe(50_000);
    expect(bare).toMatchObject({ error: expect.stringContaining("e-way bill") });
    expect(await deliver(id, pieces(1))).toMatchObject({ ok: false, error: expect.stringContaining("₹0.01 over") });
    expect(await everything(id)).toEqual(before);
    await pay(1); // one paisa
    expect((await deliver(id, pieces(1))).ok).toBe(true);
    expect((await get(id)).deliveries[0]!.ewb).toEqual({ vehicleNo: "MH04AB1234", distanceKm: 150, ewbNo: "123456789012" });
  });
});

describe("the customer and the tax", () => {
  it("limit 0 and switched off after ordering: nothing goes until 84,000 is paid, then all of it does", async () => {
    const id = await take(100, { customerId: "bc-003" });
    await businessRepo.update("bc-003", { active: false });
    const { deliver } = hooks(WAREHOUSE);
    await pay(8_400_000, "bc-001"); // another customer's money does not help
    await pay(8_399_999, "bc-003");
    expect(await deliver(id, pieces(100))).toMatchObject({ ok: false, error: expect.stringContaining("₹0.01 over") });
    await pay(1, "bc-003");
    expect((await deliver(id, pieces(100))).ok).toBe(true);
    expect((await invoices())[0]).toMatchObject({ customerId: "bc-003", dueOn: "2026-12-19" }); // 0 days
  });

  it("delivered to Karnataka: IGST only, due in 15 days, and later terms leave that date alone", async () => {
    await businessRepo.update("bc-002", { creditLimit: 100_000 });
    const id = await take(100, { customerId: "bc-002" });
    expect((await hooks(WAREHOUSE).deliver(id, pieces(100))).ok).toBe(true);
    await businessRepo.update("bc-002", { termsDays: 60 });
    const [inv] = await invoices();
    expect(inv).toMatchObject({ dueOn: "2027-01-03", placeOfSupply: { stateCode: "29" }, totals: { taxable: 80000, cgst: 0, sgst: 0, igst: 4000, total: 84000 } });
  });

  it("no GST rate on the day: refused in one sentence before anything is written", async () => {
    const id = await take(5);
    const hsn = (await hsnRepo.list(EVERY)).items.find((h) => h.code === "6109")!;
    await hsnRepo.update(hsn.id, { rates: [{ from: "2027-04-01", rule: { kind: "flat", rate: 5 } }] } as never);
    const before = await everything(id);
    expect(await hooks(FOUNDER).deliver(id, pieces(5))).toMatchObject({ ok: false, error: expect.stringMatching(/6109.*\.$/) });
    expect(await everything(id)).toEqual(before);
  });

  it("a different delivery address is kept on the invoice and printed with the due date and the buyer's order number", async () => {
    const id = await take(2, { poRef: "PO-77" });
    const { deliver } = hooks(WAREHOUSE);
    await deliver(id, pieces(1));
    const { billing } = (await businessRepo.get("bc-001"))!;
    await businessRepo.update("bc-001", { delivery: { ...billing, line: "Shed 9, Sample Yard", city: "Pune", pin: "411001" } });
    await deliver(id, pieces(1));
    const [same, other] = await invoices();
    expect(same).not.toHaveProperty("deliveredTo");
    expect(other).toMatchObject({ recipient: { name: "Sample Traders", address: "21, Demo Market Road, Mumbai 400002" }, deliveredTo: "Shed 9, Sample Yard, Pune 411001" });
    await businessRepo.update("bc-001", { delivery: billing }); // a printed invoice does not change with the customer
    const print = render(<TaxInvoicePrint id={other!.id} />, { wrapper: AppProviders });
    expect(await screen.findByText("Shed 9, Sample Yard, Pune 411001")).toBeInTheDocument();
    expect(await screen.findByText(/PO-77/)).toBeInTheDocument();
    expect(screen.getByText(/^Due date 18 Jan/)).toBeInTheDocument();
    print.unmount();
    render(<TaxInvoicePrint id={same!.id} />, { wrapper: AppProviders });
    expect(await screen.findByText(/PO-77/)).toBeInTheDocument();
    expect(screen.queryByText("Delivered to")).not.toBeInTheDocument();
  });

  it("the Business filter shows series B only, and Web does not show it", async () => {
    const id = await take(1);
    await hooks(WAREHOUSE).deliver(id, pieces(1));
    const line = { skuId: "sku-1", hsn: "6109", description: "Tee", qty: 1, unitPrice: 999 };
    await issueTaxInvoice({ series: "W", locationId: "loc-bhiwandi", date: "2026-12-19", recipient: { name: "Asha Rao", address: "Pune" }, placeOfSupplyState: "MH", lines: [line], refType: "shipment", refId: "s1" });
    const web = renderAs(<TaxInvoiceList />);
    expect(await screen.findByText("MH-W-2627-000001")).toBeInTheDocument();
    expect(screen.queryByText("MH-B-2627-000001")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Business" })).toBeInTheDocument();
    web.unmount();
    nav.search = "chip=business";
    renderAs(<TaxInvoiceList />);
    expect(await screen.findByText("MH-B-2627-000001")).toBeInTheDocument();
    expect(screen.queryByText("MH-W-2627-000001")).not.toBeInTheDocument();
  });
});

describe("who may deliver", () => {
  it("finance and support get no button and are refused; the warehouse and the founder deliver", async () => {
    const id = await take(4);
    const before = await everything(id);
    for (const user of [FINANCE, SUPPORT]) {
      expect((await hooks(user).deliver(id, pieces(1))).ok, user).toBe(false);
      const page = renderAs(<BusinessOrderDetail id={id} />, user);
      expect(await screen.findByRole("heading", { name: "BO-000001" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Deliver" })).not.toBeInTheDocument();
      page.unmount();
    }
    expect(await everything(id)).toEqual(before);
    for (const user of [WAREHOUSE, FOUNDER]) expect((await hooks(user).deliver(id, pieces(1))).ok, user).toBe(true);
    expect((await get(id)).lines[0]).toMatchObject({ shippedQty: 2, reservedQty: 2 });
  });
});

describe("the dialog", () => {
  it("starts with everything set aside, shows the money, asks for the e-way bill only above 50,000, and a double click delivers once", async () => {
    const id = await take(100);
    await pay(1_000_050); // 10,000.50 ahead
    const dialog = await openDialog(id, WAREHOUSE);
    const value = (term: string) => dialog.getByText(term).nextElementSibling!.textContent;
    expect(dialog.getByLabelText(/^Pieces of/)).toHaveValue(100);
    expect(dialog.getByText(/^Take 100 ×/)).toBeInTheDocument();
    expect(value("Total with GST")).toBe("₹84,000.00");
    expect(value("Owed now")).toMatch(/^(-₹|₹-)10,000\.50$/);
    expect(value("Credit limit")).toBe("₹1,00,000.00");
    expect(value("Left of the limit")).toBe("₹1,10,000.50");
    expect(dialog.getByLabelText("Vehicle number")).toBeInTheDocument();
    press(dialog);
    expect(await dialog.findByRole("alert")).toHaveTextContent("e-way bill");
    expect(await invoices()).toEqual([]);

    fireEvent.change(dialog.getByLabelText(/^Pieces of/), { target: { value: "50" } }); // 42,000
    await waitFor(() => expect(value("Total with GST")).toBe("₹42,000.00"));
    expect(dialog.queryByLabelText("Vehicle number")).not.toBeInTheDocument();
    const button = dialog.getByRole("button", { name: "Deliver" });
    fireEvent.click(button);
    fireEvent.click(button);
    const link = await dialog.findByRole("link", { name: "Print tax invoice" });
    const [inv, ...more] = await invoices();
    expect(more).toEqual([]);
    expect(link.getAttribute("href")).toContain(inv!.id);
    expect((await get(id)).lines[0]).toMatchObject({ shippedQty: 50, reservedQty: 50 });
  });

  it("a payment recorded while it is open counts at the next press", async () => {
    await businessRepo.update("bc-001", { creditLimit: 0 });
    const id = await take(5); // 4,200
    const dialog = await openDialog(id, WAREHOUSE);
    expect(dialog.queryByLabelText("Reason for going over the limit")).not.toBeInTheDocument();
    press(dialog);
    expect(await dialog.findByRole("alert")).toHaveTextContent("₹4,200.00 over the credit limit of Sample Traders");
    expect(await invoices()).toEqual([]);
    await pay(420_000);
    press(dialog);
    expect(await dialog.findByRole("link", { name: "Print tax invoice" })).toBeInTheDocument();
    expect(await invoices()).toHaveLength(1);
  });

  it("a cheque that bounces while it is open stops the delivery, and the founder can then give the reason it asks for", async () => {
    await businessRepo.update("bc-001", { creditLimit: 0 });
    const id = await take(5);
    const receipt = await pay(420_000);
    const dialog = await openDialog(id, FOUNDER);
    expect((await cancelReceipt(receipt.id, "Bounced", finance)).ok).toBe(true);
    press(dialog);
    expect(await dialog.findByRole("alert")).toHaveTextContent("give a reason");
    expect(await invoices()).toEqual([]);
    fireEvent.change(await dialog.findByLabelText("Reason for going over the limit"), { target: { value: "New cheque today" } });
    press(dialog);
    await dialog.findByRole("link", { name: "Print tax invoice" });
    expect((await get(id)).deliveries[0]!.overLimitReason).toBe("New cheque today");
  });
});
