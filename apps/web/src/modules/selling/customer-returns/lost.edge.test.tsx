// E33.10 edges: a parcel the courier lost (docs/bmad/epics/e33-incoming-shipments.md, R16 to R18, AC1, AC2 and "Who may do it").
// Expected values by hand. One garment is Rs 2,100 with Rs 100 GST in it; the parcels go to Rajasthan, so the GST is IGST.
import type { ShipmentStatus } from "@enzi/domain/sales/shipment";
import { fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { claimRepo, raiseClaimNow } from "@/src/modules/money/claims/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { creditRepo } from "../customers/data";
import { messageRepo } from "../messages/data";
import { orderRepo } from "../orders/data";
import { useShipmentAction } from "../shipments/data";
import { ShipmentDetail } from "../shipments/shipment-detail";
import { shipmentRepo } from "../shipments/repo";
import { creditNoteRepo, issueTaxInvoice, taxInvoiceRepo } from "../tax-invoices/data";
import { useReturnAction, useReturnExchange, type ReturnOp } from "./actions";
import { customerReturnRepo } from "./data";
import { ReturnDetail } from "./return-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const SUPPORT = "usr-neha";
const WAREHOUSE = "usr-rajesh";
const ALL = { pageSize: 100_000 };
const ORDER = "ord-edge-lost";
const SKU = "sku-classic-tee-bone-m";
const NOT_ALLOWED = "You are not allowed to do that.";
const HAS_RETURN = "This parcel already has a return.";

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
});
afterEach(() => vi.useRealTimers());

function actor(userId = SUPPORT) {
  localStorage.setItem(SESSION_KEY, userId);
  const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
  return renderHook(() => ({ act: useReturnAction(), ship: useShipmentAction(), swap: useReturnExchange() }), { wrapper }).result.current;
}

/** One paid order of the same garment, sent in a parcel per entry: shp-edge-1, shp-edge-2 and so on, each with its own invoice. */
async function parcels(...sent: [status: ShipmentStatus, qty: number][]) {
  const qty = sent.reduce((s, [, n]) => s + n, 0);
  await orderRepo.createWithId(ORDER, {
    number: "ENZ-900001", customerId: "cus-018", channel: "web", shipping: 0,
    shipTo: { name: "Edge", phone: "+919800010018", line: "1 Edge Road", city: "Jaipur", stateCode: "RJ", pin: "302001" },
    lines: [{ skuId: SKU, qty, unitPrice: 2100, reservedQty: 0, shippedQty: qty, cancelledQty: 0, returnedQty: 0 }],
    payment: { method: "upi", gatewayRef: "DEMO-PAY-900001", paidAt: "2026-12-07T05:00:00.000Z", amount: 2100 * qty, storeCredit: 0, points: 0 },
  } as never);
  for (const [i, [status, n]] of sent.entries()) {
    const id = `shp-edge-${i + 1}`;
    const invoice = await issueTaxInvoice({
      series: "W", locationId: "loc-bhiwandi", date: "2026-12-08", recipient: { name: "Edge", address: "1 Edge Road, Jaipur" }, placeOfSupplyState: "RJ", refType: "shipment", refId: id,
      lines: [{ skuId: SKU, hsn: "6109", description: "Classic Tee", qty: n, unitPrice: 2100 }],
    });
    await shipmentRepo.createWithId(id, {
      number: `SHP-90000${i + 1}`, orderId: ORDER, lines: [{ skuId: SKU, qty: n }], status, attempts: [], invoiceId: invoice.id, carrier: "Fast Courier", trackingNo: `FC-${i + 1}`, shippedAt: "2026-12-08",
      history: [{ at: "2026-12-09T06:00:00.000Z", by: "Edge", text: status === "delivered" ? "Delivered" : "Shipped" }],
    } as never);
  }
}

const lose = (shipmentId = "shp-edge-1", reason = "Courier says so") => ({ kind: "lost", shipmentId, reason }) as const;
const ask = (qty: number): Extract<ReturnOp, { kind: "request" }> => ({ kind: "request", orderId: ORDER, lines: [{ skuId: SKU, qty, reason: "defect" }] });
const mine = async () => (await customerReturnRepo.list(ALL)).items.filter((r) => r.orderId === ORDER);
const claimed = async () => (await orderRepo.get(ORDER))!.lines[0]!.returnedQty;
const statusOf = async (id = "shp-edge-1") => (await shipmentRepo.get(id))!.status;
const moves = async () => (await ledgerRepo.list(ALL)).total;
const snapshot = async () => ({
  order: await orderRepo.get(ORDER), shipments: (await shipmentRepo.list(ALL)).items, returns: (await customerReturnRepo.list(ALL)).items,
  moves: await moves(), credit: (await creditRepo.list(ALL)).total, notes: (await creditNoteRepo.list(ALL)).total, messages: (await messageRepo.list(ALL)).total,
});
/** Runs a step that must work and gives its id. */
async function did(step: Promise<{ ok: true; id: string } | { ok: false; error: string }>) {
  const r = await step;
  if (!r.ok) throw new Error(r.error);
  return r.id;
}
/** Everything a customer goes through with a web return, up to the refund. */
async function sendBack(act: ReturnType<typeof useReturnAction>) {
  const id = await did(act(ask(1)));
  await did(act({ kind: "approve", id }));
  await did(act({ kind: "in-transit", id }));
  await did(actor(WAREHOUSE).act({ kind: "receive", id }));
  await did(actor(WAREHOUSE).act({ kind: "inspect", id, results: [{ skuId: SKU, ready: 1, rework: 0, rejected: 0 }] }));
  localStorage.setItem(SESSION_KEY, SUPPORT);
  return id;
}

describe("a delivered piece next to a parcel that never arrived", () => {
  it.each(["lost", "rto"] as const)("comes back by web once, and not a second time (%s)", async (kind) => {
    await parcels(["delivered", 1], [kind === "rto" ? "rto-in-transit" : "shipped", 1]);
    const other = kind === "rto" ? actor(WAREHOUSE).act({ kind: "rto", shipmentId: "shp-edge-2" }) : actor().act(lose("shp-edge-2"));
    await did(other);
    const { act } = actor();
    await did(act(ask(1)));
    expect(await claimed()).toBe(2);
    const before = await snapshot();
    // Another reason, so this is a new request and not a double click.
    expect(await act({ ...ask(1), lines: [{ skuId: SKU, qty: 1, reason: "other" }] })).toEqual({ ok: false, error: expect.stringContaining("Only 0") });
    expect(await snapshot()).toEqual(before);
  });

  it("two pieces are refused when one was delivered and one was lost, and nothing is written", async () => {
    await parcels(["delivered", 1], ["shipped", 1]);
    const { act } = actor();
    await did(act(lose("shp-edge-2")));
    const before = await snapshot();
    expect(await act(ask(2))).toEqual({ ok: false, error: expect.stringContaining("Only 1") });
    expect(await snapshot()).toEqual(before);
  });

  it("a declined request frees its piece again; an open one keeps it", async () => {
    await parcels(["delivered", 2], ["shipped", 1]);
    const { act } = actor();
    await did(act(lose("shp-edge-2")));
    const first = await did(act(ask(2)));
    expect(await claimed()).toBe(3);
    await did(act({ kind: "decline", id: first, reason: "Worn" }));
    expect(await claimed()).toBe(1);
    await did(act(ask(1)));
    expect(await act(ask(2))).toEqual({ ok: false, error: expect.stringContaining("Only 1") });
    expect(await claimed()).toBe(2);
  });

  it("asked back first, the other parcel can still be marked lost; both refunds use their own invoice and give what was paid", async () => {
    await parcels(["delivered", 1], ["out-for-delivery", 1]);
    const { act } = actor();
    const back = await sendBack(act);
    const gone = await did(act(lose("shp-edge-2")));
    await did(act({ kind: "refund", id: gone }));
    await did(act({ kind: "refund", id: back }));
    const rows = await mine();
    expect(rows.map((r) => r.refund)).toEqual([{ value: 2100, amount: 2100 }, { value: 2100, amount: 2100 }]);
    const notes = (await creditNoteRepo.list(ALL)).items;
    const invoiceOf = (id: string) => notes.find((n) => n.id === rows.find((r) => r.id === id)!.creditNoteId)!.originalInvoiceNumber;
    expect(invoiceOf(back)).toBe((await taxInvoiceRepo.get((await shipmentRepo.get("shp-edge-1"))!.invoiceId!))!.number);
    expect(invoiceOf(gone)).toBe((await taxInvoiceRepo.get((await shipmentRepo.get("shp-edge-2"))!.invoiceId!))!.number);
  });
});

describe("one parcel, one lost return (AC1)", () => {
  it("two people at once with different reasons: the first wins, and the piece of the other parcel is not claimed", async () => {
    await parcels(["shipped", 1], ["shipped", 1]);
    const { act } = actor();
    const [a, b] = await Promise.all([act(lose()), act(lose("shp-edge-1", "No scan for days"))]);
    expect(a.ok).toBe(true);
    expect(b).toEqual({ ok: false, error: HAS_RETURN });
    expect(await mine()).toMatchObject([{ shipmentId: "shp-edge-1", lines: [{ skuId: SKU, qty: 1 }] }]);
    expect(await claimed()).toBe(1);
    expect(await statusOf("shp-edge-2")).toBe("shipped");
  });

  it("both parcels lost at once give two returns with two numbers", async () => {
    await parcels(["shipped", 1], ["shipped", 1]);
    const { act } = actor();
    await Promise.all([did(act(lose())), did(act(lose("shp-edge-2")))]);
    const rows = await mine();
    expect(rows.map((r) => r.shipmentId).sort()).toEqual(["shp-edge-1", "shp-edge-2"]);
    expect(new Set(rows.map((r) => r.number)).size).toBe(2);
    expect(await claimed()).toBe(2);
  });

  it("a parcel coming back that is marked lost is not received as RTO as well", async () => {
    await parcels(["rto-in-transit", 1]);
    const stock = await moves();
    const { act } = actor("usr-sujith");
    const [gone, back] = await Promise.all([act(lose()), act({ kind: "rto", shipmentId: "shp-edge-1" })]);
    expect([gone.ok, back]).toEqual([true, { ok: false, error: HAS_RETURN }]);
    expect(await mine()).toMatchObject([{ type: "lost" }]);
    expect(await moves()).toBe(stock);
  });

  it("R17: delivered and lost pressed at the same moment do not both count", async () => {
    await parcels(["out-for-delivery", 1]);
    const { act, ship } = actor();
    const [arrived, gone] = await Promise.all([ship({ kind: "delivered", id: "shp-edge-1" }), act(lose())]);
    expect([arrived.ok, gone.ok].filter(Boolean)).toHaveLength(1);
    expect(await mine()).toHaveLength(gone.ok ? 1 : 0);
    expect(await statusOf()).toBe(gone.ok ? "lost" : "delivered");
  });
});

describe("the other steps of a parcel", () => {
  // No status allows both, so only the step that fits the status may count.
  it.each([["out-for-delivery", [true, false], "delivered", 0], ["rto-in-transit", [false, true], "rto-received", 1]] as const)("delivered and received back pressed at the same moment on a parcel %s: one counts", async (from, ok, to, returns) => {
    await parcels([from, 1]);
    const { act, ship } = actor("usr-sujith");
    const done = await Promise.all([ship({ kind: "delivered", id: "shp-edge-1" }), act({ kind: "rto", shipmentId: "shp-edge-1" })]);
    expect(done.map((r) => r.ok)).toEqual(ok);
    expect(await statusOf()).toBe(to);
    expect(await mine()).toHaveLength(returns);
    expect(await claimed()).toBe(returns);
  });

  it("the demo parcel that is already back, SHP-000005, offers no Mark as lost", async () => {
    renderAs(<ShipmentDetail id="shp-seed-05" />, SUPPORT);
    expect(await screen.findByText("Print packing slip")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as lost" })).toBeNull();
  });
});

describe("when it is refused (R17)", () => {
  it.each(["pick", "picked", "packed", "delivered", "rto-received"] as const)("a %s parcel cannot be marked lost, and nothing is written", async (status) => {
    await parcels([status, 1]);
    const { act } = actor();
    const before = await snapshot();
    expect(await act(lose())).toMatchObject({ ok: false });
    expect(await snapshot()).toEqual(before);
  });

  it("without a reason, or for a parcel that does not exist, nothing is written", async () => {
    await parcels(["shipped", 1]);
    const { act } = actor();
    const before = await snapshot();
    for (const op of [lose("shp-edge-1", ""), lose("shp-edge-1", "   "), lose("shp-none")]) expect(await act(op)).toMatchObject({ ok: false });
    expect(await snapshot()).toEqual(before);
  });

  it("the warehouse may mark it lost but not refund it; finance and a store may do neither", async () => {
    await parcels(["shipped", 1]);
    for (const user of ["usr-farah", "usr-priya"]) expect(await actor(user).act(lose()), user).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await mine()).toEqual([]);
    const id = await did(actor(WAREHOUSE).act(lose()));
    for (const user of [WAREHOUSE, "usr-farah"]) expect(await actor(user).act({ kind: "refund", id }), user).toEqual({ ok: false, error: NOT_ALLOWED });
    expect((await mine())[0]!.status).toBe("inspected");
  });

  it("nothing of a lost parcel can be received or inspected into stock", async () => {
    await parcels(["shipped", 1]);
    const id = await did(actor().act(lose()));
    const stock = await moves();
    const { act } = actor(WAREHOUSE);
    expect(await act({ kind: "receive", id })).toMatchObject({ ok: false });
    expect(await act({ kind: "inspect", id, results: [{ skuId: SKU, ready: 1, rework: 0, rejected: 0 }] })).toMatchObject({ ok: false });
    expect(await moves()).toBe(stock);
  });
});

describe("the refund does not wait for the claim (AC2, R16, R18)", () => {
  const ctx = () => ({ user: { id: SUPPORT, name: "Neha", role: "support" as const }, at: new Date().toISOString() });
  const claim = { source: { type: "parcel" as const, id: "shp-edge-1" }, companyId: "co-in", against: "Fast Courier", about: "Parcel lost", currency: "INR", value: 2100 };

  it.each(["no claim", "an open claim"])("with %s: Rs 2,100 once, also when refund is pressed twice and once more", async (when) => {
    await parcels(["shipped", 1]);
    const { act } = actor();
    const stock = await moves();
    const id = await did(act(lose()));
    if (when === "an open claim") expect(await raiseClaimNow(claim, ctx())).toMatchObject({ ok: true });
    const [a, b] = await Promise.all([act({ kind: "refund", id }), act({ kind: "refund", id })]);
    expect(a).toMatchObject({ ok: true });
    expect(b).toEqual(a);
    expect(await act({ kind: "refund", id })).toMatchObject({ ok: false });
    expect((await creditRepo.list(ALL)).items.filter((e) => e.ref === id).map((e) => [e.kind, e.amount])).toEqual([["issue", 2100]]);
    const note = (await creditNoteRepo.get((await mine())[0]!.creditNoteId!))!;
    expect(note.totals).toMatchObject({ taxable: 2000, igst: 100, cgst: 0, sgst: 0, total: 2100 });
    expect((await claimRepo.list(ALL)).items.map((c) => [c.status, c.value])).toEqual(when === "no claim" ? [] : [["open", 2100]]);
    expect(await moves()).toBe(stock);
  });

  it("then the usual exchange makes a new order", async () => {
    await parcels(["shipped", 1]);
    const { act, swap } = actor();
    const id = await did(act(lose()));
    const early = await swap((await customerReturnRepo.get(id))!, { skuId: "sku-pace-tee-ember-s", qty: 1, method: "upi" });
    expect(early).toMatchObject({ ok: false });
    await did(act({ kind: "refund", id }));
    const made = await did(swap((await customerReturnRepo.get(id))!, { skuId: "sku-pace-tee-ember-s", qty: 1, method: "upi" }));
    expect((await orderRepo.get(made))!.payment.storeCredit).toBeGreaterThan(0);
  });
});

describe("on the screens", () => {
  it("a blank reason is refused in words; two quick clicks with a reason make one return", async () => {
    await parcels(["undelivered", 1]);
    renderAs(<ShipmentDetail id="shp-edge-1" />, SUPPORT);
    const button = await screen.findByRole("button", { name: "Mark as lost" });
    fireEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent("Say why the parcel is lost.");
    expect(await mine()).toEqual([]);
    fireEvent.change(screen.getByLabelText("Why the parcel is lost"), { target: { value: "No scan" } });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole("link", { name: "Open the return to refund the customer" })).toBeInTheDocument();
    expect(await mine()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Mark as lost" })).toBeNull();
  });

  it.each([["a delivered parcel", "delivered", SUPPORT], ["a user who may only look", "shipped", "usr-anil"]] as const)("%s has no Mark as lost", async (_what, status, user) => {
    await parcels([status, 1]);
    renderAs(<ShipmentDetail id="shp-edge-1" />, user);
    expect(await screen.findByText("Print packing slip")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as lost" })).toBeNull();
  });

  it("the lost return offers the refund to support only, and no place it returns to", async () => {
    await parcels(["shipped", 1]);
    const id = await did(actor().act(lose()));
    const page = renderAs(<ReturnDetail id={id} />, WAREHOUSE);
    expect(await screen.findByText("Lost by the courier, nothing comes back.")).toBeInTheDocument();
    expect(screen.queryByText("Returns to")).toBeNull();
    expect(screen.queryByRole("button", { name: "Refund as store credit" })).toBeNull();
    page.unmount();
    renderAs(<ReturnDetail id={id} />, SUPPORT);
    expect(await screen.findByRole("button", { name: "Refund as store credit" })).toBeInTheDocument();
  });
});
