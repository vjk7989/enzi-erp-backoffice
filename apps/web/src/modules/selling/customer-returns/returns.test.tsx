import { skusOf } from "@enzi/domain/product/style";
import { priceFor } from "@enzi/domain/sales/pricing";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { creditRepo, pointsRepo } from "../customers/data";
import { messageRepo } from "../messages/data";
import { orderRepo } from "../orders/data";
import { shipmentRepo } from "../shipments/repo";
import { creditNoteRepo } from "../tax-invoices/data";
import { useReturnAction, useReturnExchange } from "./actions";
import { customerReturnRepo } from "./data";
import { ReturnDetail } from "./return-detail";
import { ReturnsList } from "./returns-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const SUPPORT = "usr-neha";
const WAREHOUSE = "usr-rajesh";
const STORE = "usr-priya";
const AUDITOR = "usr-anil";
const ALL = { pageSize: 100_000 };

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
});
afterEach(() => vi.useRealTimers());

const ledger = async () => (await ledgerRepo.list(ALL)).items;
const stock = (moves: Awaited<ReturnType<typeof ledger>>, skuId: string, state: string) => onHand(moves, { skuId, locationId: "loc-bhiwandi", state: state as never, ownerId: "co-in" });
const ret = async (id: string) => (await customerReturnRepo.get(id))!;
const returns = async () => (await customerReturnRepo.list(ALL)).items;

function actor(userId: string) {
  localStorage.setItem(SESSION_KEY, userId);
  const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
  return renderHook(() => ({ act: useReturnAction(), swap: useReturnExchange() }), { wrapper }).result.current;
}

const JOGGER = "sku-flex-jogger-sage-s";
const line = (skuId: string, qty = 1, reason: "defect" | "too-small" = "defect") => ({ skuId, qty, reason });

describe("asking for a web return", () => {
  it("within the window creates a numbered request, claims the piece, and sends nothing", async () => {
    const { act } = actor(SUPPORT);
    const res = await act({ kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER)] }); // delivered 28 Nov, one of two already claimed
    if (!res.ok) throw new Error(res.error);
    expect(await ret(res.id)).toMatchObject({ number: "RET-000009", type: "web", status: "requested", locationId: "loc-bhiwandi", orderNumber: "ENZ-100255" });
    expect((await orderRepo.get("ord-seed-26"))!.lines[0].returnedQty).toBe(2);
    expect((await messageRepo.list(ALL)).total).toBe(0);
  });

  it("refuses a third piece of two, writing nothing", async () => {
    const { act } = actor(SUPPORT);
    const before = (await returns()).length;
    expect(await act({ kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER, 2)] })).toMatchObject({ ok: false, error: expect.stringContaining("Only 1") });
    expect((await returns()).length).toBe(before);
  });

  it("refuses a request more than 15 days after delivery", async () => {
    vi.setSystemTime(new Date(2026, 11, 20, 12)); // delivered 28 Nov
    const { act } = actor(SUPPORT);
    expect(await act({ kind: "request", orderId: "ord-seed-26", lines: [line(JOGGER)] })).toMatchObject({ ok: false, error: expect.stringContaining("15 days") });
  });

  it("refuses a piece that has not been delivered", async () => {
    const { act } = actor(SUPPORT);
    expect(await act({ kind: "request", orderId: "ord-seed-26", lines: [line("sku-pace-tee-charcoal-xxl")] })).toMatchObject({ ok: false });
  });
});

describe("approve, decline, in transit", () => {
  it("approves a request and books the pickup", async () => {
    const { act } = actor(SUPPORT);
    expect(await act({ kind: "approve", id: "ret-seed-08" })).toMatchObject({ ok: true });
    expect((await ret("ret-seed-08")).status).toBe("approved");
    expect(await act({ kind: "in-transit", id: "ret-seed-08" })).toMatchObject({ ok: true });
    expect((await ret("ret-seed-08")).status).toBe("in-transit");
    expect(await act({ kind: "approve", id: "ret-seed-08" })).toMatchObject({ ok: false });
  });

  it("declining needs a reason and gives the piece back to the order", async () => {
    const { act } = actor(SUPPORT);
    expect(await act({ kind: "decline", id: "ret-seed-08", reason: "  " })).toMatchObject({ ok: false, error: "Say why the return is declined." });
    expect((await ret("ret-seed-08")).status).toBe("requested");
    expect(await act({ kind: "decline", id: "ret-seed-08", reason: "Worn" })).toMatchObject({ ok: true });
    expect(await ret("ret-seed-08")).toMatchObject({ status: "declined", declineReason: "Worn" });
    expect((await orderRepo.get("ord-seed-35"))!.lines.find((l) => l.skuId === "sku-pace-tee-charcoal-xxl")!.returnedQty).toBe(0);
  });
});

describe("receive and inspect at Bhiwandi", () => {
  it("receiving puts the piece awaiting inspection at Bhiwandi and tells the customer", async () => {
    const { act } = actor(WAREHOUSE);
    const before = stock(await ledger(), "sku-base-layer-navy-xs", "awaiting-inspection");
    expect(await act({ kind: "receive", id: "ret-seed-06" })).toMatchObject({ ok: true });
    expect((await ret("ret-seed-06")).status).toBe("received");
    expect(stock(await ledger(), "sku-base-layer-navy-xs", "awaiting-inspection")).toBe(before + 1);
    expect((await messageRepo.list(ALL)).items).toMatchObject([{ event: "return-received", refId: "ret-seed-06" }]);
  });

  it("inspection totals must match the pieces; then each piece moves to its result", async () => {
    const { act } = actor(WAREHOUSE);
    const before = await ledger();
    expect(await act({ kind: "inspect", id: "ret-seed-03", results: [{ skuId: JOGGER, ready: 1, rework: 1, rejected: 0 }] })).toMatchObject({ ok: false, error: expect.stringContaining("Inspect all 1") });
    expect((await ledger()).length).toBe(before.length);
    expect(await act({ kind: "inspect", id: "ret-seed-03", results: [{ skuId: JOGGER, ready: 0, rework: 0, rejected: 1 }] })).toMatchObject({ ok: true });
    const after = await ledger();
    expect(stock(after, JOGGER, "awaiting-inspection")).toBe(stock(before, JOGGER, "awaiting-inspection") - 1);
    expect(stock(after, JOGGER, "rejected")).toBe(stock(before, JOGGER, "rejected") + 1);
    expect((await ret("ret-seed-03")).status).toBe("inspected");
  });
});

describe("refund", () => {
  it("pays store credit, credits the shipment's invoice, reverses points and writes the message", async () => {
    const { act } = actor(SUPPORT);
    const res = await act({ kind: "refund", id: "ret-seed-02" }); // hoodie, ₹3,999 of ENZ-100254 (₹6,998; the jogger was refunded earlier)
    if (!res.ok) throw new Error(res.error);
    const row = await ret("ret-seed-02");
    expect(row).toMatchObject({ status: "refunded", refund: { value: 3999, amount: 3999 } });
    expect((await creditRepo.list(ALL)).items.filter((c) => c.ref === "ret-seed-02")).toMatchObject([{ kind: "issue", amount: 3999, customerId: "cus-002" }]);
    const note = (await creditNoteRepo.get(row.creditNoteId!))!;
    expect(note).toMatchObject({ originalInvoiceNumber: "MH-W-2627-000001", lines: [{ skuId: "sku-shift-hoodie-ember-s", qty: 1 }] });
    expect((await pointsRepo.list(ALL)).items.filter((p) => p.ref === "ENZ-100254" && p.kind === "reverse").map((p) => p.points)).toEqual([59, 79]);
    expect((await messageRepo.list(ALL)).items).toMatchObject([{ event: "refund-issued", refId: "ret-seed-02", customerId: "cus-002" }]);
  });

  it("a double click refunds once", async () => {
    const { act } = actor(SUPPORT);
    const [a, b] = await Promise.all([act({ kind: "refund", id: "ret-seed-02" }), act({ kind: "refund", id: "ret-seed-02" })]);
    expect([a.ok, b.ok]).toEqual([true, true]);
    expect((await creditRepo.list(ALL)).items.filter((c) => c.ref === "ret-seed-02")).toHaveLength(1);
    expect((await creditNoteRepo.list(ALL)).total).toBe(2);
  });

  it("is refused, writing nothing, when no single invoice has the pieces left to credit", async () => {
    // The jogger of ENZ-100254 was credited by RET-000001 already, so one more cannot go on that invoice.
    await customerReturnRepo.createWithId("ret-two", { orderId: "ord-seed-25", orderNumber: "ENZ-100254", customerId: "cus-002", type: "web", status: "inspected", lines: [line("sku-shift-hoodie-ember-s"), line(JOGGER)], locationId: "loc-bhiwandi", inspection: [{ skuId: "sku-shift-hoodie-ember-s", ready: 1, rework: 0, rejected: 0 }, { skuId: JOGGER, ready: 1, rework: 0, rejected: 0 }] });
    const { act } = actor(SUPPORT);
    const credit = (await creditRepo.list(ALL)).total;
    expect(await act({ kind: "refund", id: "ret-two" })).toEqual({ ok: false, error: "No single invoice of this order has all these pieces left to credit." });
    expect([(await creditRepo.list(ALL)).total, (await creditNoteRepo.list(ALL)).total, (await ret("ret-two")).status]).toEqual([credit, 1, "inspected"]);
  });
});

describe("RTO", () => {
  it("receives the parcel back once: shipment, return and stock", async () => {
    const { act } = actor(WAREHOUSE);
    const before = stock(await ledger(), "sku-pace-tee-charcoal-xxl", "awaiting-inspection");
    const [a, b] = await Promise.all([act({ kind: "rto", shipmentId: "shp-seed-06" }), act({ kind: "rto", shipmentId: "shp-seed-06" })]);
    expect([a.ok, b.ok]).toEqual([true, true]);
    expect((await shipmentRepo.get("shp-seed-06"))!.status).toBe("rto-received");
    expect((await returns()).filter((r) => r.shipmentId === "shp-seed-06")).toMatchObject([{ type: "rto", status: "received", number: "RET-000009", orderNumber: "ENZ-100269" }]);
    expect(stock(await ledger(), "sku-pace-tee-charcoal-xxl", "awaiting-inspection")).toBe(before + 1);
    expect(await act({ kind: "rto", shipmentId: "shp-seed-06" })).toMatchObject({ ok: false });
    expect((await returns()).filter((r) => r.shipmentId === "shp-seed-06")).toHaveLength(1);
  });

  it("a parcel that already has a return is refused", async () => {
    const { act } = actor(WAREHOUSE);
    expect(await act({ kind: "rto", shipmentId: "shp-seed-05" })).toMatchObject({ ok: false, error: "This parcel already has a return." });
  });
});

describe("exchange", () => {
  it("is paid from the return's credit first, then the demo payment for the rest", async () => {
    const { act, swap } = actor(SUPPORT);
    await act({ kind: "refund", id: "ret-seed-02" });
    const moves = await ledger();
    const styles = seedStyles as never as import("@enzi/domain/product/style").Style[];
    const hit = styles.flatMap((s) => skusOf(s).map((k) => ({ k, s }))).find(({ k }) => stock(moves, k.id, "ready") >= 20);
    if (!hit) throw new Error("no stocked SKU");
    const price = priceFor(hit.s, { member: true });
    const credit = creditBalance((await creditRepo.list(ALL)).items, "cus-002");
    const res = await swap(await ret("ret-seed-02"), { skuId: hit.k.id, qty: 1, method: "upi" });
    if (!res.ok) throw new Error(res.error);
    const order = (await orderRepo.get(res.id))!;
    expect(order.payment.storeCredit).toBe(Math.min(price, credit));
    expect(order.payment.storeCredit + order.payment.amount).toBe(price);
  });

  it("is refused, writing nothing, when no store credit is left", async () => {
    const { swap } = actor(SUPPORT); // RET-000001 is refunded, but its credit was spent in the seed
    const orders = (await orderRepo.list(ALL)).total;
    const entries = (await creditRepo.list(ALL)).total;
    expect(await swap(await ret("ret-seed-01"), { skuId: JOGGER, qty: 1, method: "upi" })).toEqual({ ok: false, error: "No store credit left for an exchange." });
    expect([(await orderRepo.list(ALL)).total, (await creditRepo.list(ALL)).total]).toEqual([orders, entries]);
  });

  it("is refused before the refund", async () => {
    const { swap } = actor(SUPPORT);
    expect(await swap(await ret("ret-seed-02"), { skuId: JOGGER, qty: 1, method: "upi" })).toMatchObject({ ok: false, error: expect.stringContaining("once the refund") });
  });
});

describe("roles", () => {
  it("support manages but cannot receive or inspect; warehouse inspects but cannot approve; store and auditor do neither", async () => {
    expect(await actor(SUPPORT).act({ kind: "receive", id: "ret-seed-06" })).toMatchObject({ ok: false, error: "You are not allowed to do that." });
    expect(await actor(WAREHOUSE).act({ kind: "approve", id: "ret-seed-08" })).toMatchObject({ ok: false, error: "You are not allowed to do that." });
    for (const u of [STORE, AUDITOR]) {
      const { act } = actor(u);
      expect(await act({ kind: "approve", id: "ret-seed-08" }), u).toMatchObject({ ok: false });
      expect(await act({ kind: "receive", id: "ret-seed-06" }), u).toMatchObject({ ok: false });
    }
    expect([(await ret("ret-seed-08")).status, (await ret("ret-seed-06")).status]).toEqual(["requested", "in-transit"]);
    expect(await actor(FOUNDER).act({ kind: "approve", id: "ret-seed-08" })).toMatchObject({ ok: true });
  });

  it("the view shows only the buttons the role may use", async () => {
    const asSupport = renderAs(<ReturnDetail id="ret-seed-08" />, SUPPORT);
    expect(await screen.findByRole("button", { name: "Approve" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Decline" })).toBeInTheDocument();
    asSupport.unmount();
    for (const u of [AUDITOR, STORE, WAREHOUSE]) {
      const v = renderAs(<ReturnDetail id="ret-seed-08" />, u);
      await screen.findByText("RET-000008");
      expect(screen.queryByRole("button", { name: "Approve" }), u).toBeNull();
      v.unmount();
    }
    const asWarehouse = renderAs(<ReturnDetail id="ret-seed-03" />, WAREHOUSE);
    expect(await screen.findByRole("button", { name: "Save inspection" })).toBeInTheDocument();
    asWarehouse.unmount();
    renderAs(<ReturnDetail id="ret-seed-03" />, SUPPORT);
    await screen.findByText("RET-000003");
    expect(screen.queryByRole("button", { name: "Save inspection" })).toBeNull();
  });

  it("support's click on Approve runs once and the pill changes", async () => {
    renderAs(<ReturnDetail id="ret-seed-08" />, SUPPORT);
    const button = await screen.findByRole("button", { name: "Approve" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(async () => expect((await ret("ret-seed-08")).status).toBe("approved"));
    expect(await screen.findByRole("button", { name: "Reverse pickup booked (demo)" })).toBeInTheDocument();
  });
});

describe("the list", () => {
  it("its chips and type filter agree with the seed", async () => {
    renderAs(<ReturnsList />, FOUNDER);
    await screen.findByText("8 of 8 returns");
    for (const [name, n] of [["Requested", 1], ["To receive", 2], ["To inspect", 2], ["To refund", 1], ["Done", 2], ["All", 8]] as const) {
      fireEvent.click(screen.getByRole("radio", { name }));
      await screen.findByText(`${n} of 8 returns`);
    }
    fireEvent.click(screen.getByRole("radio", { name: "RTO" }));
    await screen.findByText("1 of 8 returns");
    fireEvent.click(screen.getByRole("radio", { name: "Store" }));
    await screen.findByText("0 of 8 returns");
  });

  it("lists the courier parcels waiting to be received, not the one already returned", async () => {
    renderAs(<ReturnsList />, WAREHOUSE);
    expect(await screen.findByText("Receive courier return (RTO)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "SHP-000006" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "SHP-000005" })).toBeNull();
    expect(screen.getByRole("button", { name: "Receive" })).toBeInTheDocument();
  });

  it("an auditor sees the parcel list without a Receive button", async () => {
    renderAs(<ReturnsList />, AUDITOR);
    await screen.findByRole("link", { name: "SHP-000006" });
    expect(screen.queryByRole("button", { name: "Receive" })).toBeNull();
  });
});
