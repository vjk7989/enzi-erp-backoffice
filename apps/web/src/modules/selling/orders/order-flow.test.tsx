import { ValidationError } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { balance } from "@enzi/domain/sales/loyalty";
import { orderStatus, type Order } from "@enzi/domain/sales/order";
import { onHand, sellable } from "@enzi/domain/stock/ledger";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import seed from "@/src/data/seed/selling/orders.json";
import shippedSeed from "@/src/data/seed/selling/orders-shipped.json";
import styleSeed from "@/src/data/seed/stock/styles.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { creditRepo, customerRepo, pointsRepo } from "../customers/data";
import { messageRepo } from "../messages/data";
import { orderRepo } from "./data";
import { OrderDetail } from "./order-detail";
import { OrderForm } from "./order-form";
import { OrderList } from "./orders-list";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.restoreAllMocks();
});

const FOUNDER = "usr-sujith";
const SUPPORT = "usr-neha";
const WAREHOUSE = "usr-rajesh";
const AUDITOR = "usr-anil";
const MEMBER_PHONE = "9800010004"; // cus-004: member with ₹1,500 store credit
const PACE = styleSeed.find((s) => s.name === "Pace Tee")!;
const EMBER_M = "sku-pace-tee-ember-m";
const ALL = { pageSize: 100_000 };
const BASE = seed[0] as unknown as Omit<Order, "id" | "createdAt" | "updatedAt">;

const pick = async (label: string, option: RegExp | string) => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const type = async (label: string, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } });

async function fillForm(phone: string, opts: { points?: string; credit?: string } = {}) {
  await type("Customer mobile number", phone);
  await type("Ship to: name", "Demo Buyer");
  await type("Address line", "12 Demo Road");
  await type("City", "Pune");
  await pick("State", "MH");
  await type("PIN code", "411001");
  await pick("Style", "Pace Tee");
  await pick("Colour", "Ember");
  await pick("Size", "M");
  if (opts.points) await type("Points to redeem", opts.points);
  if (opts.credit) await type("Store credit to use", opts.credit);
}
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Payment succeeded (demo)" }));
const orders = async () => (await orderRepo.list(ALL)).items;
const ledger = async () => (await ledgerRepo.list(ALL)).items;
const webSellable = (m: Awaited<ReturnType<typeof ledger>>, sku: string) => sellable(m, sku, "loc-bhiwandi", { channel: "online", ownerId: "co-in" });
const SEEDED = seed.length + shippedSeed.length;
const newest = async () => (await orders()).find((o) => ![...seed, ...shippedSeed].some((s) => s.id === o.id))!;

describe("OrderForm", () => {
  it("records a member order at the member price with points and credit, ledger first, and goes to the order", async () => {
    const before = webSellable(await ledger(), EMBER_M);
    renderAs(<OrderForm />, FOUNDER);
    await fillForm(MEMBER_PHONE, { points: "5", credit: "500" });
    expect(await screen.findByText(/member prices apply/)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${before} sellable online`))).toBeInTheDocument();
    await pick("Payment method", "Card");
    submit();
    await waitFor(() => expect(push).toHaveBeenCalled());

    const o = await newest();
    expect(o.number).toBe("ENZ-100270");
    expect(push).toHaveBeenCalledWith(`/selling/orders/view?id=${o.id}`);
    const price = PACE.memberPrice!;
    expect(o.lines).toEqual([{ skuId: EMBER_M, qty: 1, unitPrice: price, reservedQty: 1, shippedQty: 0, cancelledQty: 0, returnedQty: 0 }]);
    expect(o.payment).toMatchObject({ method: "card", gatewayRef: "DEMO-PAY-100270", amount: price - 500 - 5, storeCredit: 500, points: 5 });
    expect(Date.now() - new Date(o.payment.paidAt).getTime()).toBeLessThan(60_000);
    expect(o.customerId).toBe("cus-004");

    const m = await ledger();
    expect(webSellable(m, EMBER_M)).toBe(before - 1);
    expect(onHand(m.filter((x) => x.refId === o.id), { state: "reserved" })).toBe(1);
    expect((await pointsRepo.list(ALL)).items.filter((e) => e.ref === o.number).map((e) => e.kind)).toEqual(expect.arrayContaining(["redeem", "earn"]));
    expect((await creditRepo.list(ALL)).items.find((e) => e.ref === o.number)).toMatchObject({ kind: "spend", amount: 500, customerId: "cus-004" });
    expect((await messageRepo.list(ALL)).items).toEqual([expect.objectContaining({ event: "order-confirmed", refId: o.id, customerId: "cus-004" })]);
  });

  it("refuses points still inside the return window", async () => {
    const old = balance((await pointsRepo.list(ALL)).items, "cus-004", localToday());
    await pointsRepo.create({ at: localToday(), customerId: "cus-004", kind: "earn", points: 400, ref: "BD-R-9999" });
    renderAs(<OrderForm />, FOUNDER);
    await fillForm(MEMBER_PHONE, { points: String(old + 1) });
    await pick("Payment method", "Card");
    submit();
    expect(await screen.findByText(`Only ${old} points can be used now; 400 more after the return window.`)).toBeInTheDocument();
    expect(await orders()).toHaveLength(SEEDED);
  });

  it("stores an unknown phone as a guest who pays the MRP", async () => {
    renderAs(<OrderForm />, SUPPORT);
    await fillForm("98111 22233");
    expect(await screen.findByText(/New customer: saved as a guest/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Points to redeem")).not.toBeInTheDocument();
    submit();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const o = await newest();
    expect(o.lines[0].unitPrice).toBe(PACE.mrp);
    const guest = (await customerRepo.list(ALL)).items.find((c) => c.phone === "+919811122233");
    expect(guest).toBeDefined();
    expect(guest!.member).toBeUndefined();
    expect(o.customerId).toBe(guest!.id);
  });

  it("makes one order for a double click", async () => {
    renderAs(<OrderForm />, FOUNDER);
    await fillForm(MEMBER_PHONE);
    const button = screen.getByRole("button", { name: "Payment succeeded (demo)" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await orders()).toHaveLength(SEEDED + 1);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("writes nothing when the ledger refuses", async () => {
    vi.spyOn(ledgerRepo, "append").mockRejectedValue(new ValidationError({ _: ["Not enough stock to set aside."] }));
    renderAs(<OrderForm />, FOUNDER);
    await fillForm("9822233344");
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Not enough stock to set aside.");
    expect(push).not.toHaveBeenCalled();
    expect(await orders()).toHaveLength(SEEDED);
    expect((await customerRepo.list(ALL)).items.some((c) => c.phone === "+919822233344")).toBe(false);
    expect((await messageRepo.list(ALL)).items).toEqual([]);
  });

  it("refuses points above the balance without writing anything", async () => {
    renderAs(<OrderForm />, FOUNDER);
    await fillForm(MEMBER_PHONE, { points: "100000" });
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(/points available|cannot be more than/);
    expect(await orders()).toHaveLength(SEEDED);
  });

  it("is closed to a role that may not take orders", async () => {
    renderAs(<OrderForm />, AUDITOR);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Payment succeeded (demo)" })).not.toBeInTheDocument();
  });
});

describe("OrderList", () => {
  it("offers the demo order button to those who may create orders only", async () => {
    const { unmount } = renderAs(<OrderList />, FOUNDER);
    expect(await screen.findByRole("link", { name: "Record a paid web order (demo)" })).toHaveAttribute("href", "/selling/orders/new");
    unmount();
    renderAs(<OrderList />, AUDITOR);
    await screen.findByRole("heading", { level: 1, name: "Orders" });
    expect(screen.queryByRole("link", { name: "Record a paid web order (demo)" })).not.toBeInTheDocument();
  });
});

describe("OrderDetail", () => {
  it("shows the lines, payment, customer link, stepper, history and this order's messages", async () => {
    renderAs(<OrderDetail id="ord-seed-01" />, FOUNDER);
    expect(await screen.findByRole("heading", { level: 1, name: "ENZ-100230" })).toBeInTheDocument();
    expect(screen.getByText("Pace Tee · Charcoal · XL")).toBeInTheDocument();
    expect(screen.getByText("DEMO-PAY-100230")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Progress" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toContain("/selling/customers/view?id=cus-003"));
    expect(screen.getByText(/Stock set aside: 2 pieces/)).toBeInTheDocument();
    expect(screen.getByText("No messages yet.")).toBeInTheDocument();
  });

  it("shows an unknown id as not found", async () => {
    renderAs(<OrderDetail id="ord-nope" />, FOUNDER);
    expect(await screen.findByText("We could not find this order.")).toBeInTheDocument();
  });

  it("cancels a line, puts the stock back and refunds the paid value as store credit (client to confirm)", async () => {
    renderAs(<OrderDetail id="ord-seed-01" />, SUPPORT);
    const before = webSellable(await ledger(), "sku-pace-tee-charcoal-xl");
    fireEvent.change(await screen.findByLabelText("Cancel pieces of Pace Tee · Charcoal · XL"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel lines" }));
    expect(await screen.findByRole("status")).toHaveTextContent("₹2,299.00 refunded as store credit (client to confirm).");
    const o = (await orderRepo.get("ord-seed-01"))!;
    expect(o.lines[0]).toMatchObject({ cancelledQty: 1, reservedQty: 0 });
    expect(webSellable(await ledger(), "sku-pace-tee-charcoal-xl")).toBe(before + 1);
    expect((await creditRepo.list(ALL)).items.find((e) => e.ref === "ENZ-100230")).toMatchObject({ kind: "issue", amount: 2299, customerId: "cus-003" });
  });

  it("restores spent points pro rata and refunds only what was paid in money and credit", async () => {
    const stored: Omit<Order, "id" | "createdAt" | "updatedAt"> = {
      ...BASE,
      number: "ENZ-100999",
      lines: [{ skuId: EMBER_M, qty: 2, unitPrice: 2299, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0 }],
      payment: { method: "upi", gatewayRef: "DEMO-PAY-100999", paidAt: "2026-12-11T10:00:00.000Z", amount: 4588, storeCredit: 0, points: 10 },
    };
    const row = await orderRepo.createWithId("ord-points", stored);
    await pointsRepo.create({ at: "2026-12-11", customerId: row.customerId, kind: "redeem", points: 10, ref: row.number });
    renderAs(<OrderDetail id={row.id} />, FOUNDER);
    fireEvent.change(await screen.findByLabelText("Cancel pieces of Pace Tee · Ember · M"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel lines" }));
    await screen.findByRole("status");
    const credit = (await creditRepo.list(ALL)).items.find((e) => e.ref === "ENZ-100999")!;
    expect(credit).toMatchObject({ kind: "issue", amount: 2294 });
    expect((await pointsRepo.list(ALL)).items.find((e) => e.ref === "ENZ-100999" && e.kind === "restore")).toMatchObject({ points: 5 });
  });

  it("changes a size to one that is sellable online", async () => {
    renderAs(<OrderDetail id="ord-seed-01" />, FOUNDER);
    await pick("New size for Pace Tee · Charcoal · XL", /^L \(/);
    fireEvent.click(screen.getAllByRole("button", { name: "Change size" })[0]);
    await waitFor(async () => expect((await orderRepo.get("ord-seed-01"))!.lines[0].skuId).toBe("sku-pace-tee-charcoal-l"));
    const m = await ledger();
    expect(onHand(m.filter((x) => x.refId === "ord-seed-01"), { skuId: "sku-pace-tee-charcoal-xl", state: "reserved" })).toBe(0);
    expect(onHand(m.filter((x) => x.refId === "ord-seed-01"), { skuId: "sku-pace-tee-charcoal-l", state: "reserved" })).toBe(1);
  });

  it("refuses to change or cancel a line that has been sent", async () => {
    const sent = await orderRepo.createWithId("ord-sent", {
      ...BASE,
      number: "ENZ-100998",
      lines: [{ skuId: "sku-pace-tee-charcoal-xl", qty: 2, unitPrice: 2299, reservedQty: 1, shippedQty: 1, cancelledQty: 0, returnedQty: 0 }],
    });
    renderAs(<OrderDetail id={sent.id} />, FOUNDER);
    await pick("New size for Pace Tee · Charcoal · XL", /^L \(/);
    fireEvent.click(screen.getByRole("button", { name: "Change size" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A line that has been sent cannot be changed.");
    fireEvent.change(screen.getByLabelText("Cancel pieces of Pace Tee · Charcoal · XL"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel lines" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("A line that has been sent cannot be cancelled."));
    expect((await orderRepo.get(sent.id))!.lines[0]).toMatchObject({ skuId: "sku-pace-tee-charcoal-xl", cancelledQty: 0 });
  });

  it("reserves waiting lines once stock has been added", async () => {
    const waiting = seed.find((o) => o.id === "ord-seed-10")!;
    expect(orderStatus(waiting as never)).toBe("waiting");
    renderAs(<OrderDetail id="ord-seed-10" />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Reserve waiting lines" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("There is no stock to set aside yet.");
    await ledgerRepo.append([{ at: new Date().toISOString(), skuId: "sku-pace-tee-ember-xxl", locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty: 10, kind: "opening", by: "test", refId: "t" }]);
    fireEvent.click(screen.getByRole("button", { name: "Reserve waiting lines" }));
    await waitFor(async () => expect((await orderRepo.get("ord-seed-10"))!.lines[0].reservedQty).toBe(1));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Reserve waiting lines" })).not.toBeInTheDocument());
  });

  it("hides the change and reserve buttons from roles that may not use them", async () => {
    const { unmount } = renderAs(<OrderDetail id="ord-seed-10" />, AUDITOR);
    await screen.findByRole("heading", { level: 1, name: "ENZ-100239" });
    for (const name of ["Cancel lines", "Change size", "Reserve waiting lines"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    unmount();
    const second = renderAs(<OrderDetail id="ord-seed-10" />, SUPPORT);
    await screen.findByRole("button", { name: "Cancel lines" });
    expect(screen.queryByRole("button", { name: "Reserve waiting lines" })).not.toBeInTheDocument();
    second.unmount();
    renderAs(<OrderDetail id="ord-seed-10" />, WAREHOUSE);
    await screen.findByRole("button", { name: "Reserve waiting lines" });
    expect(screen.queryByRole("button", { name: "Cancel lines" })).not.toBeInTheDocument();
  });
});

describe("fixes from round 1", () => {
  it("refuses an order id that is already stored, and an empty one", async () => {
    await expect(orderRepo.createWithId("ord-seed-01", BASE)).rejects.toMatchObject({ fieldErrors: { id: ["A record with this id already exists"] } });
    await expect(orderRepo.createWithId("  ", BASE)).rejects.toBeInstanceOf(ValidationError);
    expect(await orders()).toHaveLength(SEEDED);
  });

  it("refuses a line quantity that is not a whole number of 1 or more, writing nothing", async () => {
    renderAs(<OrderForm />, FOUNDER);
    await fillForm(MEMBER_PHONE);
    await type("Quantity", "1.5");
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a whole number of pieces, 1 or more, on every line.");
    expect(await orders()).toHaveLength(SEEDED);
  });
});
