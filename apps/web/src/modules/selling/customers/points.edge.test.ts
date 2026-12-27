// E35.5 edges: when the return window of a web order starts, and the till and the website refusing the same waiting points.
import type { Customer } from "@enzi/domain/sales/customer";
import type { Order } from "@enzi/domain/sales/order";
import type { Shipment } from "@enzi/domain/sales/shipment";
import type { Style } from "@enzi/domain/product/style";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import customerSeed from "@/src/data/seed/selling/customers.json";
import shippedSeed from "@/src/data/seed/selling/orders-shipped.json";
import shipmentSeed from "@/src/data/seed/selling/shipments.json";
import styleSeed from "@/src/data/seed/stock/styles.json";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { messageRepo } from "../messages/data";
import { orderRepo, useCreateOrder } from "../orders/data";
import { shipmentRepo } from "../shipments/repo";
import { taxInvoiceRepo } from "../tax-invoices/data";
import { saleRepo, sessionRepo, useSell } from "../till/data";
import { creditRepo, pointsRepo } from "./data";
import { pointStartFrom } from "./points";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const REF = "ENZ-100900";
const NOON = "2026-12-04T06:30:00.000Z"; // 12:00 in India
const entry = { at: "2026-12-01", customerId: "c1", kind: "earn" as const, points: 10, ref: REF };
const line = (qty: number, shippedQty: number, cancelledQty = 0) => ({ skuId: "a", qty, unitPrice: 100, reservedQty: qty - shippedQty - cancelledQty, shippedQty, cancelledQty, returnedQty: 0 });
const order = (...lines: Order["lines"]) => ({ id: "o1", number: REF, lines });
/** A parcel as the shipment steps leave it; a delivered one carries its "Delivered" line. */
const parcel = (status: Shipment["status"], at = NOON, over: Partial<Shipment> = {}) =>
  ({ orderId: "o1", status, updatedAt: at, history: [{ at: "2026-12-02T06:30:00.000Z", by: "x", text: "Shipment created" }, ...(status === "delivered" ? [{ at, by: "x", text: "Delivered" }] : [])], ...over }) as unknown as Shipment;
const start = (o: ReturnType<typeof order>, ...parcels: Shipment[]) => pointStartFrom([o], parcels)(entry);

describe("pointStartFrom (edges)", () => {
  it("paid only, and part delivered with one piece still to send: no date", () => {
    expect(start(order(line(1, 0)))).toBeNull();
    expect(start(order(line(1, 1), line(3, 2)), parcel("delivered"))).toBeNull();
  });

  it("two parcels: no date until the second arrives, then its day, whatever the order they are listed in", () => {
    const o = order(line(2, 2));
    const [one, two] = [parcel("delivered"), parcel("delivered", "2026-12-09T06:30:00.000Z")];
    for (const s of ["shipped", "out-for-delivery", "undelivered", "rto-in-transit"] as const) expect(start(o, one, parcel(s))).toBeNull();
    expect(start(o, one, two)).toBe("2026-12-09");
    expect(start(o, two, one)).toBe("2026-12-09");
  });

  it("one parcel came back after the other arrived: the day of the one that arrived; all came back: no date", () => {
    const o = order(line(2, 2));
    const back = parcel("rto-received", "2026-12-20T06:30:00.000Z");
    expect(start(o, parcel("delivered"), back)).toBe("2026-12-04");
    expect(start(o, back, back)).toBeNull();
  });

  it("a lost parcel is not waited for: the day the other one arrived; all lost, or a piece or parcel still to come: no date", () => {
    const o = order(line(2, 2));
    const lost = parcel("lost", "2026-12-20T06:30:00.000Z");
    expect(start(o, parcel("delivered"), lost)).toBe("2026-12-04");
    expect(start(o, lost, parcel("delivered"))).toBe("2026-12-04");
    expect(start(o, lost, lost)).toBeNull();
    expect(start(o, lost, parcel("shipped"))).toBeNull();
    expect(start(order(line(3, 2)), parcel("delivered"), lost)).toBeNull();
  });

  it("a cancelled line or piece is not waited for; an order cancelled whole has no date", () => {
    expect(start(order(line(2, 0, 2), line(3, 2, 1)), parcel("delivered"))).toBe("2026-12-04");
    expect(start(order(line(2, 0, 2)))).toBeNull();
  });

  it("the delivery day is the day in India at 23:30 and at 00:30, not the day of a later change", () => {
    const o = order(line(1, 1));
    expect(start(o, parcel("delivered", "2026-12-04T18:00:00.000Z"))).toBe("2026-12-04"); // 23:30 on the 4th
    expect(start(o, parcel("delivered", "2026-12-04T19:00:00.000Z"))).toBe("2026-12-05"); // 00:30 on the 5th
    expect(start(o, parcel("delivered", NOON, { updatedAt: "2026-12-30T06:30:00.000Z" }))).toBe("2026-12-04");
  });

  it("a reference we do not have starts on its own day, and another order's parcels do not count", () => {
    const own = pointStartFrom([order(line(1, 1))], [parcel("delivered"), parcel("shipped", NOON, { orderId: "o2" })]);
    expect(own({ ...entry, ref: "demo-ord-1b", at: "2026-03-09" })).toBe("2026-03-09");
    expect(own(entry)).toBe("2026-12-04");
  });
});

describe("till and website with a web order's points", () => {
  const ALL = { pageSize: 1_000_000 };
  const BANDRA = "loc-store-bandra";
  const PACE = (styleSeed as unknown as Style[]).find((s) => s.code === "pace-tee")!;
  const SKU = "sku-pace-tee-ember-m";
  const AARAV = customerSeed.find((c) => c.id === "cus-001") as unknown as Customer; // 51 old points, earned 9 March
  const clock = (iso: string) => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
  };
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("enzi:v1:promotions", "[]");
    localStorage.setItem(SESSION_KEY, "usr-sujith");
  });
  afterEach(() => vi.useRealTimers());

  it("both refuse on the last return day and write nothing; both take the points the day after", async () => {
    clock("2026-12-16T06:30:00.000Z");
    const { result } = renderHook(() => ({ sell: useSell(), create: useCreateOrder() }), { wrapper: AppProviders });
    const base = shippedSeed[0]!;
    await orderRepo.createWithId("ord-wait", { ...base, number: REF, customerId: AARAV.id, lines: [line(1, 1)].map((l) => ({ ...l, skuId: SKU })) } as never);
    // delivered on 1 Dec at 23:30 in India, so returns are taken up to 16 Dec
    await shipmentRepo.create({ ...shipmentSeed[0]!, number: "SHP-000900", orderId: "ord-wait", lines: [{ skuId: SKU, qty: 1 }], history: [{ at: "2026-12-01T18:00:00.000Z", by: "x", text: "Delivered" }] } as never);
    await pointsRepo.create({ at: "2026-11-20", customerId: AARAV.id, kind: "earn", points: 126, ref: REF });
    const moves = (await ledgerRepo.list(ALL)).items;
    await ledgerRepo.append([{ ...moves.find((m) => m.kind === "opening")!, skuId: SKU, locationId: BANDRA, state: "ready", ownerId: "co-in", qty: 5, binId: undefined, lotId: undefined }].map(({ id: _i, createdAt: _c, updatedAt: _u, ...m }) => m) as never);
    if (!(await sessionRepo.list(ALL)).items.some((s) => s.storeId === BANDRA && s.status === "open")) await sessionRepo.create({ storeId: BANDRA, openedAt: "2026-12-16T04:00:00.000Z", openedBy: "x", float: 2000, status: "open" });

    const till = (points: number) => result.current.sell({ storeId: BANDRA, lines: [{ skuId: SKU, qty: 1 }], tenders: [{ method: "points", amount: points }, { method: "card", amount: PACE.memberPrice! - points }], customer: AARAV });
    const web = (points: number) =>
      result.current.create({ phone: "9800010001", shipTo: { name: "Demo Buyer", line: "12 Demo Road", city: "Pune", stateCode: "MH", pin: "411001" }, lines: [{ skuId: SKU, qty: 1 }], method: "upi", points, credit: 0 });
    const repos = { orderRepo, shipmentRepo, saleRepo, ledgerRepo, pointsRepo, creditRepo, taxInvoiceRepo, messageRepo };
    const counts = async () => Object.fromEntries(await Promise.all(Object.entries(repos).map(async ([k, r]) => [k, (await r.list(ALL)).total])));

    const before = await counts();
    const refusal = { ok: false, error: "Only 51 points can be used now; 126 more after the return window." };
    expect(await till(52)).toEqual(refusal);
    expect(await web(52)).toEqual(refusal);
    expect(await counts()).toEqual(before);

    clock("2026-12-17T06:30:00.000Z");
    expect(await till(100)).toMatchObject({ ok: true }); // 177 can be used: 100 at the till, 77 on the website
    expect(await web(78)).toMatchObject({ ok: false });
    expect(await web(77)).toMatchObject({ ok: true });
    const spent = (await pointsRepo.list(ALL)).items.filter((p) => p.customerId === AARAV.id && p.kind === "redeem").map((p) => p.points);
    expect(spent.sort((a, b) => a - b)).toEqual([77, 100]);
  });
});
