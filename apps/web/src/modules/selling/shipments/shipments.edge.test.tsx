// S3.3.4 edge: useShipmentAction (create/pick/pack/ship/out/delivered/undelivered), the order's Fulfilment panel, the shipments
// list and the shipment view — refusals write nothing, double clicks run once, invoices once per shipment, RTO, roles, held pieces.
import { localToday, ValidationError } from "@enzi/domain";
import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import shipmentSeed from "@/src/data/seed/selling/shipments.json";
import webInvoiceSeed from "@/src/data/seed/selling/tax-invoices-web.json";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { messageRepo } from "../messages/data";
import { orderRepo, useOrderAction } from "../orders/data";
import { OrderDetail } from "../orders/order-detail";
import { OrderList } from "../orders/orders-list";
import { taxInvoiceRepo } from "../tax-invoices/data";
import { shipmentRepo, useShipmentAction, type ShipmentOp } from "./data";
import { ShipmentDetail } from "./shipment-detail";
import { ShipmentList } from "./shipments-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  window.print = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

const FOUNDER = "usr-sujith";
const WAREHOUSE = "usr-rajesh";
const SUPPORT = "usr-neha";
const READ_ONLY = ["usr-priya", "usr-farah", "usr-anil"]; // store, finance, auditor
const ALL = { pageSize: 100_000 };
const NAVY_L = "sku-base-layer-navy-l"; // ord-seed-02 (KA): 2 reserved
const TEE_XL = "sku-pace-tee-charcoal-xl"; // ord-seed-04 (DL): 2 reserved
const shipments = async () => (await shipmentRepo.list(ALL)).items;
const shipment = async (id: string) => (await shipments()).find((s) => s.id === id)!;
const ledger = async () => (await ledgerRepo.list(ALL)).items;
const invoices = async () => (await taxInvoiceRepo.list(ALL)).items;
const messages = async () => (await messageRepo.list(ALL)).items;
const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return localToday(d);
};
const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;

function actor(userId = WAREHOUSE) {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => useShipmentAction(), { wrapper }).result.current;
}
function orderActor(userId = FOUNDER) {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => useOrderAction(), { wrapper }).result.current;
}

/** Everything a refusal must leave alone. */
async function snapshot() {
  return {
    shipments: JSON.stringify(await shipments()),
    ledger: (await ledger()).length,
    invoices: (await invoices()).length,
    messages: (await messages()).length,
    orders: JSON.stringify((await orderRepo.list(ALL)).items),
  };
}

type Act = ReturnType<typeof actor>;
async function created(act: Act, orderId = "ord-seed-02", lines = [{ skuId: NAVY_L, qty: 1 }]) {
  const r = await act({ kind: "create", orderId, lines });
  if (!r.ok) throw new Error(r.error);
  return r.id!;
}
async function packed(act: Act, orderId = "ord-seed-02", lines = [{ skuId: NAVY_L, qty: 1 }]) {
  const id = await created(act, orderId, lines);
  expect(await act({ kind: "pick", id })).toMatchObject({ ok: true });
  expect(await act({ kind: "pack", id })).toMatchObject({ ok: true });
  return id;
}
const ship = (id: string, over: Partial<Extract<ShipmentOp, { kind: "ship" }>> = {}): ShipmentOp => ({ kind: "ship", id, carrier: "Delhivery", trackingNo: "DLV-9", shippedAt: localToday(), ...over });

describe("create: quantity limits (free reserved = reserved − held by other open shipments)", () => {
  it.each([
    ["more than reserved (3 of 2)", 3, /Only 2 reserved pieces of sku-base-layer-navy-l are free to ship/],
    ["zero", 0, "Ship a whole number of pieces above zero."],
    ["a negative quantity", -1, "Ship a whole number of pieces above zero."],
    ["a fractional quantity", 1.5, "Ship a whole number of pieces above zero."],
    ["NaN", Number.NaN, "Ship a whole number of pieces above zero."],
  ])("refuses %s and writes nothing", async (_n, qty, error) => {
    const act = actor();
    const before = await snapshot();
    expect(await act({ kind: "create", orderId: "ord-seed-02", lines: [{ skuId: NAVY_L, qty }] })).toEqual({ ok: false, error: typeof error === "string" ? error : expect.stringMatching(error) });
    expect(await snapshot()).toEqual(before);
  });

  it("refuses no lines, a SKU not on the order, a SKU listed twice and an unknown order", async () => {
    const act = actor();
    const before = await snapshot();
    expect(await act({ kind: "create", orderId: "ord-seed-02", lines: [] })).toEqual({ ok: false, error: "Choose what to ship." });
    expect(await act({ kind: "create", orderId: "ord-seed-02", lines: [{ skuId: TEE_XL, qty: 1 }] })).toEqual({ ok: false, error: `${TEE_XL} is not on the order.` });
    expect(await act({ kind: "create", orderId: "ord-seed-02", lines: [{ skuId: NAVY_L, qty: 1 }, { skuId: NAVY_L, qty: 1 }] })).toEqual({ ok: false, error: `${NAVY_L} is listed twice.` });
    expect(await act({ kind: "create", orderId: "ord-nope", lines: [{ skuId: NAVY_L, qty: 1 }] })).toEqual({ ok: false, error: "We could not find this order." });
    expect(await snapshot()).toEqual(before);
  });

  it("exactly the free quantity (2 of 2) is accepted as SHP-000017 in status pick, writing no stock movement", async () => {
    const act = actor();
    const stock = (await ledger()).length;
    const id = await created(act, "ord-seed-02", [{ skuId: NAVY_L, qty: 2 }]);
    expect(await shipment(id)).toMatchObject({ number: "SHP-000017", orderId: "ord-seed-02", status: "pick", lines: [{ skuId: NAVY_L, qty: 2 }], attempts: [] });
    expect((await ledger()).length).toBe(stock);
  });

  it("two open shipments on one order share the reservation: 1 + 1 pass, a third piece is refused (Only 0)", async () => {
    const act = actor();
    const a = await created(act);
    const b = await created(act);
    expect([(await shipment(a)).number, (await shipment(b)).number]).toEqual(["SHP-000017", "SHP-000018"]);
    expect(await act({ kind: "create", orderId: "ord-seed-02", lines: [{ skuId: NAVY_L, qty: 1 }] })).toEqual({ ok: false, error: expect.stringMatching(/^Only 0 reserved pieces/) });
    expect(await shipments()).toHaveLength(18);
  });

  it("a shipped shipment no longer holds pieces, but its pieces are no longer reserved either: still nothing free", async () => {
    const act = actor();
    const a = await packed(act, "ord-seed-02", [{ skuId: NAVY_L, qty: 2 }]);
    expect(await act(ship(a))).toMatchObject({ ok: true });
    expect(await act({ kind: "create", orderId: "ord-seed-02", lines: [{ skuId: NAVY_L, qty: 1 }] })).toEqual({ ok: false, error: expect.stringMatching(/^Only 0 reserved pieces/) });
  });

  it("a partly-shipped seed order (ENZ-100263) can ship its remaining reserved piece, and no more", async () => {
    const act = actor();
    const sku = "sku-shift-hoodie-ember-s";
    expect(await act({ kind: "create", orderId: "ord-seed-34", lines: [{ skuId: sku, qty: 2 }] })).toEqual({ ok: false, error: expect.stringMatching(/^Only 1 reserved pieces/) });
    const id = await created(act, "ord-seed-34", [{ skuId: sku, qty: 1 }]);
    expect((await shipment(id)).number).toBe("SHP-000017");
  });

  it("a cancelled order (nothing reserved) and a waiting order with no reservation get nothing to ship", async () => {
    const act = actor();
    expect(await act({ kind: "create", orderId: "ord-seed-05", lines: [{ skuId: "sku-drift-crew-stone-s", qty: 1 }] })).toMatchObject({ ok: false });
    expect(await act({ kind: "create", orderId: "ord-seed-10", lines: [{ skuId: "sku-pace-tee-ember-xxl", qty: 1 }] })).toEqual({ ok: false, error: expect.stringMatching(/^Only 0 reserved pieces/) });
    expect(await shipments()).toHaveLength(16);
  });
});

describe("steps out of order are refused and write nothing", () => {
  it("pick twice, pack before pick, ship before pack, out before ship, delivered/undelivered before out", async () => {
    const act = actor();
    const id = await created(act);
    let before = await snapshot();
    expect(await act({ kind: "pack", id })).toEqual({ ok: false, error: "A shipment that is pick cannot be packed." });
    expect(await act(ship(id))).toEqual({ ok: false, error: "A shipment that is pick cannot be shipped." });
    expect(await act({ kind: "out", id })).toMatchObject({ ok: false });
    expect(await act({ kind: "delivered", id })).toMatchObject({ ok: false });
    expect(await act({ kind: "undelivered", id, reason: "x" })).toMatchObject({ ok: false });
    expect(await snapshot()).toEqual(before);

    expect(await act({ kind: "pick", id })).toMatchObject({ ok: true });
    before = await snapshot();
    expect(await act({ kind: "pick", id })).toEqual({ ok: false, error: "A shipment that is picked cannot be marked picked." });
    expect(await act(ship(id))).toEqual({ ok: false, error: "A shipment that is picked cannot be shipped." });
    expect(await snapshot()).toEqual(before);
  });

  it("an unknown shipment id is refused", async () => {
    const act = actor();
    for (const op of [{ kind: "pick", id: "shp-nope" }, { kind: "pack", id: "shp-nope" }, ship("shp-nope"), { kind: "out", id: "shp-nope" }] as ShipmentOp[]) {
      expect(await act(op), op.kind).toEqual({ ok: false, error: "We could not find this shipment." });
    }
  });
});

describe("pack: one W invoice per shipment from loc-bhiwandi", () => {
  it("the first pack after the seed issues MH-W-2627-000017 dated today; the next shipment gets 000018", async () => {
    const act = actor();
    const a = await packed(act);
    const b = await packed(act, "ord-seed-04", [{ skuId: TEE_XL, qty: 1 }]);
    const [ia, ib] = [(await invoices()).find((i) => i.refId === a)!, (await invoices()).find((i) => i.refId === b)!];
    expect([ia.number, ib.number]).toEqual(["MH-W-2627-000017", "MH-W-2627-000018"]);
    expect([ia.date, ib.date]).toEqual([localToday(), localToday()]);
    expect([(await shipment(a)).invoiceId, (await shipment(b)).invoiceId]).toEqual([ia.id, ib.id]);
    expect((await invoices()).filter((i) => i.number.startsWith("MH-W-"))).toHaveLength(webInvoiceSeed.length + 2);
  });

  it("place of supply is the ship-to state: Karnataka (29) is IGST with the order's price; refType shipment", async () => {
    const act = actor();
    const id = await packed(act, "ord-seed-02", [{ skuId: NAVY_L, qty: 2 }]);
    const inv = (await invoices()).find((i) => i.refId === id)!;
    const order = (await orderRepo.get("ord-seed-02"))!;
    expect(inv).toMatchObject({ refType: "shipment", placeOfSupply: { stateCode: "29" }, recipient: { name: order.shipTo.name } });
    expect(inv.supplierGstin.slice(0, 2)).toBe("27");
    expect([inv.totals.cgst, inv.totals.sgst, inv.totals.igst > 0]).toEqual([0, 0, true]);
    expect(inv.totals.total).toBeCloseTo(2 * order.lines[0].unitPrice, 2);
    expect(inv.lines).toEqual([expect.objectContaining({ skuId: NAVY_L, qty: 2 })]);
  });

  it("pack twice in a row: the second is refused and no second invoice is issued", async () => {
    const act = actor();
    const id = await packed(act);
    const before = await snapshot();
    expect(await act({ kind: "pack", id })).toEqual({ ok: false, error: "A shipment that is packed cannot be packed." });
    expect(await snapshot()).toEqual(before);
    expect((await invoices()).filter((i) => i.refId === id)).toHaveLength(1);
  });
});

describe("ship: carrier, tracking and date are required; ledger first, then shipment and order, then message", () => {
  it.each([
    ["no carrier", { carrier: "" }, "Enter the carrier."],
    ["a blank carrier", { carrier: "   " }, "Enter the carrier."],
    ["no tracking no.", { trackingNo: "" }, "Enter the tracking number."],
    ["a blank tracking no.", { trackingNo: " \t" }, "Enter the tracking number."],
    ["no date", { shippedAt: "" }, "Pick the shipping date."],
    ["an impossible date", { shippedAt: "2026-02-30" }, "Pick the shipping date."],
    ["a date in another format", { shippedAt: "11/12/2026" }, "Pick the shipping date."],
  ] as const)("refuses %s and writes nothing", async (_n, over, error) => {
    const act = actor();
    const id = await packed(act);
    const before = await snapshot();
    expect(await act(ship(id, over))).toEqual({ ok: false, error });
    expect(await snapshot()).toEqual(before);
  });

  it("refuses tomorrow (a future date) and writes nothing; today is accepted (boundary)", async () => {
    const act = actor();
    const id = await packed(act);
    const before = await snapshot();
    expect(await act(ship(id, { shippedAt: tomorrow() }))).toEqual({ ok: false, error: "The shipping date cannot be after today." });
    expect(await snapshot()).toEqual(before);
    expect(await act(ship(id, { shippedAt: localToday() }))).toMatchObject({ ok: true });
  });

  it("a past date is kept as the shipping date; carrier and tracking are trimmed; history notes both", async () => {
    const act = actor();
    const id = await packed(act);
    expect(await act(ship(id, { carrier: "  DTDC ", trackingNo: " D-77 ", shippedAt: "2026-12-01" }))).toMatchObject({ ok: true });
    const s = await shipment(id);
    expect(s).toMatchObject({ status: "shipped", carrier: "DTDC", trackingNo: "D-77", shippedAt: "2026-12-01" });
    expect(s.history.at(-1)!.text).toBe("Shipped with DTDC, tracking D-77");
  });

  it("ship moves the pieces out of reserved as sale, moves the order line to shipped and sends one shipped message", async () => {
    const act = actor();
    const id = await packed(act, "ord-seed-02", [{ skuId: NAVY_L, qty: 2 }]);
    const reservedBefore = onHand((await ledger()).filter((m) => m.refId === "ord-seed-02"), { state: "reserved" });
    const n = (await ledger()).length;
    expect(await act(ship(id))).toMatchObject({ ok: true });
    const added = (await ledger()).slice(n);
    expect(added.every((m) => m.kind === "sale" && m.state === "reserved" && m.refId === "ord-seed-02" && m.locationId === "loc-bhiwandi")).toBe(true);
    expect(added.reduce((a, m) => a + m.qty, 0)).toBe(-2);
    expect(onHand((await ledger()).filter((m) => m.refId === "ord-seed-02"), { state: "reserved" })).toBe(reservedBefore - 2);
    expect((await orderRepo.get("ord-seed-02"))!.lines[0]).toMatchObject({ reservedQty: 0, shippedQty: 2 });
    expect(await messages()).toEqual([expect.objectContaining({ event: "shipped", refId: id, customerId: "cus-031" })]);
  });

  it("a ledger refusal on ship writes nothing: no shipment change, no order patch, no message, and its reason is shown", async () => {
    const act = actor();
    const id = await packed(act);
    const before = await snapshot();
    const append = vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new ValidationError({ _: ["Only 0 reserved left at Bhiwandi."] }));
    expect(await act(ship(id))).toEqual({ ok: false, error: "Only 0 reserved left at Bhiwandi." });
    expect(append).toHaveBeenCalledTimes(1);
    expect(await snapshot()).toEqual(before);
    expect((await shipment(id)).status).toBe("packed");
  });

  it("a ledger error with no field reasons still refuses with one sentence and writes nothing", async () => {
    const act = actor();
    const id = await packed(act);
    const before = await snapshot();
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new Error("disk full"));
    expect(await act(ship(id))).toEqual({ ok: false, error: "The stock could not be moved." });
    expect(await snapshot()).toEqual(before);
  });

  it("when the reserved stock has gone (released elsewhere), ship is refused before any write", async () => {
    const act = actor();
    const id = await packed(act, "ord-seed-02", [{ skuId: NAVY_L, qty: 2 }]);
    await orderRepo.update("ord-seed-02", { lines: [{ ...(await orderRepo.get("ord-seed-02"))!.lines[0], reservedQty: 1 }] });
    const before = await snapshot();
    expect(await act(ship(id))).toEqual({ ok: false, error: `The order no longer has 2 reserved pieces of ${NAVY_L}.` });
    expect(await snapshot()).toEqual(before);
  });
});

describe("a double click runs once", () => {
  it("pick: both calls resolve ok, history gets one Picked", async () => {
    const act = actor();
    const id = await created(act);
    const op: ShipmentOp = { kind: "pick", id };
    expect((await Promise.all([act(op), act({ ...op })])).map((r) => r.ok)).toEqual([true, true]);
    expect((await shipment(id)).history.filter((h) => h.text === "Picked")).toHaveLength(1);
  });

  it("pack: one invoice", async () => {
    const act = actor();
    const id = await created(act);
    await act({ kind: "pick", id });
    await Promise.all([act({ kind: "pack", id }), act({ kind: "pack", id })]);
    expect((await invoices()).filter((i) => i.refId === id)).toHaveLength(1);
  });

  it("ship: one set of sale movements, one order patch, one message", async () => {
    const act = actor();
    const id = await packed(act);
    const n = (await ledger()).length;
    await Promise.all([act(ship(id)), act(ship(id))]);
    expect((await ledger()).length).toBe(n + 1);
    expect((await orderRepo.get("ord-seed-02"))!.lines[0]).toMatchObject({ reservedQty: 1, shippedQty: 1 });
    expect((await messages()).filter((m) => m.event === "shipped")).toHaveLength(1);
  });

  it("out, delivered: one history entry and one message each", async () => {
    const act = actor(SUPPORT);
    await Promise.all([act({ kind: "out", id: "shp-seed-10" }), act({ kind: "out", id: "shp-seed-10" })]);
    await Promise.all([act({ kind: "delivered", id: "shp-seed-10" }), act({ kind: "delivered", id: "shp-seed-10" })]);
    const s = await shipment("shp-seed-10");
    const seed = shipmentSeed.find((x) => x.id === "shp-seed-10")!;
    expect(s.history.slice(seed.history.length).map((h) => h.text)).toEqual(["Out for delivery", "Delivered"]);
    expect((await messages()).map((m) => m.event).sort()).toEqual(["delivered", "out-for-delivery"]);
  });

  it("not delivered: the same reason twice is one attempt; a different second reason is refused (no longer out)", async () => {
    const act = actor(SUPPORT);
    await Promise.all([act({ kind: "undelivered", id: "shp-seed-12", reason: "Gate shut" }), act({ kind: "undelivered", id: "shp-seed-12", reason: "Gate shut" })]);
    expect((await shipment("shp-seed-12")).attempts.map((a) => a.reason)).toEqual(["Gate shut"]);
    expect(await act({ kind: "undelivered", id: "shp-seed-12", reason: "Other" })).toEqual({ ok: false, error: "A shipment that is undelivered cannot be marked undelivered." });
    expect((await shipment("shp-seed-12")).attempts).toHaveLength(1);
  });

  it("different steps clicked together run one after another in the queue (pick then pack both pass)", async () => {
    const act = actor();
    const id = await created(act);
    expect((await Promise.all([act({ kind: "pick", id }), act({ kind: "pack", id })])).map((r) => r.ok)).toEqual([true, true]);
    expect((await shipment(id)).status).toBe("packed");
  });

  it("a click after the first one finished runs again and is refused by the step check", async () => {
    const act = actor();
    const id = await created(act);
    expect(await act({ kind: "pick", id })).toMatchObject({ ok: true });
    expect(await act({ kind: "pick", id })).toMatchObject({ ok: false });
  });
});

describe("delivery: attempts, RTO and delivered", () => {
  it("delivered straight from shipped is refused; via out for delivery it passes", async () => {
    const act = actor(SUPPORT);
    expect(await act({ kind: "delivered", id: "shp-seed-10" })).toEqual({ ok: false, error: "A shipment that is shipped cannot be marked delivered." });
    expect(await act({ kind: "undelivered", id: "shp-seed-10", reason: "x" })).toMatchObject({ ok: false });
    expect(await act({ kind: "out", id: "shp-seed-10" })).toMatchObject({ ok: true });
    expect(await act({ kind: "delivered", id: "shp-seed-10" })).toMatchObject({ ok: true });
    expect((await shipment("shp-seed-10")).status).toBe("delivered");
  });

  it("delivered after a failed attempt keeps the attempts and makes a fully shipped order delivered", async () => {
    const act = actor(SUPPORT);
    expect(await act({ kind: "out", id: "shp-seed-07" })).toMatchObject({ ok: true }); // 2 attempts failed already
    expect(await act({ kind: "delivered", id: "shp-seed-07" })).toMatchObject({ ok: true });
    expect(await shipment("shp-seed-07")).toMatchObject({ status: "delivered", attempts: [expect.anything(), expect.anything()] });
    renderAs(<OrderList />, FOUNDER);
    await screen.findByText(/of 40 orders/);
    fireEvent.click(screen.getByRole("radio", { name: "Delivered" }));
    await screen.findByText("5 of 40 orders");
    expect(screen.getByRole("link", { name: "ENZ-100266" })).toBeInTheDocument();
  });

  it("the 3rd failed attempt sends the parcel back (rto-in-transit); after that every action is refused", async () => {
    const act = actor(SUPPORT);
    await act({ kind: "out", id: "shp-seed-07" });
    expect(await act({ kind: "undelivered", id: "shp-seed-07", reason: "Refused at door" })).toMatchObject({ ok: true });
    const s = await shipment("shp-seed-07");
    expect([s.status, s.attempts.length, s.history.at(-1)!.text]).toEqual(["rto-in-transit", 3, "Attempt 3 failed: Refused at door"]);
    const before = await snapshot();
    for (const op of [{ kind: "out", id: s.id }, { kind: "delivered", id: s.id }, { kind: "undelivered", id: s.id, reason: "again" }, { kind: "pick", id: s.id }, { kind: "pack", id: s.id }, ship(s.id)] as ShipmentOp[]) {
      expect(await act(op), op.kind).toMatchObject({ ok: false, error: expect.stringMatching(/^A shipment that is rto-in-transit cannot be/) });
    }
    expect(await snapshot()).toEqual(before);
  });

  it("a blank reason is refused and writes nothing (attempt not counted)", async () => {
    const act = actor(SUPPORT);
    const before = await snapshot();
    for (const reason of ["", "   ", "\n"]) expect(await act({ kind: "undelivered", id: "shp-seed-16", reason })).toEqual({ ok: false, error: "Say why it was not delivered." });
    expect(await snapshot()).toEqual(before);
  });

  it("the view shows attempt 3 of 3 with the last-attempt note, then RTO with no action buttons", async () => {
    await actor(SUPPORT)({ kind: "out", id: "shp-seed-07" });
    renderAs(<ShipmentDetail id="shp-seed-07" />, SUPPORT);
    expect(await screen.findByText("2 of 3 delivery attempts failed")).toBeInTheDocument();
    expect(screen.getByText(/This is the last attempt/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Reason it was not delivered"), { target: { value: "Shop closed" } });
    fireEvent.click(screen.getByRole("button", { name: "Not delivered (attempt 3 of 3)" }));
    await screen.findByText("Three attempts failed. The parcel is on its way back.");
    expect(screen.getByText("Attempt 3: Shop closed", { exact: false })).toBeInTheDocument();
    for (const name of ["Out for delivery", "Delivered", /Not delivered/]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByRole("link", { name: "Start a return" })).toBeNull();
  });

  it("an undelivered parcel offers only Out for delivery; Delivered is recorded at the click time", async () => {
    renderAs(<ShipmentDetail id="shp-seed-08" />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Out for delivery" }));
    const t0 = new Date().toISOString();
    fireEvent.click(await screen.findByRole("button", { name: "Delivered" }));
    await screen.findByRole("link", { name: "Start a return" });
    const t1 = new Date().toISOString();
    const last = (await shipment("shp-seed-08")).history.at(-1)!;
    expect(last.text).toBe("Delivered");
    expect(last.at >= t0 && last.at <= t1).toBe(true);
  });

  it("Start a return shows only when delivered, links by order id (also for a delivered parcel of a partly-shipped order)", async () => {
    const { unmount } = renderAs(<ShipmentDetail id="shp-seed-12" />, FOUNDER);
    await screen.findByRole("button", { name: "Delivered" });
    expect(screen.queryByRole("link", { name: "Start a return" })).toBeNull();
    unmount();
    renderAs(<ShipmentDetail id="shp-seed-09" />, FOUNDER);
    expect(await screen.findByRole("link", { name: "Start a return" })).toHaveAttribute("href", "/selling/customer-returns/new?order=ord-seed-35");
  });

  it("an unknown id shows the not-found state", async () => {
    renderAs(<ShipmentDetail id="shp-nope" />, FOUNDER);
    expect(await screen.findByText("We could not find this shipment.")).toBeInTheDocument();
  });
});

describe("the Fulfilment panel", () => {
  const qtyField = (free: number) => screen.findByLabelText(new RegExp(`Pieces of .* to ship \\(${free} free\\)`));

  it("Create shipment is disabled for an empty, zero or negative quantity", async () => {
    renderAs(<OrderDetail id="ord-seed-02" />, WAREHOUSE);
    const field = await qtyField(2);
    const create = screen.getByRole("button", { name: "Create shipment" });
    expect(create).toBeDisabled();
    for (const v of ["0", "-1"]) {
      fireEvent.change(field, { target: { value: v } });
      expect(create, v).toBeDisabled();
    }
  });

  it.each([
    ["3 (over free)", "3", /Only 2 reserved pieces/],
    ["1.5 (fractional)", "1.5", /whole number of pieces/],
  ])("typing %s shows the refusal and creates nothing", async (_n, v, msg) => {
    renderAs(<OrderDetail id="ord-seed-02" />, WAREHOUSE);
    fireEvent.change(await qtyField(2), { target: { value: v } });
    fireEvent.click(screen.getByRole("button", { name: "Create shipment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(msg);
    expect(await shipments()).toHaveLength(16);
  });

  it("two shipments on one order: the free count drops 2 → 1 → field gone; both show their pick list", async () => {
    renderAs(<OrderDetail id="ord-seed-02" />, WAREHOUSE);
    fireEvent.change(await qtyField(2), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create shipment" }));
    await screen.findByRole("region", { name: "SHP-000017" });
    fireEvent.change(await qtyField(1), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create shipment" }));
    await screen.findByRole("region", { name: "SHP-000018" });
    await waitFor(() => expect(screen.queryByLabelText(/Pieces of .* to ship/)).toBeNull());
    expect(screen.queryByRole("button", { name: "Create shipment" })).toBeNull();
    for (const n of ["SHP-000017", "SHP-000018"]) expect(within(screen.getByRole("region", { name: n })).getByRole("table", { name: `Pick list for ${n}` })).toBeInTheDocument();
  });

  it("Pack and invoice shows an Open invoice link; the ship date defaults to today; a missing carrier or a future date is refused on screen", async () => {
    const act = actor();
    const id = await created(act);
    await act({ kind: "pick", id });
    renderAs(<OrderDetail id="ord-seed-02" />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Pack and invoice" }));
    const region = await screen.findByRole("region", { name: "SHP-000017" });
    const inv = (await invoices()).find((i) => i.refId === id)!;
    expect(await within(region).findByRole("link", { name: "Open invoice" })).toHaveAttribute("href", expect.stringContaining(inv.id));
    expect(screen.getByLabelText("Shipping date for SHP-000017")).toHaveValue(localToday());

    fireEvent.change(screen.getByLabelText("Tracking no. for SHP-000017"), { target: { value: "T1" } });
    fireEvent.click(screen.getByRole("button", { name: "Ship" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter the carrier.");

    fireEvent.change(screen.getByLabelText("Carrier for SHP-000017"), { target: { value: "Delhivery" } });
    fireEvent.change(screen.getByLabelText("Shipping date for SHP-000017"), { target: { value: tomorrow() } });
    fireEvent.click(screen.getByRole("button", { name: "Ship" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("The shipping date cannot be after today."));
    expect((await shipment(id)).status).toBe("packed");
  });

  it("a double click on Mark picked in the panel adds one Picked entry", async () => {
    const id = await created(actor());
    renderAs(<OrderDetail id="ord-seed-02" />, WAREHOUSE);
    const btn = await screen.findByRole("button", { name: "Mark picked" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await screen.findByRole("button", { name: "Pack and invoice" });
    expect((await shipment(id)).history.filter((h) => h.text === "Picked")).toHaveLength(1);
  });

  it("is hidden on a cancelled order and on an order with nothing reserved and no shipments", async () => {
    for (const id of ["ord-seed-05", "ord-seed-10"]) {
      localStorage.clear();
      const { unmount } = renderAs(<OrderDetail id={id} />, WAREHOUSE);
      await screen.findByRole("heading", { level: 1 });
      expect(screen.queryByRole("heading", { name: "Fulfilment" }), id).toBeNull();
      unmount();
    }
  });

  it("a fully shipped seed order still lists its shipment (no quantity field)", async () => {
    renderAs(<OrderDetail id="ord-seed-26" />, FOUNDER);
    expect(await screen.findByRole("region", { name: "SHP-000002" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Pieces of .* to ship/)).toBeNull();
  });
});

describe("roles", () => {
  it("founder and warehouse fulfil; support, store, finance and auditor see no Mark picked on an order with a pick shipment", async () => {
    await created(actor());
    for (const [u, sees] of [[FOUNDER, true], [WAREHOUSE, true], [SUPPORT, false], ...READ_ONLY.map((r) => [r, false] as const)] as const) {
      const { unmount } = renderAs(<OrderDetail id="ord-seed-02" />, u);
      await screen.findByText("ENZ-100231");
      expect(!!screen.queryByRole("button", { name: "Mark picked" }), u).toBe(sees);
      unmount();
    }
  });

  it("on a shipped parcel, support/warehouse/founder get Out for delivery; store, finance and auditor get no buttons", async () => {
    for (const [u, can] of [[SUPPORT, true], [WAREHOUSE, true], [FOUNDER, true], ...READ_ONLY.map((r) => [r, false] as const)] as const) {
      localStorage.clear();
      const { unmount } = renderAs(<ShipmentDetail id="shp-seed-10" />, u);
      await screen.findByText("SHP-000010", { selector: "h1" });
      expect(!!screen.queryByRole("button", { name: "Out for delivery" }), u).toBe(can);
      unmount();
    }
  });

  it("on an out-for-delivery parcel, read-only roles get neither Delivered nor Not delivered nor the reason field", async () => {
    for (const u of READ_ONLY) {
      localStorage.clear();
      const { unmount } = renderAs(<ShipmentDetail id="shp-seed-16" />, u);
      await screen.findByText("SHP-000016", { selector: "h1" });
      expect(screen.queryByRole("button", { name: /Delivered|Not delivered/ }), u).toBeNull();
      expect(screen.queryByLabelText("Reason it was not delivered"), u).toBeNull();
      unmount();
    }
  });
});

describe("cancel and change size while a shipment holds pieces", () => {
  it("change size is refused with the domain message and writes nothing", async () => {
    await created(actor());
    const act = orderActor();
    const before = await snapshot();
    expect(await act("ord-seed-02", { kind: "change-size", line: 0, skuId: "sku-base-layer-navy-m" })).toEqual({ ok: false, error: `1 pieces of ${NAVY_L} are being packed for shipment SHP-000017; the size cannot change.` });
    expect(await snapshot()).toEqual(before);
  });

  it("cancel is limited to the pieces not held: 2 refused, 1 accepted", async () => {
    await created(actor());
    const act = orderActor();
    const before = await snapshot();
    expect(await act("ord-seed-02", { kind: "cancel", cancels: [{ line: 0, qty: 2 }] })).toEqual({ ok: false, error: `1 pieces of ${NAVY_L} are being packed for shipment SHP-000017; only 1 can be cancelled.` });
    expect(await snapshot()).toEqual(before);
    expect(await act("ord-seed-02", { kind: "cancel", cancels: [{ line: 0, qty: 1 }] })).toMatchObject({ ok: true });
    expect((await orderRepo.get("ord-seed-02"))!.lines[0]).toMatchObject({ cancelledQty: 1 });
  });

  it("a packed shipment still holds; once shipped the hold is gone and the sent-line rule (S3.1.2) refuses the cancel instead", async () => {
    const sact = actor();
    const id = await packed(sact);
    const act = orderActor();
    expect(await act("ord-seed-02", { kind: "cancel", cancels: [{ line: 0, qty: 2 }] })).toMatchObject({ ok: false, error: expect.stringMatching(/being packed for shipment SHP-000017/) });
    expect(await sact(ship(id))).toMatchObject({ ok: true });
    const before = await snapshot();
    expect(await act("ord-seed-02", { kind: "cancel", cancels: [{ line: 0, qty: 1 }] })).toEqual({ ok: false, error: "A line that has been sent cannot be cancelled." });
    expect(await snapshot()).toEqual(before);
  });

  it("change size on a line whose shipment has left is refused, not silently applied", async () => {
    const sact = actor();
    const id = await packed(sact, "ord-seed-02", [{ skuId: NAVY_L, qty: 2 }]);
    expect(await sact(ship(id))).toMatchObject({ ok: true });
    const before = await snapshot();
    expect(await orderActor()("ord-seed-02", { kind: "change-size", line: 0, skuId: "sku-base-layer-navy-m" })).toMatchObject({ ok: false });
    expect(await snapshot()).toEqual(before);
  });
});

describe("lists", () => {
  it("All is the default chip; To pick holds pick and picked; Packed counts packed", async () => {
    const act = actor();
    const a = await created(act);
    await created(act);
    await act({ kind: "pick", id: a });
    await packed(act, "ord-seed-04", [{ skuId: TEE_XL, qty: 1 }]);
    renderAs(<ShipmentList />, FOUNDER);
    await screen.findByText("19 of 19 shipments");
    expect(screen.getByRole("radio", { name: "All" })).toHaveAttribute("aria-checked", "true");
    for (const [name, n] of [["To pick", 2], ["Packed", 1], ["Shipped", 4], ["RTO", 2], ["All", 19]] as const) {
      fireEvent.click(screen.getByRole("radio", { name }));
      await screen.findByText(`${n} of 19 shipments`);
    }
  });

  it("a row shows number, order, customer, city/state, status, carrier, tracking and the invoice number", async () => {
    renderAs(<ShipmentList />, FOUNDER);
    const link = await screen.findByRole("link", { name: "SHP-000002" });
    const seed = shipmentSeed.find((s) => s.number === "SHP-000002")!;
    const inv = webInvoiceSeed.find((i) => i.id === seed.invoiceId)!;
    const row = link.closest("tr")!;
    await waitFor(() => expect(row).toHaveTextContent(inv.number));
    for (const t of ["ENZ-100255", "Delhi, DL", "Delivered", seed.carrier, seed.trackingNo]) expect(row).toHaveTextContent(t);
  });

  it("a new shipment shows in the list with no carrier, tracking or invoice yet", async () => {
    await created(actor());
    renderAs(<ShipmentList />, FOUNDER);
    const row = (await screen.findByRole("link", { name: "SHP-000017" })).closest("tr")!;
    expect(row).toHaveTextContent("To pick");
    expect(within(row).queryByRole("link", { name: /MH-W-/ })).toBeNull();
  });

  it("an RTO order shows under Failed delivery on the order list; a parcel turning RTO keeps the count (already failed)", async () => {
    const act = actor(SUPPORT);
    await act({ kind: "out", id: "shp-seed-07" });
    renderAs(<OrderList />, FOUNDER);
    await screen.findByText(/of 40 orders/);
    fireEvent.click(screen.getByRole("radio", { name: "Failed delivery" }));
    await screen.findByText("3 of 40 orders"); // shp-seed-07 is out for delivery again: its order leaves Failed
    expect(screen.queryByRole("link", { name: "ENZ-100266" })).toBeNull();
    for (const n of ["ENZ-100267", "ENZ-100268", "ENZ-100269"]) expect(screen.getByRole("link", { name: n })).toBeInTheDocument();
  });
});

describe("a lost parcel in the lists (E33.9)", () => {
  it("the shipments list shows it as lost under Failed delivery, no longer under Shipped, RTO or Delivered", async () => {
    await shipmentRepo.update("shp-seed-10", { status: "lost" });
    renderAs(<ShipmentList />, FOUNDER);
    await screen.findByText("16 of 16 shipments");
    for (const [name, n] of [["Shipped", 3], ["RTO", 2], ["Delivered", 5], ["Failed delivery", 3]] as const) {
      fireEvent.click(screen.getByRole("radio", { name }));
      await screen.findByText(`${n} of 16 shipments`);
    }
    expect(screen.getByRole("row", { name: /SHP-000010/ })).toHaveTextContent("Lost by courier");
  });

  it("an order with one parcel delivered and one lost is Shipped under Failed delivery, not Delivered", async () => {
    const { id: _i, createdAt: _c, updatedAt: _u, ...first } = await shipment("shp-seed-01");
    await shipmentRepo.createWithId("shp-edge-lost", { ...first, number: "SHP-000901", invoiceId: undefined, status: "lost" } as never);
    renderAs(<OrderList />, FOUNDER);
    await screen.findByText(/of 40 orders/);
    fireEvent.click(screen.getByRole("radio", { name: "Delivered" }));
    await screen.findByText("3 of 40 orders");
    expect(screen.queryByText("ENZ-100254")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Failed delivery" }));
    await screen.findByText("5 of 40 orders");
    expect(screen.getByRole("row", { name: /ENZ-100254/ })).toHaveTextContent("Shipped");
  });
});
