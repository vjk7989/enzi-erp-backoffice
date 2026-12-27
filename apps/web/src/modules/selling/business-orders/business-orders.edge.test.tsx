// E25.5 edge cases on the stored data and the screens: the example, two saves at once, refusals, bins, rights, web lists. Amounts worked out by hand.
import type { BusinessOrder } from "@enzi/domain/sales/business-order";
import { onHand, type Movement, type NewMovement } from "@enzi/domain/stock/ledger";
import { fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { ordersToPick } from "@/src/modules/warehouse/order-picks/data";
import { recordHref } from "@/src/shell/links";
import { areaForPath } from "@/src/shell/nav";
import { businessRepo } from "../business-customers/data";
import { BusinessCustomerDetail } from "../business-customers/detail";
import { orderRepo, useCreateOrder, type NewOrder } from "../orders/data";
import { OrderList } from "../orders/orders-list";
import { unshippedOrders } from "../reports/aggregate";
import { businessOrderRepo, useBusinessOrderAction, useCreateBusinessOrder, type NewBusinessOrder } from "./data";
import { BusinessOrderDetail } from "./detail";
import { BusinessOrderForm } from "./form";
import { BusinessOrderList } from "./list";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const FOUNDER = "usr-sujith";
const SUPPORT = "usr-neha";
const WAREHOUSE = "usr-rajesh";
const STORE = "usr-priya";
const FINANCE = "usr-farah";
const SKU = "sku-pace-tee-bone-m";
const EVERY = { pageSize: Number.MAX_SAFE_INTEGER };
const PLACE = { skuId: SKU, locationId: "loc-bhiwandi", ownerId: "co-in" };

const ledger = async () => (await ledgerRepo.list(EVERY)).items as Movement[];
const orders = async () => (await businessOrderRepo.list(EVERY)).items;
const onlyOrder = async () => {
  const all = await orders();
  expect(all).toHaveLength(1);
  return all[0]!;
};
const count = async (state: "ready" | "reserved") => onHand(await ledger(), { ...PLACE, state });
const inBin = async (state: "ready" | "reserved", binId: string) => onHand((await ledger()).filter((m) => (m.binId ?? "") === binId), { ...PLACE, state });

/** Sets the SKU in Bhiwandi to exactly these ready pieces per bin ("" is no bin) and nothing set aside. */
async function stockIs(bins: Record<string, number>) {
  const now = await ledger();
  const mine = now.filter((m) => m.skuId === SKU && m.locationId === PLACE.locationId && m.ownerId === PLACE.ownerId && (m.state === "ready" || m.state === "reserved"));
  const row = (state: "ready" | "reserved", binId: string, lotId: string, qty: number): NewMovement => ({ ...PLACE, at: "2026-12-27T00:00:00.000Z", by: "test", kind: "opening", state, qty, ...(binId ? { binId } : {}), ...(lotId ? { lotId } : {}) });
  const sums = new Map<string, number>();
  for (const m of mine) sums.set(`${m.state}|${m.binId ?? ""}|${m.lotId ?? ""}`, (sums.get(`${m.state}|${m.binId ?? ""}|${m.lotId ?? ""}`) ?? 0) + m.qty);
  const rows = [...sums].filter(([, q]) => q !== 0).map(([k, q]) => row(k.split("|")[0] as "ready", k.split("|")[1]!, k.split("|")[2]!, -q));
  for (const [binId, qty] of Object.entries(bins)) rows.push(row("ready", binId, "", qty));
  await ledgerRepo.append(rows);
}

function hooks(userId = FOUNDER) {
  localStorage.setItem(SESSION_KEY, userId);
  const { result } = renderHook(() => ({ create: useCreateBusinessOrder(), act: useBusinessOrderAction(), web: useCreateOrder() }), { wrapper: AppProviders });
  return result.current;
}
const input = (qty: number, over: Partial<NewBusinessOrder> = {}): NewBusinessOrder => ({ customerId: "bc-001", poRef: "", lines: [{ skuId: SKU, qty, unitPrice: 800 }], ...over });
const webInput = (qty: number): NewOrder => ({
  phone: "9800010004",
  shipTo: { name: "Demo Buyer", line: "12 Demo Road", city: "Pune", stateCode: "MH", pin: "411001" },
  lines: [{ skuId: SKU, qty }],
  method: "upi",
  points: 0,
  credit: 0,
});
/** Stores an order as it is, without touching the stock. */
const put = (number: string, line: Partial<BusinessOrder["lines"][number]>, customerId = "bc-001") =>
  businessOrderRepo.createWithId(`bo-${number}`, {
    number,
    customerId,
    lines: [{ skuId: SKU, qty: 100, unitPrice: 800, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...line }],
    deliveries: [],
    history: [],
  });

const pick = async (label: string, option: string) => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  push.mockClear();
});

describe("the example of the epic", () => {
  it("100 ordered with 82 ready sets 80 aside and leaves 20 waiting; after 80 delivered, cancelling 20 on the page closes it as delivered", async () => {
    await stockIs({ "": 82 });
    expect((await hooks().create(input(100))).ok).toBe(true);
    const o = await onlyOrder();
    expect(o.lines[0]).toMatchObject({ qty: 100, reservedQty: 80, shippedQty: 0, cancelledQty: 0 });
    expect([await count("ready"), await count("reserved")]).toEqual([2, 80]);
    expect(o.history.map((h) => h.text)).toEqual(["Took the order.", "Set aside 80 of 100 pieces."]);

    await businessOrderRepo.update(o.id, { lines: [{ ...o.lines[0]!, reservedQty: 0, shippedQty: 80 }] });
    renderAs(<BusinessOrderDetail id={o.id} />);
    expect(await screen.findByText("Part delivered")).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText(/^Cancel pieces of/), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel pieces" }));
    await waitFor(() => expect(screen.queryByText("Part delivered")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Cancel pieces" })).not.toBeInTheDocument();
    expect((await onlyOrder()).lines[0]).toMatchObject({ qty: 100, shippedQty: 80, cancelledQty: 20 });
    expect(await count("ready")).toBe(2);
  });
});

describe("two saves at once", () => {
  it.each([
    ["web order first", true],
    ["business order first", false],
  ])("a web order and a business order for the last 3 free pieces: %s, and only 3 are set aside in all", async (_what, webFirst) => {
    await stockIs({ "": 5 }); // 5 ready less 2 kept back = 3 free
    const { create, web } = hooks();
    const saves = webFirst ? [web(webInput(3)), create(input(3))] : [create(input(3)), web(webInput(3))];
    const results = await Promise.all(saves);
    expect(results.map((r) => r.ok)).toEqual([true, true]);
    const [first, second] = results.map((r) => (r.ok ? r.id : ""));
    const webOrder = (await orderRepo.get(webFirst ? first! : second!))!;
    const business = await onlyOrder();
    expect([webOrder.lines[0]!.reservedQty, business.lines[0]!.reservedQty]).toEqual(webFirst ? [3, 0] : [0, 3]);
    expect([await count("ready"), await count("reserved")]).toEqual([2, 3]);
  });

  it("two cancels of 6 of the same 10 pieces: the second is refused and only 6 go back", async () => {
    await stockIs({ "": 12 });
    const { create, act } = hooks();
    await create(input(10));
    const { id } = await onlyOrder();
    const cancel = { kind: "cancel" as const, cancels: [{ line: 0, qty: 6 }] };
    expect((await Promise.all([act(id, cancel), act(id, cancel)])).map((r) => r.ok)).toEqual([true, false]);
    expect((await onlyOrder()).lines[0]).toMatchObject({ cancelledQty: 6, reservedQty: 4 });
    expect([await count("ready"), await count("reserved")]).toEqual([8, 4]);
  });
});

describe("a refusal writes nothing", () => {
  it("wrong customer, wrong line or no right: no order and no stock movement", async () => {
    await stockIs({ "": 12 });
    await businessRepo.update("bc-003", { active: false });
    const before = (await ledger()).length;
    const line = input(1).lines[0]!;
    const { create } = hooks();
    const bad: Partial<NewBusinessOrder>[] = [
      { customerId: "" },
      { customerId: "bc-999" },
      { customerId: "bc-003" },
      { lines: [] },
      { lines: [{ ...line, skuId: "" }] },
      { lines: [line, { ...line, skuId: "sku-unknown" }] },
      { lines: [line, { ...line }] },
      { lines: [{ ...line, qty: 0 }] },
      { lines: [{ ...line, unitPrice: 0 }] },
    ];
    for (const over of bad) expect(await create(input(1, over)), JSON.stringify(over)).toMatchObject({ ok: false, error: expect.stringMatching(/\.$/) });
    for (const user of [STORE, WAREHOUSE, FINANCE]) expect((await hooks(user).create(input(1))).ok, user).toBe(false);
    expect(await orders()).toEqual([]);
    expect((await ledger()).length).toBe(before);
  });

  it("when the ledger refuses, neither a new order nor a cancel is saved", async () => {
    await stockIs({ "": 12 });
    const { create, act } = hooks();
    await create(input(4));
    const saved = await onlyOrder();
    vi.spyOn(ledgerRepo, "append").mockRejectedValue(new Error("no"));
    expect((await create(input(4))).ok).toBe(false);
    expect((await act(saved.id, { kind: "cancel", cancels: [{ line: 0, qty: 1 }] })).ok).toBe(false);
    expect(await onlyOrder()).toEqual(saved);
  });
});

describe("cancel and set stock aside", () => {
  it("cancelling everything gives the pieces back to ready in the bins they were taken from", async () => {
    const bins = { "": 4, "A-02-01": 10, "B-01-01": 6 };
    await stockIs(bins);
    const { create, act } = hooks(SUPPORT);
    await create(input(18));
    expect(await count("reserved")).toBe(18);
    const { id } = await onlyOrder();
    expect((await act(id, { kind: "cancel", cancels: [{ line: 0, qty: 18 }] })).ok).toBe(true);
    for (const [bin, qty] of Object.entries(bins)) expect(await inBin("ready", bin), bin || "no bin").toBe(qty);
    expect(await count("reserved")).toBe(0);
  });

  it("the warehouse sets waiting pieces aside once stock is there, customer service does not, and a double press takes them once", async () => {
    await stockIs({ "": 2 });
    await hooks(SUPPORT).create(input(5));
    const { id } = await onlyOrder();
    expect((await onlyOrder()).lines[0]!.reservedQty).toBe(0);
    expect(await hooks(WAREHOUSE).act(id, { kind: "reserve" })).toMatchObject({ ok: false }); // nothing free yet
    await stockIs({ "": 20 });
    expect((await hooks(SUPPORT).act(id, { kind: "reserve" })).ok).toBe(false);
    expect((await hooks(STORE).act(id, { kind: "reserve" })).ok).toBe(false);
    expect(await count("reserved")).toBe(0);

    renderAs(<BusinessOrderDetail id={id} />, WAREHOUSE);
    const button = await screen.findByRole("button", { name: "Set stock aside" });
    expect(screen.queryByRole("button", { name: "Cancel pieces" })).not.toBeInTheDocument();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Set stock aside" })).not.toBeInTheDocument());
    expect([await count("ready"), await count("reserved")]).toEqual([15, 5]);
    expect((await onlyOrder()).history.filter((h) => h.text === "Set aside 5 pieces.")).toHaveLength(1);
  });

  it("store staff read the list and the page but get no button, and the cancel itself is refused", async () => {
    await put("BO-000001", { reservedQty: 10 });
    const list = renderAs(<BusinessOrderList />, STORE);
    expect(await screen.findByRole("link", { name: "BO-000001" })).toHaveAttribute("href", "/selling/business-orders/view?id=bo-BO-000001");
    expect(screen.queryByRole("link", { name: "New business order" })).not.toBeInTheDocument();
    list.unmount();
    renderAs(<BusinessOrderDetail id="bo-BO-000001" />, STORE);
    expect(await screen.findByRole("heading", { name: "BO-000001" })).toBeInTheDocument();
    for (const name of ["Set stock aside", "Cancel pieces"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    expect((await hooks(STORE).act("bo-BO-000001", { kind: "cancel", cancels: [{ line: 0, qty: 1 }] })).ok).toBe(false);
    expect((await onlyOrder()).lines[0]!.cancelledQty).toBe(0);
  });
});

describe("where business orders show", () => {
  it("not in web orders, orders not shipped or online picks", async () => {
    const seen = async () => {
      const web = (await orderRepo.list(EVERY)).items;
      return { web: web.map((o) => o.id), unshipped: unshippedOrders(web, () => "reserved", "2027-01-31", "", "").length, picks: ordersToPick(web, []).map((p) => p.order.id) };
    };
    await stockIs({ "": 12 });
    const before = await seen();
    expect((await hooks().create(input(10))).ok).toBe(true);
    expect(await count("reserved")).toBe(10);
    expect(await seen()).toEqual(before);
    renderAs(<OrderList />);
    await screen.findAllByRole("link", { name: /^ENZ-/ });
    expect(screen.queryByText(/BO-0/)).not.toBeInTheDocument();
  });

  it("the list opens on open and part delivered orders, and counts and values only what was not cancelled", async () => {
    await put("BO-000001", { reservedQty: 80 });
    await put("BO-000002", { shippedQty: 80, cancelledQty: 15 }); // 85 left x 800 = 68,000
    await put("BO-000003", { shippedQty: 80, cancelledQty: 20 });
    await put("BO-000004", { cancelledQty: 100 });
    renderAs(<BusinessOrderList />, FINANCE);
    await screen.findByRole("link", { name: "BO-000002" });
    const numbers = () => screen.getAllByRole("link", { name: /^BO-/ }).map((a) => a.textContent);
    expect(numbers()).toEqual(["BO-000002", "BO-000001"]);
    const row = within(screen.getByRole("link", { name: "BO-000002" }).closest("tr")!);
    expect(row.getByText("85")).toBeInTheDocument();
    expect(row.getByText("₹68,000.00")).toBeInTheDocument();
    expect(await row.findByText("Sample Traders")).toBeInTheDocument();
  });

  it("the customer's page lists only their orders, and a new number follows the highest one", async () => {
    await put("BO-000007", {});
    await put("BO-000003", {}, "bc-002");
    renderAs(<BusinessCustomerDetail id="bc-001" />);
    const section = within(await screen.findByRole("region", { name: "Orders" }));
    expect((await section.findAllByRole("link")).map((a) => a.textContent)).toEqual(["BO-000007"]);
    await hooks().create(input(1));
    expect((await orders()).map((o) => o.number).sort()).toEqual(["BO-000003", "BO-000007", "BO-000008"]);
  });

  it("the record link stays in Selling and keeps an awkward id whole", () => {
    const href = recordHref("business-orders", "a/b?c#d");
    expect(new URL(href, "http://x").pathname).toBe("/selling/business-orders/view");
    expect(new URL(href, "http://x").searchParams.get("id")).toBe("a/b?c#d");
    expect(areaForPath(href)?.area).toBe("selling");
  });
});

describe("the form", () => {
  const totals = () => screen.getByText(/^Taxable value/).textContent;
  const line = async (colour: string) => {
    await pick("Style", "Pace Tee");
    await pick("Colour", colour);
    await pick("Size", "M");
  };

  it("100 at 800: CGST and SGST 2,000 each in Maharashtra, IGST 4,000 in Karnataka; a switched off customer is not offered", async () => {
    await businessRepo.update("bc-003", { active: false });
    renderAs(<BusinessOrderForm />, SUPPORT);
    await line("Bone");
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Price without GST (₹)"), { target: { value: "800" } });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Business customer" }), { key: "Enter" });
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Sample Traders", "Demo Retail Bengaluru"]);
    fireEvent.click(screen.getByRole("option", { name: "Sample Traders" }));
    await waitFor(() => expect(totals()).toBe("Taxable value ₹80,000.00 · CGST ₹2,000.00 · SGST ₹2,000.00 · Total ₹84,000.00"));
    expect(screen.getByText(/Credit limit ₹1,00,000\.00, 30 days to pay/)).toBeInTheDocument();
    await pick("Business customer", "Demo Retail Bengaluru");
    await waitFor(() => expect(totals()).toBe("Taxable value ₹80,000.00 · IGST ₹4,000.00 · Total ₹84,000.00"));
    // the low rate holds up to and including 2,500 a piece: 2,50,000 at 5% and 2,60,000 at 18%
    fireEvent.change(screen.getByLabelText("Price without GST (₹)"), { target: { value: "2,500" } });
    expect(totals()).toBe("Taxable value ₹2,50,000.00 · IGST ₹12,500.00 · Total ₹2,62,500.00");
    fireEvent.change(screen.getByLabelText("Price without GST (₹)"), { target: { value: "2600" } });
    expect(totals()).toBe("Taxable value ₹2,60,000.00 · IGST ₹46,800.00 · Total ₹3,06,800.00");
  });

  it("a second row of the same style takes over the price, and the same SKU twice is refused with nothing saved", async () => {
    renderAs(<BusinessOrderForm />);
    await pick("Business customer", "Sample Traders");
    await line("Bone");
    fireEvent.change(screen.getByLabelText("Price without GST (₹)"), { target: { value: "799.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Add a line" }));
    const second = async (label: string, option: string) => {
      fireEvent.keyDown(screen.getAllByRole("combobox", { name: label })[1]!, { key: "Enter" });
      fireEvent.click(await screen.findByRole("option", { name: option }));
    };
    await second("Style", "Pace Tee");
    expect(screen.getAllByLabelText("Price without GST (₹)")[1]).toHaveValue("799.50");
    await second("Colour", "Bone");
    await second("Size", "M");
    fireEvent.click(screen.getByRole("button", { name: "Save order" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("on two lines");
    expect(await orders()).toEqual([]);
    expect(push).not.toHaveBeenCalled();
  });

  it("pressing Save twice stores one order and opens it", async () => {
    await stockIs({ "": 12 });
    renderAs(<BusinessOrderForm />, SUPPORT);
    await pick("Business customer", "Sample Traders");
    await line("Bone");
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Price without GST (₹)"), { target: { value: "799.50" } });
    const save = screen.getByRole("button", { name: "Save order" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const o = await onlyOrder();
    expect(push).toHaveBeenCalledWith(`/selling/business-orders/view?id=${o.id}`);
    expect(o.lines[0]).toMatchObject({ skuId: SKU, qty: 3, unitPrice: 799.5, reservedQty: 3 });
    expect(await count("reserved")).toBe(3);
  });
});
