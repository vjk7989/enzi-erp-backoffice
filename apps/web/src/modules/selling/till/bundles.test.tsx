import { splitGst } from "@enzi/domain/sales/gst";
import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { bundleRepo } from "@/src/modules/stock/bundles/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { customerRepo } from "../customers/data";
import { ALL, saleRepo, sessionRepo, useSell } from "./data";
import { useCounterReturn } from "./returns";
import { SaleView } from "./sale-view";
import { TillPage } from "./till-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const PRIYA = "usr-priya";
const BANDRA = "loc-store-bandra";
const EMBER = "sku-pace-tee-ember-m";
const SAGE = "sku-flex-jogger-sage-m";

beforeEach(async () => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
  for (const s of (await sessionRepo.list(ALL)).items.filter((x) => x.storeId === BANDRA && x.status === "open")) await sessionRepo.update(s.id, { status: "closed" });
  await sessionRepo.create({ storeId: BANDRA, openedAt: "2026-12-11T09:00:00.000Z", openedBy: "x", float: 2000, status: "open" });
});
afterEach(() => vi.useRealTimers());

const hook = <T,>(run: () => T) => {
  localStorage.setItem(SESSION_KEY, PRIYA);
  return renderHook(run, { wrapper: AppProviders }).result.current;
};
const scan = async (value: string) => {
  fireEvent.change(await screen.findByLabelText("SKU code"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Add item" }));
};
const ready = async (skuId: string) =>
  onHand((await ledgerRepo.list({ pageSize: 100_000 })).items, { skuId, locationId: BANDRA, state: "ready", ownerId: "co-in" });

describe("till bundles", () => {
  it("adds a bundle by code as one row, refuses a shared SKU and more than the store holds", async () => {
    renderAs(<TillPage />, PRIYA);
    const can = Math.min(await ready(EMBER), await ready(SAGE));
    await screen.findByLabelText("SKU code");
    await scan("bnd-run-kit");
    expect(await screen.findByText("Run kit × 1 · ₹4,999.00")).toBeInTheDocument();
    expect(screen.getByText("Flex Jogger · Sage · M")).toBeInTheDocument();
    await scan(EMBER);
    expect(screen.getByRole("alert")).toHaveTextContent("Pace Tee · Ember · M is already in this sale. Sell the bundle in a separate sale.");
    for (let n = 1; n <= can; n++) fireEvent.click(screen.getByRole("button", { name: "Add one Run kit" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Only 0 ready at this store");
    expect(screen.getByText(new RegExp(`^Run kit × ${can} ·`))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove one Run kit" }));
    expect(screen.getByText(new RegExp(`^Run kit × ${can - 1} ·`))).toBeInTheDocument();
  });

  it("does not find a discontinued bundle", async () => {
    await bundleRepo.update("bnd-run-kit", { status: "discontinued" });
    renderAs(<TillPage />, PRIYA);
    await screen.findByLabelText("SKU code");
    await scan("BND-RUN-KIT");
    expect(await screen.findByRole("alert")).toHaveTextContent("No item with the code BND-RUN-KIT");
  });

  it("invoices GST per child, shows the bundle on the sale and refunds the child's share", async () => {
    const res = await hook(useSell)({ storeId: BANDRA, lines: [], bundles: [{ bundleId: "bnd-run-kit", qty: 1 }], tenders: [{ method: "card", amount: 4999 }] });
    if (!res.ok) throw new Error(res.error);
    expect((await saleRepo.get(res.sale.id))!.lines.map((l) => l.bundleId)).toEqual(["bnd-run-kit", "bnd-run-kit"]);
    expect(res.invoice.lines.map((l) => [l.hsn, l.qty, l.total])).toEqual([["6109", 1, 2154.62], ["6103", 1, 2844.38]]);
    for (const l of res.invoice.lines) {
      const { tax: _tax, ...split } = splitGst(l.total, l.hsn, "MH", "MH");
      expect(l).toMatchObject(split);
    }

    const view = render(<AppProviders><SaleView id={res.sale.id} /></AppProviders>);
    expect(await screen.findByText("Pace Tee · Ember · M · in Run kit")).toBeInTheDocument();
    view.unmount();

    const customer = (await customerRepo.list(ALL)).items[0]!;
    const back = await hook(useCounterReturn)({ saleId: res.sale.id, customer, lines: [{ skuId: EMBER, reason: "too-small", ready: 1, rework: 0, rejected: 0 }] });
    if (!back.ok) throw new Error(back.error);
    expect(back.amount).toBe(2154.62);
    const moves = (await ledgerRepo.list({ pageSize: 100_000 })).items.filter((m) => m.refId === back.ret.id);
    expect(moves.some((m) => m.skuId === EMBER && m.state === "awaiting-inspection" && m.qty === 1)).toBe(true);
  });
});
