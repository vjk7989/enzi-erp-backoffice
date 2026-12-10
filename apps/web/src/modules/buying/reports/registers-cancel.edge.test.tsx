import { configure, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelOrder, poTotals, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";

import { resetAll } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/purchase-orders.json";

import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { latePos, poTracking } from "./aggregate";
import { ReportsPage } from "./reports-page";

/* SB2.3 edge cases for the PO tracking register: cancelled column, pending, late, discount in values. */

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  resetAll();
});
afterEach(() => vi.useRealTimers());

const TODAY = "2026-12-10";
const ALL = { from: "2026-01-01", to: "2026-12-31", companyId: "" };
const founder = { id: "usr-sujith", name: "Sujith", role: "founder" as const };
const pos = seed as unknown as PurchaseOrder[];
const byId = (id: string) => pos.find((p) => p.id === id)!;

describe("edge: poTracking after a real cancellation", () => {
  it("cancel the remainder: the closed order stays listed with cancelled = the old pending, pending 0, not late", () => {
    const closed = cancelOrder(byId("po-in-000209"), { reason: "duplicate" }, founder, "2026-12-10T08:00:00.000Z");
    const rows = poTracking([closed], TODAY, ALL);
    expect(rows.map((r) => [r.ordered, r.received, r.cancelled, r.pending, r.late])).toEqual([
      [6000, 3000, 3000, 0, false],
      [3000, 0, 3000, 0, false],
    ]);
    expect(latePos([closed], TODAY, "")).toEqual([]);
  });

  it("a whole-order cancel drops the order from the register; a cancelled pending-approval order too", () => {
    const sent = cancelOrder(byId("po-in-000218"), { reason: "price-changed" }, founder, "t");
    const pending = cancelOrder(byId("po-sg-000009"), { reason: "duplicate" }, founder, "t");
    expect(poTracking([sent, pending], TODAY, ALL)).toEqual([]);
  });

  it("every seed order without the new fields shows cancelled 0 and pending = ordered − received (floored at 0)", () => {
    for (const r of poTracking(pos, TODAY, ALL)) {
      expect(r.cancelled).toBe(0);
      expect(r.pending).toBe(Math.max(0, Math.round((r.ordered - r.received) * 100) / 100));
    }
  });

  it("cancelled + received + pending = ordered for every line short of an over-receipt", () => {
    const p = { ...byId("po-in-000209"), status: "confirmed" as const, lines: byId("po-in-000209").lines.map((l, i) => ({ ...l, receivedQty: 1000 * i, cancelledQty: 500 })) };
    for (const r of poTracking([p], TODAY, ALL)) expect(r.received + r.cancelled + r.pending).toBe(r.ordered);
  });

  it("a discount does not touch quantities in the register but lowers the order value", () => {
    const p = byId("po-in-000218");
    const d = { ...p, lines: p.lines.map((l) => ({ ...l, discountPct: 10 })) };
    expect(poTracking([d], TODAY, ALL).map((r) => r.ordered)).toEqual(poTracking([p], TODAY, ALL).map((r) => r.ordered));
    expect(poTotals(d).subtotal).toBe(Math.round(poTotals(p).subtotal * 0.9 * 100) / 100);
  });
});

describe("edge: the register page's Cancelled column", () => {
  it("shows the cancelled quantity of a remainder-cancelled order", async () => {
    const before = (await poRepo.get("po-in-000212"))!;
    const after = cancelOrder(before, { reason: "supplier-cannot-deliver" }, founder, "2026-12-10T08:00:00.000Z");
    await poRepo.update(before.id, { status: after.status, lines: after.lines, cancellation: after.cancellation, history: after.history });
    renderAs(<ReportsPage />);
    await screen.findByRole("heading", { name: "Purchase orders by status" });
    fireEvent.click(screen.getByRole("radio", { name: "PO tracking" }));
    const row = await screen.findByRole("row", { name: /PO-IN-000212/ });
    const c = within(row).getAllByRole("cell").map((x) => x.textContent);
    expect(c.slice(3, 7)).toEqual(["1200", "1080", "120", "0"]);
    expect(c.at(-1)).toBe("");
    expect(screen.getByText(/Pending is ordered minus received minus cancelled\./)).toBeInTheDocument();
    expect(screen.queryByText(/Cancelled stays 0/)).toBeNull();
  });
});
