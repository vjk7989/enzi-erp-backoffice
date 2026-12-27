// S3.4.1 edge cases: web and RTO customer returns (actions, window, claims, refund invoice choice, exchange, roles, screens).
import { startLost } from "@enzi/domain/sales/customer-return";
import { skusOf, type Style } from "@enzi/domain/product/style";
import { priceFor } from "@enzi/domain/sales/pricing";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import { saleReturnIn } from "@enzi/domain/stock/ledger";
import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { creditRepo, pointsRepo } from "../customers/data";
import { messageRepo } from "../messages/data";
import { orderRepo } from "../orders/data";
import { shipmentRepo } from "../shipments/repo";
import { creditNoteRepo, issueTaxInvoice, taxInvoiceRepo } from "../tax-invoices/data";
import { useReturnAction, useReturnExchange, type ReturnOp } from "./actions";
import { customerReturnRepo, nextReturnNumber, type ReturnRow } from "./data";
import { ReturnDetail } from "./return-detail";
import { ReturnForm } from "./return-form";
import { ReturnsList } from "./returns-list";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const SUPPORT = "usr-neha";
const WAREHOUSE = "usr-rajesh";
const STORE = "usr-priya"; // Bandra
const FINANCE = "usr-farah";
const AUDITOR = "usr-anil";
const NOT_ALLOWED = "You are not allowed to do that.";
const ALL = { pageSize: 100_000 };
const BHIWANDI = "loc-bhiwandi";
const BANDRA = "loc-store-bandra";
const JOGGER = "sku-flex-jogger-sage-s";
const HOODIE = "sku-shift-hoodie-ember-s";
const TEE = "sku-pace-tee-charcoal-xxl";
const styles = seedStyles as never as Style[];
/** IST noon on a day, so the local day is that day whatever the machine's zone. */
const istNoon = (day: string) => new Date(`${day}T06:30:00.000Z`);

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  nav.query = "";
  nav.push.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: istNoon("2026-12-11") });
});
afterEach(() => vi.useRealTimers());

const ledger = async () => (await ledgerRepo.list(ALL)).items;
const stock = (moves: Awaited<ReturnType<typeof ledger>>, skuId: string, state: string, loc = BHIWANDI) => onHand(moves, { skuId, locationId: loc, state: state as never, ownerId: "co-in" });
const ret = async (id: string) => (await customerReturnRepo.get(id))!;
const returns = async () => (await customerReturnRepo.list(ALL)).items;
const count = async () => ({
  returns: (await customerReturnRepo.list(ALL)).total,
  ledger: (await ledgerRepo.list(ALL)).total,
  credit: (await creditRepo.list(ALL)).total,
  points: (await pointsRepo.list(ALL)).total,
  notes: (await creditNoteRepo.list(ALL)).total,
  messages: (await messageRepo.list(ALL)).total,
  orders: (await orderRepo.list(ALL)).total,
});
const line = (skuId: string, qty = 1, reason: "defect" | "too-small" | "changed-mind" = "defect") => ({ skuId, qty, reason });
const hsnOf = (skuId: string) => styles.find((s) => skusOf(s).some((k) => k.id === skuId))!.hsn;

function actor(userId: string) {
  localStorage.setItem(SESSION_KEY, userId);
  const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
  return renderHook(() => ({ act: useReturnAction(), swap: useReturnExchange() }), { wrapper }).result.current;
}

/** A return row written straight to the store, for states the seed does not hold. */
const put = (id: string, over: Partial<ReturnRow> & Pick<ReturnRow, "orderId" | "orderNumber" | "customerId" | "lines">) =>
  customerReturnRepo.createWithId(id, { type: "web", status: "inspected", locationId: BHIWANDI, ...over } as never);
const inspectedAll = (lines: { skuId: string; qty: number }[]) => lines.map((l) => ({ skuId: l.skuId, ready: l.qty, rework: 0, rejected: 0 }));

/**
 * ENZ-100264 (ord-seed-35, cus-018) with two deliveries on two days, each with its own invoice:
 * the tee on SHP-000009 (delivered 8 Dec, MH-W-2627-000009) and the jogger on a new shipment delivered 10 Dec with a new invoice.
 * RET-000008's claim on the tee is declined first, so both pieces are free to claim.
 */
async function twoDeliveries() {
  expect(await actor(SUPPORT).act({ kind: "decline", id: "ret-seed-08", reason: "edge setup" })).toMatchObject({ ok: true });
  const order = (await orderRepo.get("ord-seed-35"))!;
  await orderRepo.update(order.id, { lines: order.lines.map((l) => (l.skuId === JOGGER ? { ...l, shippedQty: 1 } : l)) });
  const inv = await issueTaxInvoice({
    series: "W",
    locationId: BHIWANDI,
    date: "2026-12-09",
    recipient: { name: "Edge Customer", address: "1 Edge Road, Pune" },
    placeOfSupplyState: "MH",
    lines: [{ skuId: JOGGER, hsn: hsnOf(JOGGER), description: "Flex Jogger · Sage · S", qty: 1, unitPrice: 2999 }],
    refType: "shipment",
    refId: "shp-edge-j",
  });
  const h = (at: string, text: string) => ({ at, by: "Edge", text });
  await shipmentRepo.createWithId("shp-edge-j", {
    number: "SHP-000099",
    orderId: order.id,
    lines: [{ skuId: JOGGER, qty: 1 }],
    status: "delivered",
    attempts: [],
    history: [h("2026-12-09T04:30:00.000Z", "Shipment created"), h("2026-12-09T05:30:00.000Z", "Picked"), h("2026-12-09T07:00:00.000Z", "Packed"), h("2026-12-10T11:00:00.000Z", "Delivered")],
    invoiceId: inv.id,
    carrier: "DTDC",
    trackingNo: "DTDC-EDGE",
    shippedAt: "2026-12-09",
  } as never);
  return inv;
}

describe("the 15-day window, from the earliest delivery among the returned SKUs", () => {
  it("one delivery (28 Nov): day 15 (13 Dec) is accepted, day 16 (14 Dec) is refused", async () => {
    vi.setSystemTime(istNoon("2026-12-13"));
    expect(await actor(SUPPORT).act({ kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER)] })).toMatchObject({ ok: true });
    localStorage.clear();
    vi.setSystemTime(istNoon("2026-12-14"));
    const before = await count();
    expect(await actor(SUPPORT).act({ kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER)] })).toEqual({ ok: false, error: "Returns are accepted for 15 days after delivery." });
    expect(await count()).toEqual(before);
  });

  it("mixed dates (tee 8 Dec, jogger 10 Dec): both on day 15 of the tee are fine; on day 16 both are refused though the jogger alone is still in", async () => {
    await twoDeliveries();
    const base = (await returns()).length;
    vi.setSystemTime(istNoon("2026-12-24")); // tee day 16, jogger day 14
    const { act } = actor(SUPPORT);
    expect(await act({ kind: "request", orderId: "ord-seed-35", lines: [line(TEE), line(JOGGER)] })).toMatchObject({ ok: false, error: expect.stringContaining("15 days") });
    expect((await returns()).length).toBe(base);
    const jog = await act({ kind: "request", orderId: "ord-seed-35", lines: [line(JOGGER, 1, "changed-mind")] });
    expect(jog).toMatchObject({ ok: true });
    expect((await orderRepo.get("ord-seed-35"))!.lines.map((l) => [l.skuId, l.returnedQty])).toEqual([[TEE, 0], [JOGGER, 1]]);
  });

  it("mixed dates: on the tee's day 15 (23 Dec) the two together are accepted", async () => {
    await twoDeliveries();
    vi.setSystemTime(istNoon("2026-12-23"));
    expect(await actor(SUPPORT).act({ kind: "request", orderId: "ord-seed-35", lines: [line(TEE), line(JOGGER)] })).toMatchObject({ ok: true });
  });

  it("mixed dates: the jogger alone is accepted on its day 15 (25 Dec) and refused on day 16 (26 Dec)", async () => {
    await twoDeliveries();
    vi.setSystemTime(istNoon("2026-12-26"));
    expect(await actor(SUPPORT).act({ kind: "request", orderId: "ord-seed-35", lines: [line(JOGGER)] })).toMatchObject({ ok: false, error: expect.stringContaining("15 days") });
    vi.setSystemTime(istNoon("2026-12-25"));
    expect(await actor(SUPPORT).act({ kind: "request", orderId: "ord-seed-35", lines: [line(JOGGER)] })).toMatchObject({ ok: true });
  });
});

describe("claims", () => {
  it("pieces shipped but not delivered (out for delivery, shipped) cannot be claimed and nothing is written", async () => {
    const { act } = actor(SUPPORT);
    const before = await count();
    expect(await act({ kind: "request", orderId: "ord-seed-36", lines: [line("sku-flex-jogger-sage-xl")] })).toMatchObject({ ok: false, error: expect.stringContaining("not been delivered") });
    expect(await act({ kind: "request", orderId: "ord-seed-34", lines: [line(HOODIE)] })).toMatchObject({ ok: false, error: expect.stringContaining("not been delivered") });
    expect(await count()).toEqual(before);
    expect((await orderRepo.get("ord-seed-36"))!.lines[0].returnedQty).toBe(0);
  });

  it("an RTO'd (undelivered) order cannot get a web return", async () => {
    expect(await actor(SUPPORT).act({ kind: "request", orderId: "ord-seed-40", lines: [line(TEE)] })).toMatchObject({ ok: false });
  });

  it("over-claim: a piece already claimed by an open return is refused (ENZ-100256, RET-000006 in transit)", async () => {
    const before = await count();
    expect(await actor(SUPPORT).act({ kind: "request", orderId: "ord-seed-27", lines: [line("sku-base-layer-navy-xs")] })).toMatchObject({ ok: false, error: expect.stringContaining("Only 0") });
    expect(await count()).toEqual(before);
  });

  it("a declined return frees its piece: the second jogger of ENZ-100255 can be claimed, a third cannot", async () => {
    const { act } = actor(SUPPORT);
    expect(await act({ kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER)] })).toMatchObject({ ok: true });
    expect(await act({ kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER, 1, "too-small")] })).toMatchObject({ ok: false, error: expect.stringContaining("Only 0") });
  });

  it("empty lines, zero, negative, fractional and unknown pieces are refused; an unknown order is refused", async () => {
    const { act } = actor(SUPPORT);
    const before = await count();
    expect(await act({ kind: "request", orderId: "ord-seed-26", lines: [] })).toMatchObject({ ok: false });
    for (const qty of [0, -1, 0.5]) expect(await act({ kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER, qty)] }), String(qty)).toMatchObject({ ok: false });
    expect(await act({ kind: "request", orderId: "ord-seed-26", lines: [line("sku-nope")] })).toMatchObject({ ok: false });
    expect(await act({ kind: "request", orderId: "ord-nope", lines: [line(JOGGER)] })).toEqual({ ok: false, error: "We can't find that order." });
    expect(await act({ kind: "request", orderId: "ord-seed-26", lines: [{ skuId: JOGGER, qty: 1, reason: "" as never }] })).toMatchObject({ ok: false, error: "Choose a reason for each item." });
    expect(await count()).toEqual(before);
  });

  it("a new request gets the next RET number after the seed, and two in a row are consecutive", async () => {
    await twoDeliveries();
    vi.setSystemTime(istNoon("2026-12-12"));
    const { act } = actor(SUPPORT);
    const a = await act({ kind: "request", orderId: "ord-seed-35", lines: [line(TEE)] });
    const b = await act({ kind: "request", orderId: "ord-seed-35", lines: [line(JOGGER)] });
    if (!a.ok || !b.ok) throw new Error("not requested");
    expect([(await ret(a.id)).number, (await ret(b.id)).number]).toEqual(["RET-000009", "RET-000010"]);
    expect(nextReturnNumber([])).toBe("RET-000001");
    expect(nextReturnNumber([undefined, "RET-000007", "bad", "RET-12"])).toBe("RET-000008");
  });
});

describe("status changes in the wrong order are refused and write nothing", () => {
  it("decline with an empty or blank reason; decline after approval; decline an RTO", async () => {
    const { act } = actor(SUPPORT);
    const before = await count();
    for (const reason of ["", " \t "]) expect(await act({ kind: "decline", id: "ret-seed-08", reason }), JSON.stringify(reason)).toEqual({ ok: false, error: "Say why the return is declined." });
    expect(await act({ kind: "decline", id: "ret-seed-07", reason: "late" })).toMatchObject({ ok: false });
    expect(await act({ kind: "decline", id: "ret-seed-05", reason: "rto" })).toMatchObject({ ok: false });
    expect(await count()).toEqual(before);
    expect([(await ret("ret-seed-08")).status, (await ret("ret-seed-07")).status, (await ret("ret-seed-05")).status]).toEqual(["requested", "approved", "received"]);
    expect((await orderRepo.get("ord-seed-35"))!.lines[0].returnedQty).toBe(1);
  });

  it("approve twice: the second is refused; approve an RTO is refused", async () => {
    const { act } = actor(SUPPORT);
    expect(await act({ kind: "approve", id: "ret-seed-08" })).toMatchObject({ ok: true });
    expect(await act({ kind: "approve", id: "ret-seed-08" })).toMatchObject({ ok: false, error: expect.stringContaining("this one is approved") });
    expect(await act({ kind: "approve", id: "ret-seed-05" })).toMatchObject({ ok: false });
  });

  it("in transit before approval is refused", async () => {
    expect(await actor(SUPPORT).act({ kind: "in-transit", id: "ret-seed-08" })).toMatchObject({ ok: false });
    expect((await ret("ret-seed-08")).status).toBe("requested");
  });

  it("receive before in transit (requested, approved) is refused with no stock moved; receive twice is refused", async () => {
    const { act } = actor(WAREHOUSE);
    const before = await count();
    expect(await act({ kind: "receive", id: "ret-seed-08" })).toMatchObject({ ok: false });
    expect(await act({ kind: "receive", id: "ret-seed-07" })).toMatchObject({ ok: false });
    expect(await count()).toEqual(before);
    expect(await act({ kind: "receive", id: "ret-seed-06" })).toMatchObject({ ok: true });
    const once = await count();
    expect(await act({ kind: "receive", id: "ret-seed-06" })).toMatchObject({ ok: false });
    expect(await count()).toEqual(once);
  });

  it("inspect totals under, over, negative, fractional, missing or extra SKU are refused with no stock moved", async () => {
    const { act } = actor(WAREHOUSE);
    const before = await count();
    const bad = [
      [{ skuId: JOGGER, ready: 0, rework: 0, rejected: 0 }],
      [{ skuId: JOGGER, ready: 2, rework: 0, rejected: 0 }],
      [{ skuId: JOGGER, ready: 2, rework: -1, rejected: 0 }],
      [{ skuId: JOGGER, ready: 0.5, rework: 0.5, rejected: 0 }],
      [],
      [{ skuId: JOGGER, ready: 1, rework: 0, rejected: 0 }, { skuId: HOODIE, ready: 0, rework: 0, rejected: 0 }],
      [{ skuId: JOGGER, ready: 1, rework: 0, rejected: 0 }, { skuId: JOGGER, ready: 1, rework: 0, rejected: 0 }],
    ];
    for (const results of bad) expect(await act({ kind: "inspect", id: "ret-seed-03", results }), JSON.stringify(results)).toMatchObject({ ok: false });
    expect(await count()).toEqual(before);
    expect((await ret("ret-seed-03")).status).toBe("received");
  });

  it("inspect before receipt (in transit) and inspect twice are refused", async () => {
    const { act } = actor(WAREHOUSE);
    expect(await act({ kind: "inspect", id: "ret-seed-06", results: inspectedAll([{ skuId: "sku-base-layer-navy-xs", qty: 1 }]) })).toMatchObject({ ok: false });
    expect(await act({ kind: "inspect", id: "ret-seed-03", results: inspectedAll([{ skuId: JOGGER, qty: 1 }]) })).toMatchObject({ ok: true });
    const once = await count();
    expect(await act({ kind: "inspect", id: "ret-seed-03", results: inspectedAll([{ skuId: JOGGER, qty: 1 }]) })).toMatchObject({ ok: false });
    expect(await count()).toEqual(once);
  });

  it("refund before inspection (received, in transit, requested) and refund of a declined return write nothing", async () => {
    const { act } = actor(SUPPORT);
    const before = await count();
    for (const id of ["ret-seed-03", "ret-seed-05", "ret-seed-06", "ret-seed-08", "ret-seed-04"]) expect(await act({ kind: "refund", id }), id).toMatchObject({ ok: false });
    expect(await count()).toEqual(before);
  });

  it("refund twice (one after the other): the second is refused and writes nothing", async () => {
    const { act } = actor(SUPPORT);
    expect(await act({ kind: "refund", id: "ret-seed-02" })).toMatchObject({ ok: true });
    const once = await count();
    expect(await act({ kind: "refund", id: "ret-seed-02" })).toMatchObject({ ok: false, error: expect.stringContaining("this one is refunded") });
    expect(await act({ kind: "refund", id: "ret-seed-01" })).toMatchObject({ ok: false });
    expect(await count()).toEqual(once);
  });

  it("an unknown return id is refused for every step", async () => {
    const before = await count();
    for (const op of [{ kind: "approve", id: "ret-nope" }, { kind: "refund", id: "ret-nope" }] as ReturnOp[]) expect(await actor(SUPPORT).act(op)).toEqual({ ok: false, error: "We can't find that return." });
    expect(await actor(WAREHOUSE).act({ kind: "receive", id: "ret-nope" })).toEqual({ ok: false, error: "We can't find that return." });
    expect(await count()).toEqual(before);
  });
});

describe("refund: which invoice, which credit note number, which points", () => {
  it("the credit note continues the CN series after the seed (MH-CN-2627-00002) and the toast names it", async () => {
    const res = await actor(SUPPORT).act({ kind: "refund", id: "ret-seed-02" });
    if (!res.ok) throw new Error(res.error);
    const note = (await creditNoteRepo.get((await ret("ret-seed-02")).creditNoteId!))!;
    expect(note.number).toBe("MH-CN-2627-00002");
    expect(res.note).toContain("MH-CN-2627-00002");
    expect((await ret("ret-seed-01")).creditNoteId).toBe("cn-seed-01");
    expect(note.id).not.toBe("cn-seed-01");
  });

  it("points reversed for ENZ-100254 add up to exactly the 138 earned, never more", async () => {
    await actor(SUPPORT).act({ kind: "refund", id: "ret-seed-02" });
    const pts = (await pointsRepo.list(ALL)).items.filter((p) => p.ref === "ENZ-100254");
    const earned = pts.filter((p) => p.kind === "earn").reduce((s, p) => s + p.points, 0);
    const reversed = pts.filter((p) => p.kind === "reverse").reduce((s, p) => s + p.points, 0);
    expect([earned, reversed]).toEqual([138, 138]);
  });

  it("pieces that span two invoices are refused with the message, writing nothing", async () => {
    await twoDeliveries();
    await put("ret-span", { orderId: "ord-seed-35", orderNumber: "ENZ-100264", customerId: "cus-018", lines: [line(TEE), line(JOGGER)], inspection: inspectedAll([{ skuId: TEE, qty: 1 }, { skuId: JOGGER, qty: 1 }]) });
    const before = await count();
    expect(await actor(SUPPORT).act({ kind: "refund", id: "ret-span" })).toEqual({ ok: false, error: "No single invoice of this order has all these pieces left to credit." });
    expect(await count()).toEqual(before);
    expect((await ret("ret-span")).status).toBe("inspected");
  });

  it("each piece on its own is credited against the invoice of the shipment that delivered it", async () => {
    const inv = await twoDeliveries();
    await put("ret-tee", { orderId: "ord-seed-35", orderNumber: "ENZ-100264", customerId: "cus-018", lines: [line(TEE)], inspection: inspectedAll([{ skuId: TEE, qty: 1 }]) });
    await put("ret-jog", { orderId: "ord-seed-35", orderNumber: "ENZ-100264", customerId: "cus-018", lines: [line(JOGGER)], inspection: inspectedAll([{ skuId: JOGGER, qty: 1 }]) });
    const { act } = actor(SUPPORT);
    expect(await act({ kind: "refund", id: "ret-jog" })).toMatchObject({ ok: true });
    expect(await act({ kind: "refund", id: "ret-tee" })).toMatchObject({ ok: true });
    const tee9 = (await taxInvoiceRepo.get("tin-seed-09"))!;
    const cited = async (id: string) => (await creditNoteRepo.get((await ret(id)).creditNoteId!))!;
    expect([(await cited("ret-jog")).originalInvoiceNumber, (await cited("ret-tee")).originalInvoiceNumber]).toEqual([inv.number, tee9.number]);
    expect([(await cited("ret-jog")).number, (await cited("ret-tee")).number]).toEqual(["MH-CN-2627-00002", "MH-CN-2627-00003"]);
  });

  it("a pre-check refusal (the invoice has nothing left to credit) writes nothing, not even the status", async () => {
    // The jogger of ENZ-100254 is already credited by MH-CN-2627-00001; a second jogger return on that order cannot be credited.
    await put("ret-again", { orderId: "ord-seed-25", orderNumber: "ENZ-100254", customerId: "cus-002", lines: [line(JOGGER)], inspection: inspectedAll([{ skuId: JOGGER, qty: 1 }]) });
    const before = await count();
    expect(await actor(SUPPORT).act({ kind: "refund", id: "ret-again" })).toMatchObject({ ok: false });
    expect(await count()).toEqual(before);
    expect(await ret("ret-again")).toMatchObject({ status: "inspected" });
    expect((await ret("ret-again")).creditNoteId).toBeUndefined();
  });

  it("an order with no points earned reverses no points (ENZ-100257 through the whole flow)", async () => {
    expect(await actor(SUPPORT).act({ kind: "in-transit", id: "ret-seed-07" })).toMatchObject({ ok: true });
    const wh = actor(WAREHOUSE);
    expect(await wh.act({ kind: "receive", id: "ret-seed-07" })).toMatchObject({ ok: true });
    expect(await wh.act({ kind: "inspect", id: "ret-seed-07", results: [{ skuId: "sku-drift-crew-stone-s", ready: 0, rework: 1, rejected: 0 }] })).toMatchObject({ ok: true });
    const points = (await pointsRepo.list(ALL)).total;
    expect(await actor(SUPPORT).act({ kind: "refund", id: "ret-seed-07" })).toMatchObject({ ok: true });
    expect((await pointsRepo.list(ALL)).total).toBe(points);
    const note = (await creditNoteRepo.get((await ret("ret-seed-07")).creditNoteId!))!;
    expect(note.originalInvoiceNumber).toBe((await taxInvoiceRepo.get("tin-seed-04"))!.number);
    expect(creditBalance((await creditRepo.list(ALL)).items, "cus-014")).toBe(3799);
  });
});

describe("why inspected pieces are not ready (E38.11)", () => {
  it("a rejected and a reworked piece keep the customer's reasons in the ledger, a ready one none", async () => {
    await put("ret-why", { orderId: "ord-seed-25", orderNumber: "ENZ-100254", customerId: "cus-002", lines: [line(JOGGER, 2, "defect"), line(JOGGER, 1, "changed-mind"), line(TEE, 1, "too-small")], status: "received" });
    const common = { locationId: BHIWANDI, ownerId: "co-in", at: new Date().toISOString(), by: "edge", refType: "customer-return", refId: "ret-why" };
    await ledgerRepo.append([saleReturnIn({ ...common, skuId: JOGGER, qty: 3 }), saleReturnIn({ ...common, skuId: TEE, qty: 1 })]);
    const results = [{ skuId: JOGGER, ready: 1, rework: 1, rejected: 1 }, { skuId: TEE, ready: 0, rework: 0, rejected: 1 }];
    expect(await actor(WAREHOUSE).act({ kind: "inspect", id: "ret-why", results })).toMatchObject({ ok: true });
    const rows = (await ledger()).filter((m) => m.refId === "ret-why" && m.kind === "state-change" && m.qty > 0);
    const why = "Customer return: Defect, Changed my mind";
    expect(Object.fromEntries(rows.map((m) => [`${m.skuId} ${m.state}`, m.reason]))).toEqual({
      [`${JOGGER} ready`]: undefined,
      [`${JOGGER} rework`]: why,
      [`${JOGGER} rejected`]: why,
      [`${TEE} rejected`]: "Customer return: Too small",
    });
  });
});

describe("RTO", () => {
  it("received once; then the panel no longer lists it (and hides when nothing is left)", async () => {
    const v = renderAs(<ReturnsList />, WAREHOUSE);
    expect(await screen.findByRole("link", { name: "SHP-000006" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Receive" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith(expect.stringContaining("/selling/customer-returns/view?id=")));
    v.unmount();
    renderAs(<ReturnsList />, WAREHOUSE);
    await screen.findByText("9 of 9 returns");
    expect(screen.queryByText("Receive courier return (RTO)")).toBeNull();
    expect(screen.queryByRole("link", { name: "SHP-000006" })).toBeNull();
  });

  it("a store user (Bandra) cannot receive a parcel at Bhiwandi: refused, nothing written, shipment still on its way back", async () => {
    const before = await count();
    expect(await actor(STORE).act({ kind: "rto", shipmentId: "shp-seed-06" })).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await count()).toEqual(before);
    expect((await shipmentRepo.get("shp-seed-06"))!.status).toBe("rto-in-transit");
    expect((await orderRepo.get("ord-seed-40"))!.lines[0].returnedQty).toBe(0);
  });

  it("the panel offers no Receive button to a store user, whose receipt at Bhiwandi would always be refused", async () => {
    renderAs(<ReturnsList />, STORE);
    await screen.findByRole("link", { name: "SHP-000006" });
    expect(screen.queryByRole("button", { name: "Receive" })).toBeNull();
  });

  it("a delivered, an unknown or the seeded RET-5 shipment is refused and nothing is written", async () => {
    const { act } = actor(WAREHOUSE);
    const before = await count();
    expect(await act({ kind: "rto", shipmentId: "shp-seed-01" })).toMatchObject({ ok: false });
    expect(await act({ kind: "rto", shipmentId: "shp-nope" })).toEqual({ ok: false, error: "We can't find that shipment." });
    expect(await act({ kind: "rto", shipmentId: "shp-seed-05" })).toEqual({ ok: false, error: "This parcel already has a return." });
    expect(await count()).toEqual(before);
    expect((await shipmentRepo.get("shp-seed-05"))!.status).toBe("rto-in-transit");
  });

  it("support (manages, does not inspect) cannot receive an RTO", async () => {
    expect(await actor(SUPPORT).act({ kind: "rto", shipmentId: "shp-seed-06" })).toEqual({ ok: false, error: NOT_ALLOWED });
  });

  it("an RTO goes on to inspection and refund, credited against its own shipment's invoice", async () => {
    const wh = actor(WAREHOUSE);
    const r = await wh.act({ kind: "rto", shipmentId: "shp-seed-06" });
    if (!r.ok) throw new Error(r.error);
    expect(await wh.act({ kind: "inspect", id: r.id, results: inspectedAll([{ skuId: TEE, qty: 1 }]) })).toMatchObject({ ok: true });
    expect(await actor(SUPPORT).act({ kind: "approve", id: r.id })).toMatchObject({ ok: false });
    expect(await actor(SUPPORT).act({ kind: "refund", id: r.id })).toMatchObject({ ok: true });
    const row = await ret(r.id);
    expect(row).toMatchObject({ status: "refunded", refund: { amount: 2499 }, shipmentId: "shp-seed-06" });
    expect((await creditNoteRepo.get(row.creditNoteId!))!.originalInvoiceNumber).toBe((await taxInvoiceRepo.get("tin-seed-06"))!.number);
  });
});

describe("exchange from the store credit", () => {
  /** cus-002 after RET-000002 is refunded: ₹3,999 of credit (the seed's ₹2,999 from RET-000001 is spent first). */
  async function refunded() {
    const { act } = actor(SUPPORT);
    await creditRepo.create({ at: "2026-12-10", customerId: "cus-002", kind: "spend", amount: 2999, ref: "edge-seed-spent" } as never);
    expect(await act({ kind: "refund", id: "ret-seed-02" })).toMatchObject({ ok: true });
    const moves = await ledger();
    const hit = styles.flatMap((s) => skusOf(s).map((k) => ({ k, s }))).find(({ k, s }) => stock(moves, k.id, "ready") >= 30 && priceFor(s, { member: true }) < 3999);
    if (!hit) throw new Error("no stocked SKU under ₹3,999");
    return { sku: hit.k.id, price: priceFor(hit.s, { member: true }) };
  }
  const balance = async () => creditBalance((await creditRepo.list(ALL)).items, "cus-002");

  it("credit exceeding the order: all paid from credit, nothing to pay, and the rest stays for another exchange", async () => {
    const { sku, price } = await refunded();
    expect(await balance()).toBe(3999);
    const { swap } = actor(SUPPORT);
    const a = await swap(await ret("ret-seed-02"), { skuId: sku, qty: 1, method: "card" });
    if (!a.ok) throw new Error(a.error);
    expect((await orderRepo.get(a.id))!.payment).toMatchObject({ storeCredit: price, amount: 0 });
    expect(await balance()).toBe(Math.round((3999 - price) * 100) / 100);
    const b = await swap(await ret("ret-seed-02"), { skuId: sku, qty: 1, method: "upi" }); // runs again while credit remains
    if (!b.ok) throw new Error(b.error);
    const left = Math.round((3999 - price) * 100) / 100;
    expect((await orderRepo.get(b.id))!.payment).toMatchObject({ storeCredit: Math.min(price, left), amount: Math.round((price - Math.min(price, left)) * 100) / 100, method: "upi" });
  });

  it("credit covering exactly the order: nothing left to pay and the balance reaches zero", async () => {
    const { sku, price } = await refunded();
    await creditRepo.create({ at: "2026-12-11", customerId: "cus-002", kind: "spend", amount: Math.round((3999 - price) * 100) / 100, ref: "edge-trim" } as never);
    const res = await actor(SUPPORT).swap(await ret("ret-seed-02"), { skuId: sku, qty: 1, method: "netbanking" });
    if (!res.ok) throw new Error(res.error);
    expect((await orderRepo.get(res.id))!.payment).toMatchObject({ storeCredit: price, amount: 0 });
    expect(await balance()).toBe(0);
  });

  it("credit covering part: credit first, the rest by the chosen method; ship-to is the original order's", async () => {
    const { sku, price } = await refunded();
    const qty = Math.floor(3999 / price) + 1; // just over the credit
    const res = await actor(SUPPORT).swap(await ret("ret-seed-02"), { skuId: sku, qty, method: "wallet" });
    if (!res.ok) throw new Error(res.error);
    const order = (await orderRepo.get(res.id))!;
    expect(order.payment).toMatchObject({ storeCredit: 3999, amount: Math.round((qty * price - 3999) * 100) / 100, method: "wallet" });
    const original = (await orderRepo.get("ord-seed-25"))!;
    expect({ ...order.shipTo }).toMatchObject({ name: original.shipTo.name, line: original.shipTo.line, city: original.shipTo.city, stateCode: original.shipTo.stateCode, pin: original.shipTo.pin });
    expect(order.customerId).toBe("cus-002");
    expect(await balance()).toBe(0);
  });

  it("a double click makes one exchange order; warehouse and auditor cannot exchange; a bad quantity is refused", async () => {
    const { sku } = await refunded();
    const orders = (await orderRepo.list(ALL)).total;
    const { swap } = actor(SUPPORT);
    const r = await ret("ret-seed-02");
    const [a, b] = await Promise.all([swap(r, { skuId: sku, qty: 1, method: "upi" }), swap(r, { skuId: sku, qty: 1, method: "upi" })]);
    expect([a.ok, b.ok]).toEqual([true, true]);
    expect((await orderRepo.list(ALL)).total).toBe(orders + 1);
    for (const u of [WAREHOUSE, AUDITOR, FINANCE]) expect(await actor(u).swap(r, { skuId: sku, qty: 1, method: "upi" }), u).toEqual({ ok: false, error: NOT_ALLOWED });
    for (const qty of [0, -1, 1.5]) expect(await actor(SUPPORT).swap(r, { skuId: sku, qty, method: "upi" }), String(qty)).toMatchObject({ ok: false });
    expect(await actor(SUPPORT).swap(r, { skuId: "sku-nope", qty: 1, method: "upi" })).toMatchObject({ ok: false });
    expect((await orderRepo.list(ALL)).total).toBe(orders + 1);
  });
});

describe("concurrency: a double click runs each step once", () => {
  const twice = async (userId: string, op: ReturnOp) => {
    const { act } = actor(userId);
    const [a, b] = await Promise.all([act(op), act(op)]);
    expect(a).toEqual(b);
    return a;
  };

  it("request: one return, the order claims one piece", async () => {
    const before = (await returns()).length;
    expect(await twice(SUPPORT, { kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER)] })).toMatchObject({ ok: true });
    expect((await returns()).length).toBe(before + 1);
    expect((await orderRepo.get("ord-seed-26"))!.lines[0].returnedQty).toBe(2);
  });

  it("two different requests for the last piece at the same moment: only one is accepted", async () => {
    const { act } = actor(SUPPORT);
    const res = await Promise.all([act({ kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER, 1, "defect")] }), act({ kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER, 1, "too-small")] })]);
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect((await orderRepo.get("ord-seed-26"))!.lines[0].returnedQty).toBe(2);
  });

  it("approve and decline clicked together: only the first wins", async () => {
    const { act } = actor(SUPPORT);
    const [a, d] = await Promise.all([act({ kind: "approve", id: "ret-seed-08" }), act({ kind: "decline", id: "ret-seed-08", reason: "x" })]);
    expect([a.ok, d.ok]).toEqual([true, false]);
    expect((await ret("ret-seed-08")).status).toBe("approved");
    expect((await orderRepo.get("ord-seed-35"))!.lines[0].returnedQty).toBe(1);
  });

  it("decline: the piece goes back once", async () => {
    expect(await twice(SUPPORT, { kind: "decline", id: "ret-seed-08", reason: "Worn" })).toMatchObject({ ok: true });
    expect((await orderRepo.get("ord-seed-35"))!.lines[0].returnedQty).toBe(0);
  });

  it("in transit: once", async () => {
    expect(await twice(SUPPORT, { kind: "in-transit", id: "ret-seed-07" })).toMatchObject({ ok: true });
    expect((await ret("ret-seed-07")).status).toBe("in-transit");
  });

  it("receive: one movement and one message", async () => {
    const before = await count();
    expect(await twice(WAREHOUSE, { kind: "receive", id: "ret-seed-06" })).toMatchObject({ ok: true });
    const after = await count();
    expect([after.ledger - before.ledger, after.messages - before.messages]).toEqual([1, 1]);
  });

  it("inspect: one pair of state-change movements", async () => {
    const before = await count();
    expect(await twice(WAREHOUSE, { kind: "inspect", id: "ret-seed-03", results: inspectedAll([{ skuId: JOGGER, qty: 1 }]) })).toMatchObject({ ok: true });
    expect((await count()).ledger - before.ledger).toBe(2);
  });

  it("refund: one credit entry, one credit note, one message", async () => {
    const before = await count();
    expect(await twice(SUPPORT, { kind: "refund", id: "ret-seed-02" })).toMatchObject({ ok: true });
    const after = await count();
    expect([after.credit - before.credit, after.notes - before.notes, after.messages - before.messages]).toEqual([1, 1, 1]);
  });

  it("RTO: one return, one movement", async () => {
    const before = await count();
    expect(await twice(WAREHOUSE, { kind: "rto", shipmentId: "shp-seed-06" })).toMatchObject({ ok: true });
    const after = await count();
    expect([after.returns - before.returns, after.ledger - before.ledger]).toEqual([1, 1]);
  });
});

describe("a ledger refusal writes nothing", () => {
  it("inspecting pieces that are not awaiting inspection: the ledger refuses, the return stays received", async () => {
    // A received return whose piece never came in through the ledger.
    await put("ret-ghost", { orderId: "ord-seed-28", orderNumber: "ENZ-100257", customerId: "cus-014", lines: [line("sku-drift-crew-stone-s")], status: "received" });
    expect(stock(await ledger(), "sku-drift-crew-stone-s", "awaiting-inspection")).toBe(0);
    const before = await count();
    expect(await actor(WAREHOUSE).act({ kind: "inspect", id: "ret-ghost", results: inspectedAll([{ skuId: "sku-drift-crew-stone-s", qty: 1 }]) })).toMatchObject({ ok: false });
    expect(await count()).toEqual(before);
    expect(await ret("ret-ghost")).toMatchObject({ status: "received" });
    expect((await ret("ret-ghost")).inspection).toBeUndefined();
  });
});

describe("roles", () => {
  it("finance and auditor are read-only: every step is refused and nothing changes", async () => {
    const ops: ReturnOp[] = [
      { kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER)] },
      { kind: "approve", id: "ret-seed-08" },
      { kind: "decline", id: "ret-seed-08", reason: "x" },
      { kind: "in-transit", id: "ret-seed-07" },
      { kind: "receive", id: "ret-seed-06" },
      { kind: "inspect", id: "ret-seed-03", results: inspectedAll([{ skuId: JOGGER, qty: 1 }]) },
      { kind: "refund", id: "ret-seed-02" },
      { kind: "rto", shipmentId: "shp-seed-06" },
    ];
    const before = await count();
    for (const u of [FINANCE, AUDITOR]) {
      const { act } = actor(u);
      for (const op of ops) expect(await act(op), `${u} ${op.kind}`).toEqual({ ok: false, error: NOT_ALLOWED });
    }
    expect(await count()).toEqual(before);
  });

  it("support manages (request, approve, in transit, refund) but cannot inspect", async () => {
    const { act } = actor(SUPPORT);
    expect(await act({ kind: "inspect", id: "ret-seed-03", results: inspectedAll([{ skuId: JOGGER, qty: 1 }]) })).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await act({ kind: "in-transit", id: "ret-seed-07" })).toMatchObject({ ok: true });
  });

  it("warehouse inspects but cannot request, decline, mark in transit or refund", async () => {
    const { act } = actor(WAREHOUSE);
    for (const op of [
      { kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER)] },
      { kind: "decline", id: "ret-seed-08", reason: "x" },
      { kind: "in-transit", id: "ret-seed-07" },
      { kind: "refund", id: "ret-seed-02" },
    ] as ReturnOp[])
      expect(await act(op), op.kind).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await act({ kind: "inspect", id: "ret-seed-03", results: inspectedAll([{ skuId: JOGGER, qty: 1 }]) })).toMatchObject({ ok: true });
  });

  it("a store user inspects only at their own store: Bhiwandi refused, Bandra accepted", async () => {
    const { act } = actor(STORE);
    expect(await act({ kind: "inspect", id: "ret-seed-03", results: inspectedAll([{ skuId: JOGGER, qty: 1 }]) })).toEqual({ ok: false, error: NOT_ALLOWED });
    expect(await act({ kind: "receive", id: "ret-seed-06" })).toEqual({ ok: false, error: NOT_ALLOWED });
    await put("ret-bandra", { orderId: "ord-seed-25", orderNumber: "ENZ-100254", customerId: "cus-002", lines: [line(JOGGER)], status: "received", locationId: BANDRA });
    await ledgerRepo.append([saleReturnIn({ skuId: JOGGER, locationId: BANDRA, ownerId: "co-in", qty: 1, at: new Date().toISOString(), by: "edge", refType: "customer-return", refId: "ret-bandra" })]);
    expect(await act({ kind: "inspect", id: "ret-bandra", results: inspectedAll([{ skuId: JOGGER, qty: 1 }]) })).toMatchObject({ ok: true });
    expect(stock(await ledger(), JOGGER, "ready", BANDRA)).toBeGreaterThanOrEqual(1);
  });

  it("finance sees no action on any seeded return", async () => {
    for (const id of ["ret-seed-08", "ret-seed-07", "ret-seed-06", "ret-seed-03", "ret-seed-02", "ret-seed-01"]) {
      const v = renderAs(<ReturnDetail id={id} />, FINANCE);
      await screen.findByText(`RET-00000${id.slice(-1)}`);
      for (const name of ["Approve", "Decline", "Reverse pickup booked (demo)", "Receive at Bhiwandi", "Save inspection", "Refund as store credit", "Exchange"])
        expect(screen.queryByRole("button", { name }), `${id} ${name}`).toBeNull();
      v.unmount();
    }
  });

  it("a store user sees no Receive or Save inspection on a Bhiwandi return", async () => {
    const v = renderAs(<ReturnDetail id="ret-seed-06" />, STORE);
    await screen.findByText("RET-000006");
    expect(screen.queryByRole("button", { name: "Receive at Bhiwandi" })).toBeNull();
    v.unmount();
    renderAs(<ReturnDetail id="ret-seed-03" />, STORE);
    await screen.findByText("RET-000003");
    expect(screen.queryByRole("button", { name: "Save inspection" })).toBeNull();
  });
});

describe("screens", () => {
  it("chip counts against the seed, the Web type chip, and the counts move after an approval", async () => {
    const v = renderAs(<ReturnsList />, FOUNDER);
    await screen.findByText("8 of 8 returns");
    fireEvent.click(screen.getByRole("radio", { name: "Web" }));
    await screen.findByText("7 of 8 returns");
    fireEvent.click(screen.getByRole("radio", { name: "All types" }));
    await screen.findByText("8 of 8 returns");
    v.unmount();
    expect(await actor(SUPPORT).act({ kind: "approve", id: "ret-seed-08" })).toMatchObject({ ok: true });
    renderAs(<ReturnsList />, FOUNDER);
    await screen.findByText("8 of 8 returns");
    for (const [name, n] of [["Requested", 0], ["To receive", 3]] as const) {
      fireEvent.click(screen.getByRole("radio", { name }));
      await screen.findByText(`${n} of 8 returns`);
    }
  });

  it("decline with a blank reason on the view shows the error and leaves the return requested", async () => {
    renderAs(<ReturnDetail id="ret-seed-08" />, SUPPORT);
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Say why the return is declined.");
    expect((await ret("ret-seed-08")).status).toBe("requested");
  });

  it("the refunded RET-000001 shows its own credit note number", async () => {
    renderAs(<ReturnDetail id="ret-seed-01" />, SUPPORT);
    expect(await screen.findByRole("link", { name: "MH-CN-2627-00001" })).toBeInTheDocument();
  });

  it("an unknown return id shows the not-found state", async () => {
    renderAs(<ReturnDetail id="ret-nope" />, SUPPORT);
    expect(await screen.findByText("We could not find this return.")).toBeInTheDocument();
  });

  it("the new-return form: no order chosen, an unknown order, and a role that cannot manage", async () => {
    const a = renderAs(<ReturnForm />, SUPPORT);
    expect(await screen.findByText("No order was chosen.")).toBeInTheDocument();
    a.unmount();
    nav.query = "order=ord-nope";
    const b = renderAs(<ReturnForm />, SUPPORT);
    expect(await screen.findByText("We could not find this order.")).toBeInTheDocument();
    b.unmount();
    nav.query = "order=ord-seed-26";
    renderAs(<ReturnForm />, WAREHOUSE);
    expect(await screen.findByText("You cannot start a return.")).toBeInTheDocument();
  });

  it("the new-return form: nothing chosen, then a quantity without a reason, are refused and write nothing", async () => {
    nav.query = "order=ord-seed-26";
    renderAs(<ReturnForm />, SUPPORT);
    const submit = await screen.findByRole("button", { name: "Request return" });
    const before = await count();
    fireEvent.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose what to return.");
    fireEvent.change(screen.getByLabelText("Returning now"), { target: { value: "1" } });
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Choose a reason for each item."));
    expect(await count()).toEqual(before);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("the new-return form: with a reason, a double submit makes one return and opens it", async () => {
    nav.query = "order=ord-seed-26";
    renderAs(<ReturnForm />, SUPPORT);
    fireEvent.change(await screen.findByLabelText("Returning now"), { target: { value: "1" } });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Reason" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Defect" }));
    const before = (await returns()).length;
    const submit = screen.getByRole("button", { name: "Request return" });
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith(expect.stringContaining("/selling/customer-returns/view?id=")));
    expect((await returns()).length).toBe(before + 1);
    expect(nav.push).toHaveBeenCalledTimes(1);
  });
});

describe("a lost parcel (E33.9)", () => {
  /** ENZ-100263 has two hoodies of 3,999; SHP-000010 holds one. Paid 6,000.25 cash, 998.75 credit and 999 points; 60 points earned. */
  async function lostHoodie() {
    const seeded = (await orderRepo.get("ord-seed-34"))!;
    await orderRepo.update(seeded.id, { payment: { ...seeded.payment, amount: 6000.25, storeCredit: 998.75, points: 999 } });
    for (const [kind, points] of [["earn", 60], ["redeem", 999]] as const) await pointsRepo.create({ at: "2026-12-05", customerId: seeded.customerId, kind, points, ref: seeded.number });
    const order = (await orderRepo.get(seeded.id))!;
    const started = startLost(order, { id: "ret-lost", lines: [{ skuId: HOODIE, qty: 1, reason: "other" }] });
    if (!started.ok) throw new Error(started.error);
    const { id, ...row } = started.ret;
    await customerReturnRepo.createWithId(id, { ...row, number: "RET-000901", shipmentId: "shp-seed-10" } as never);
    await orderRepo.update(order.id, started.orderPatch);
    await shipmentRepo.update("shp-seed-10", { status: "lost" });
    return order;
  }

  it("a double click refunds once: half the paid money, half the points, the whole invoice credited, no stock moved", async () => {
    const order = await lostHoodie();
    const before = await count();
    const { act } = actor(SUPPORT);
    const [a, b] = await Promise.all([act({ kind: "refund", id: "ret-lost" }), act({ kind: "refund", id: "ret-lost" })]);
    expect(a).toMatchObject({ ok: true });
    expect(b).toEqual(a);
    expect(await count()).toEqual({ ...before, credit: before.credit + 1, points: before.points + 2, notes: before.notes + 1, messages: before.messages + 1 });

    const row = await ret("ret-lost");
    expect(row).toMatchObject({ type: "lost", status: "refunded", refund: { value: 3999, amount: 3499.5 } });
    expect((await creditRepo.list(ALL)).items.filter((c) => c.ref === "ret-lost")).toEqual([expect.objectContaining({ kind: "issue", customerId: order.customerId, amount: 3499.5 })]);
    const points = (await pointsRepo.list(ALL)).items.filter((p) => p.ref === order.number && (p.kind === "reverse" || p.kind === "restore"));
    expect(points.map((p) => [p.kind, p.points]).sort()).toEqual([["restore", 500], ["reverse", 30]]);
    const note = (await creditNoteRepo.get(row.creditNoteId!))!;
    expect(note.originalInvoiceNumber).toBe("MH-W-2627-000010");
    expect(note.totals).toMatchObject({ taxable: 3388.98, cgst: 0, sgst: 0, igst: 610.02, total: 3999 });
  });

  it("the returns list has a Lost chip that shows it, ready to refund", async () => {
    await lostHoodie();
    renderAs(<ReturnsList />, FOUNDER);
    await screen.findByText("9 of 9 returns");
    fireEvent.click(screen.getByRole("radio", { name: "Lost" }));
    await screen.findByText("1 of 9 returns");
    expect(screen.getByRole("row", { name: /RET-000901/ })).toHaveTextContent("Inspected, to refund");
  });
});
