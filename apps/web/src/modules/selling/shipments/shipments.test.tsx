import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { messageRepo } from "../messages/data";
import { orderRepo } from "../orders/data";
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
beforeEach(() => localStorage.clear());

const FOUNDER = "usr-sujith";
const WAREHOUSE = "usr-rajesh";
const SUPPORT = "usr-neha";
const READ_ONLY = ["usr-priya", "usr-farah", "usr-anil"]; // store, finance, auditor
const ALL = { pageSize: 100_000 };
const TEE = "sku-pace-tee-charcoal-xl"; // ord-seed-01 line 1 (reserved 1)
const shipments = async () => (await shipmentRepo.list(ALL)).items;
const ledger = async () => (await ledgerRepo.list(ALL)).items;

function actor(userId: string) {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => useShipmentAction(), { wrapper: ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders> }).result.current;
}

describe("the fulfil panel, step by step", () => {
  it("creates a partial shipment, picks, packs with an invoice, ships; ledger, invoice, order and message all follow", async () => {
    renderAs(<OrderDetail id="ord-seed-01" />, WAREHOUSE);
    fireEvent.change(await screen.findByLabelText(/Pieces of Pace Tee · Charcoal · XL to ship/), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create shipment" }));
    const panel = await screen.findByRole("region", { name: "SHP-000017" });
    expect(within(panel).getByRole("table", { name: "Pick list for SHP-000017" })).toHaveTextContent("No bin");
    fireEvent.click(screen.getByRole("button", { name: "Print pick list" }));
    expect(window.print).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Mark picked" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pack and invoice" }));
    const link = await within(await screen.findByRole("region", { name: "SHP-000017" })).findByRole("link", { name: "Open invoice" });
    const s = (await shipments()).find((x) => x.number === "SHP-000017")!;
    const invoices = (await taxInvoiceRepo.list(ALL)).items;
    const inv = invoices.find((i) => i.refId === s.id)!;
    expect(inv.number).toBe("MH-W-2627-000017");
    expect(inv.placeOfSupply.stateCode).toBe("27");
    expect(s.invoiceId).toBe(inv.id);
    expect(link).toHaveAttribute("href", expect.stringContaining(`/selling/tax-invoices/view?id=${inv.id}`));

    const before = (await ledger()).length;
    fireEvent.change(screen.getByLabelText("Carrier for SHP-000017"), { target: { value: "Delhivery" } });
    fireEvent.change(screen.getByLabelText("Tracking no. for SHP-000017"), { target: { value: "DLV-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Ship" }));
    await waitFor(async () => expect((await shipments()).find((x) => x.id === s.id)!.status).toBe("shipped"));
    const after = await ledger();
    const sales = after.slice(before);
    expect(sales.map((m) => [m.kind, m.state, m.qty, m.skuId])).toEqual([["sale", "reserved", -1, TEE]]);
    const o = (await orderRepo.get("ord-seed-01"))!;
    expect(o.lines.map((l) => [l.reservedQty, l.shippedQty])).toEqual([[0, 1], [1, 0]]);
    expect((await shipments()).find((x) => x.id === s.id)).toMatchObject({ carrier: "Delhivery", trackingNo: "DLV-1" });
    expect((await messageRepo.list(ALL)).items).toEqual([expect.objectContaining({ event: "shipped", refId: s.id, customerId: "cus-003" })]);
    expect(await screen.findByText("Partly shipped")).toBeInTheDocument();
  });

  it("refuses more than reserved and shipping without a carrier, writing nothing", async () => {
    const act = actor(WAREHOUSE);
    const stock = (await ledger()).length;
    expect(await act({ kind: "create", orderId: "ord-seed-02", lines: [{ skuId: "sku-base-layer-navy-l", qty: 3 }] })).toMatchObject({ ok: false, error: expect.stringMatching(/Only 2 reserved/) });
    expect(await shipments()).toHaveLength(16);

    const made = await act({ kind: "create", orderId: "ord-seed-02", lines: [{ skuId: "sku-base-layer-navy-l", qty: 2 }] });
    if (!made.ok) throw new Error(made.error);
    expect(await act({ kind: "pick", id: made.id })).toMatchObject({ ok: true });
    expect(await act({ kind: "pack", id: made.id })).toMatchObject({ ok: true });
    const msgs = (await messageRepo.list(ALL)).items.length;
    expect(await act({ kind: "ship", id: made.id, carrier: "  ", trackingNo: "X1", shippedAt: "2026-12-11" })).toMatchObject({ ok: false, error: "Enter the carrier." });
    expect((await shipments()).find((s) => s.id === made.id)!.status).toBe("packed");
    expect((await ledger()).length).toBe(stock);
    expect((await messageRepo.list(ALL)).items.length).toBe(msgs);
    expect((await orderRepo.get("ord-seed-02"))!.lines[0].reservedQty).toBe(2);
  });

  it("a double click runs once: one invoice, one set of sale movements", async () => {
    const act = actor(WAREHOUSE);
    const made = await act({ kind: "create", orderId: "ord-seed-02", lines: [{ skuId: "sku-base-layer-navy-l", qty: 1 }] });
    if (!made.ok) throw new Error(made.error);
    await act({ kind: "pick", id: made.id });
    const packs = await Promise.all([act({ kind: "pack", id: made.id }), act({ kind: "pack", id: made.id })]);
    expect(packs.map((p) => p.ok)).toEqual([true, true]);
    expect((await taxInvoiceRepo.list(ALL)).items.filter((i) => i.refType === "shipment" && i.refId === made.id)).toHaveLength(1);
    const stock = (await ledger()).length;
    const ship = { kind: "ship", id: made.id, carrier: "DTDC", trackingNo: "D1", shippedAt: "2026-12-11" } as const;
    await Promise.all([act(ship), act(ship)]);
    expect((await ledger()).length).toBe(stock + 1);
    expect(onHand((await ledger()).filter((m) => m.refId === "ord-seed-02"), { state: "reserved" })).toBe(1);
    expect((await orderRepo.get("ord-seed-02"))!.lines[0]).toMatchObject({ reservedQty: 1, shippedQty: 1 });
  });

  it("a create double click makes one shipment", async () => {
    const act = actor(WAREHOUSE);
    const op: ShipmentOp = { kind: "create", orderId: "ord-seed-02", lines: [{ skuId: "sku-base-layer-navy-l", qty: 2 }] };
    await Promise.all([act(op), act(op)]);
    expect(await shipments()).toHaveLength(17);
  });

  it("held pieces show the domain message when cancelling", async () => {
    const act = actor(WAREHOUSE);
    await act({ kind: "create", orderId: "ord-seed-02", lines: [{ skuId: "sku-base-layer-navy-l", qty: 2 }] });
    renderAs(<OrderDetail id="ord-seed-02" />, FOUNDER);
    fireEvent.change(await screen.findByLabelText(/Cancel pieces of/), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel lines" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/being packed for shipment SHP-000017/);
  });
});

describe("delivery steps", () => {
  it("three failed attempts send the parcel back (RTO); each step is noted and out-for-delivery is messaged", async () => {
    renderAs(<ShipmentDetail id="shp-seed-12" />, SUPPORT);
    for (const n of [1, 2, 3]) {
      fireEvent.change(await screen.findByLabelText("Reason it was not delivered"), { target: { value: `No one home ${n}` } });
      fireEvent.click(await screen.findByRole("button", { name: `Not delivered (attempt ${n} of 3)` }));
      if (n < 3) {
        await screen.findByText(`${n} of 3 delivery attempts failed`);
        fireEvent.click(await screen.findByRole("button", { name: "Out for delivery" }));
      }
    }
    await screen.findByText("Three attempts failed. The parcel is on its way back.");
    expect(screen.getByText("RTO in transit")).toBeInTheDocument();
    const s = (await shipments()).find((x) => x.id === "shp-seed-12")!;
    expect([s.status, s.attempts.map((a) => a.reason)]).toEqual(["rto-in-transit", ["No one home 1", "No one home 2", "No one home 3"]]);
    expect((await messageRepo.list(ALL)).items.filter((m) => m.event === "out-for-delivery")).toHaveLength(1);
  });

  it("delivered writes the message and offers a return", async () => {
    renderAs(<ShipmentDetail id="shp-seed-14" />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Delivered" }));
    const link = await screen.findByRole("link", { name: "Start a return" });
    expect(link).toHaveAttribute("href", "/selling/customer-returns/new?order=ord-seed-32");
    expect((await messageRepo.list(ALL)).items).toEqual([expect.objectContaining({ event: "delivered", refId: "shp-seed-14" })]);
  });

  it("refuses a failed attempt with no reason and writes nothing", async () => {
    const act = actor(SUPPORT);
    expect(await act({ kind: "undelivered", id: "shp-seed-14", reason: " " })).toMatchObject({ ok: false });
    expect((await shipments()).find((s) => s.id === "shp-seed-14")!.attempts).toHaveLength(0);
  });
});

describe("roles", () => {
  it("warehouse sees the fulfil panel; support, store, finance and auditor do not", async () => {
    for (const [u, sees] of [[WAREHOUSE, true], [SUPPORT, false], ...READ_ONLY.map((r) => [r, false] as const)] as const) {
      localStorage.clear();
      const { unmount } = renderAs(<OrderDetail id="ord-seed-01" />, u);
      await screen.findByText("ENZ-100230");
      expect(!!screen.queryByRole("heading", { name: "Fulfilment" }), u).toBe(sees);
      unmount();
    }
  });

  it("support and warehouse update delivery; store, finance and auditor only read", async () => {
    for (const [u, can] of [[SUPPORT, true], [WAREHOUSE, true], ...READ_ONLY.map((r) => [r, false] as const)] as const) {
      localStorage.clear();
      const { unmount } = renderAs(<ShipmentDetail id="shp-seed-14" />, u);
      await screen.findByText("SHP-000014", { selector: "h1" });
      expect(!!screen.queryByRole("button", { name: "Delivered" }), u).toBe(can);
      unmount();
    }
  });
});

describe("lists", () => {
  it("the shipment chips filter by status", async () => {
    renderAs(<ShipmentList />, FOUNDER);
    await screen.findByText("16 of 16 shipments");
    for (const [name, n] of [["To pick", 0], ["Packed", 0], ["Shipped", 4], ["Out for delivery", 3], ["Failed delivery", 2], ["RTO", 2], ["Delivered", 5], ["All", 16]] as const) {
      fireEvent.click(screen.getByRole("radio", { name }));
      await screen.findByText(`${n} of 16 shipments`);
    }
  });

  it("the shipment rows link the order and the invoice", async () => {
    renderAs(<ShipmentList />, FOUNDER);
    await screen.findByText("16 of 16 shipments");
    expect(await screen.findByRole("link", { name: "MH-W-2627-000001" })).toHaveAttribute("href", "/selling/tax-invoices/view?id=tin-seed-01");
    expect(screen.getByRole("link", { name: "ENZ-100254" })).toHaveAttribute("href", "/selling/orders/view?id=ord-seed-25");
  });

  it("the order list has Partly shipped, Failed delivery and Delivered chips", async () => {
    renderAs(<OrderList />, FOUNDER);
    await screen.findByText(/of 40 orders/);
    for (const [name, n] of [["Partly shipped", 3], ["Failed delivery", 4], ["Delivered", 4]] as const) {
      fireEvent.click(screen.getByRole("radio", { name }));
      await screen.findByText(`${n} of 40 orders`);
    }
  });

  it("a lost parcel is under Failed delivery on both lists", async () => {
    const parcel = (await shipments()).find((s) => s.status === "shipped")!;
    await shipmentRepo.update(parcel.id, { status: "lost" } as never);
    const list = renderAs(<ShipmentList />, FOUNDER);
    await screen.findByText("16 of 16 shipments");
    fireEvent.click(screen.getByRole("radio", { name: "Failed delivery" }));
    await screen.findByText("3 of 16 shipments");
    list.unmount();
    renderAs(<OrderList />, FOUNDER);
    await screen.findByText(/of 40 orders/);
    fireEvent.click(screen.getByRole("radio", { name: "Failed delivery" }));
    await screen.findByText("5 of 40 orders");
  });
});

describe("the claim for a lost parcel", () => {
  it("suggests the parcel's tax invoice total", async () => {
    const parcel = (await shipments()).find((s) => s.invoiceId)!;
    await shipmentRepo.update(parcel.id, { status: "lost" });
    const invoice = (await taxInvoiceRepo.get(parcel.invoiceId!))!;
    renderAs(<ShipmentDetail id={parcel.id} />, SUPPORT);
    await screen.findByRole("link", { name: invoice.number });
    fireEvent.click(await screen.findByRole("button", { name: "Raise a claim" }));
    expect(screen.getByLabelText("Value claimed (INR)")).toHaveValue(invoice.totals.total);
  });
});
