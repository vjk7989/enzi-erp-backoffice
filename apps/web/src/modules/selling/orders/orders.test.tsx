import { OrderSchema, orderStatus } from "@enzi/domain/sales/order";
import { MovementSchema, balances, onHand, validateMovementBatch } from "@enzi/domain/stock/ledger";
import { policy } from "@enzi/domain/policy";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import seed from "@/src/data/seed/selling/orders.json";
import orderMovements from "@/src/data/seed/selling/order-movements.json";
import opening from "@/src/data/seed/stock/movements.json";
import receipts from "@/src/data/seed/stock/receipt-movements.json";
import transfers from "@/src/data/seed/stock/transfer-movements.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { OrderList } from "./orders-list";

let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const orders = seed.map((s) => OrderSchema.parse({ ...s, ...stamp }));
const base = [...opening, ...transfers, ...receipts].map((m) => MovementSchema.parse({ ...m, ...stamp }));
const all = [...base, ...orderMovements.map((m) => MovementSchema.parse({ ...m, ...stamp }))];

beforeEach(() => {
  localStorage.clear();
  search = "";
});

describe("orders seed", () => {
  it("has about 24 paid web orders in the last three weeks with fictional addresses in eight states", () => {
    expect(orders).toHaveLength(24);
    expect(new Set(orders.map((o) => o.number)).size).toBe(24);
    for (const o of orders) {
      expect(o.payment.paidAt.slice(0, 10) >= "2026-11-20" && o.payment.paidAt.slice(0, 10) <= "2026-12-11").toBe(true);
      expect(o.customerId).toMatch(/^cus-0(0[1-9]|[1-3]\d|40)$/);
    }
    expect([...new Set(orders.map((o) => o.shipTo.stateCode))].sort()).toEqual(["DL", "HR", "KA", "MH", "RJ", "TG", "TN", "WB"]);
  });

  it("has reserved, waiting (incl. Pace Tee Ember XXL) and cancelled orders", () => {
    const st = (s: string) => orders.filter((o) => orderStatus(o) === s);
    expect(st("reserved").length).toBeGreaterThan(10);
    expect(st("cancelled")).toHaveLength(3);
    expect(st("waiting").some((o) => o.lines.some((l) => l.skuId === "sku-pace-tee-ember-xxl"))).toBe(true);
  });

  it("prices members below MRP only for member customers", () => {
    for (const o of orders) {
      const member = Number(o.customerId.slice(4)) <= 28;
      for (const l of o.lines) {
        if (!member) expect([2499, 4499, 3299, 2799, 3799]).toContain(l.unitPrice);
      }
    }
  });

  it("reservation movements match each line's reservedQty", () => {
    for (const o of orders) {
      for (const l of o.lines) {
        const mine = all.filter((m) => m.refId === o.id && m.skuId === l.skuId);
        expect(onHand(mine, { state: "reserved" }), `${o.id} ${l.skuId}`).toBe(l.reservedQty);
      }
    }
  });

  it("keeps the ledger valid: no negative balance, online sellable never below the buffer", () => {
    expect(balances(all).filter((r) => r.negative)).toEqual([]);
    const ready = (skuId: string) => onHand(all, { skuId, locationId: "loc-bhiwandi", ownerId: "co-in", state: "ready" });
    for (const o of orders) {
      for (const l of o.lines) {
        const before = onHand(base, { skuId: l.skuId, locationId: "loc-bhiwandi", ownerId: "co-in", state: "ready" });
        if (l.reservedQty > 0 || before > 0) expect(ready(l.skuId)).toBeGreaterThanOrEqual(Math.min(before, policy("selling.onlineBuffer")));
      }
    }
    expect(validateMovementBatch(base, orderMovements as never)).toEqual([]);
  });
});

describe("OrderList", () => {
  const link = (n: string) => screen.queryByRole("link", { name: n });
  const chip = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
  const numberOf = (i: number) => seed[i].number;

  it("opens on the Open chip: everything except cancelled", async () => {
    renderAs(<OrderList />);
    // 37 open orders now, newest first, 25 to a page: the newest seeded ones are on page one.
    expect(await screen.findByRole("link", { name: numberOf(23) })).toHaveAttribute("href", "/selling/orders/view?id=ord-seed-24");
    expect(link(numberOf(4))).not.toBeInTheDocument();
  });

  it("filters by Not yet shipped, Waiting for stock, Cancelled and All", async () => {
    renderAs(<OrderList />);
    await screen.findByRole("link", { name: numberOf(23) });
    chip("Waiting for stock");
    await waitFor(() => expect(link(numberOf(23))).not.toBeInTheDocument());
    for (const i of [9, 12, 15, 16]) expect(link(numberOf(i))).toBeInTheDocument();
    chip("Cancelled");
    await waitFor(() => expect(link(numberOf(4))).toBeInTheDocument());
    expect(link(numberOf(9))).not.toBeInTheDocument();
    chip("Not yet shipped");
    await waitFor(() => expect(link(numberOf(0))).toBeInTheDocument());
    expect(link(numberOf(4))).not.toBeInTheDocument();
    chip("All");
    await waitFor(() => expect(screen.getByText("40 of 40 orders")).toBeInTheDocument());
  });

  it("filters by ?customer=", async () => {
    search = "customer=cus-003";
    renderAs(<OrderList />);
    await screen.findByRole("link", { name: numberOf(12) });
    expect(link(numberOf(0))).toBeInTheDocument();
    expect(link(numberOf(1))).not.toBeInTheDocument();
    expect(screen.getByText(/of 4 orders/)).toBeInTheDocument(); // cus-003 also has a shipped order
  });

  it("searches by order number and by phone", async () => {
    renderAs(<OrderList />);
    await screen.findByRole("link", { name: numberOf(23) });
    const box = screen.getByLabelText("Search the table");
    fireEvent.change(box, { target: { value: numberOf(2) } });
    await waitFor(() => expect(link(numberOf(0))).not.toBeInTheDocument());
    expect(link(numberOf(2))).toBeInTheDocument();
    fireEvent.change(box, { target: { value: seed[3].shipTo.phone } });
    await waitFor(() => expect(link(numberOf(3))).toBeInTheDocument());
    expect(link(numberOf(2))).not.toBeInTheDocument();
  });
});
