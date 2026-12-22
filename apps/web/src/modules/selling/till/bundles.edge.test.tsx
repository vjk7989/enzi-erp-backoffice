// E7.3 edges: bundles at the till — scan, one line per SKU, stock cap, refusals write nothing, GST per child, sale view, child refund.
import { skusOf, type Style } from "@enzi/domain/product/style";
import type { Customer } from "@enzi/domain/sales/customer";
import { splitGst } from "@enzi/domain/sales/gst";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { bundleRepo } from "@/src/modules/stock/bundles/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { creditRepo } from "../customers/data";
import { taxInvoiceRepo } from "../tax-invoices/data";
import { ALL, saleRepo, sessionRepo, useSell, type SellInput } from "./data";
import { useCounterReturn } from "./returns";
import { SaleView } from "./sale-view";
import { TillPage } from "./till-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const PRIYA = "usr-priya"; // store, Bandra
const BANDRA = "loc-store-bandra";
const EMBER = "sku-pace-tee-ember-m";
const SAGE = "sku-flex-jogger-sage-m";
const styles = seedStyles as never as Style[];
const allSkus = styles.flatMap((s) => skusOf(s).map((k) => ({ ...k, style: s })));
const BASE_LAYER = allSkus.find((k) => k.style.code === "base-layer")!; // MRP 2799; ENZI10 makes it 2519.1
const MEMBER: Customer = { id: "cus-001", phone: "+919800010001", addresses: [], member: { joinedAt: "2026-01-06", via: "online", otpVerifiedAt: "2026-01-06", tier: "founding", consent: { whatsapp: true, email: true }, preferredChannel: "email" } };
const ALREADY = "Pace Tee · Ember · M is already in this sale. Sell the bundle in a separate sale.";

beforeEach(async () => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
  for (const s of (await sessionRepo.list(ALL)).items.filter((x) => x.storeId === BANDRA && x.status === "open")) await sessionRepo.update(s.id, { status: "closed" });
  await sessionRepo.create({ storeId: BANDRA, openedAt: "2026-12-11T03:30:00.000Z", openedBy: "x", float: 2000, status: "open" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ledger = async () => (await ledgerRepo.list({ pageSize: 100_000 })).items;
const readyAt = (moves: Awaited<ReturnType<typeof ledger>>, skuId: string) => onHand(moves, { skuId, locationId: BANDRA, state: "ready", ownerId: "co-in" });
/** At least `qty` ready of each SKU at Bandra. */
async function stockUp(skuIds: string[], qty = 10) {
  const moves = await ledger();
  const add = skuIds.filter((id) => readyAt(moves, id) < qty);
  if (add.length) await ledgerRepo.append(add.map((skuId) => ({ at: new Date().toISOString(), skuId, locationId: BANDRA, state: "ready" as const, ownerId: "co-in", qty, kind: "opening" as const, by: "test", refId: "t" })));
}
const hooks = () => {
  localStorage.setItem(SESSION_KEY, PRIYA);
  return renderHook(() => ({ sell: useSell(), ret: useCounterReturn() }), { wrapper: AppProviders }).result.current;
};
const counts = async () => ({ moves: (await ledger()).length, sales: (await saleRepo.list(ALL)).total, invoices: (await taxInvoiceRepo.list(ALL)).total });
const card = (amount: number): SellInput["tenders"] => [{ method: "card", amount }];
const scan = async (value: string) => {
  fireEvent.change(await screen.findByLabelText("SKU code"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Add item" }));
};

describe("E7.3 till page: scanning bundles", () => {
  it("finds the bundle by its code in lower case with spaces around it; Take payment is enabled by a bundle alone", async () => {
    await stockUp([EMBER, SAGE]);
    renderAs(<TillPage />, PRIYA);
    expect(await screen.findByRole("button", { name: "Take payment" })).toBeDisabled();
    await scan("  bnd-run-kit  ");
    expect(await screen.findByText("Run kit × 1 · ₹4,999.00")).toBeInTheDocument();
    expect(screen.getByText("Pace Tee · Ember · M")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Take payment" })).toBeEnabled();
  });

  it("a loose SKU already in the cart blocks the bundle; no bundle row appears", async () => {
    await stockUp([EMBER, SAGE]);
    renderAs(<TillPage />, PRIYA);
    await scan(EMBER);
    await scan("BND-RUN-KIT");
    expect(await screen.findByRole("alert")).toHaveTextContent(ALREADY);
    expect(screen.queryByText(/^Run kit ×/)).not.toBeInTheDocument();
  });

  it("a second bundle sharing a SKU is refused; the first stays at × 1", async () => {
    await stockUp([EMBER, SAGE, "sku-pace-tee-bone-m", "sku-pace-tee-charcoal-m"]);
    renderAs(<TillPage />, PRIYA);
    await scan("BND-RUN-KIT");
    await screen.findByText("Run kit × 1 · ₹4,999.00");
    await scan("BND-TEE-TRIO");
    expect(await screen.findByRole("alert")).toHaveTextContent(ALREADY);
    expect(screen.queryByText(/^Tee trio ×/)).not.toBeInTheDocument();
    expect(screen.getByText("Run kit × 1 · ₹4,999.00")).toBeInTheDocument();
  });

  it("a bundle whose child has no ready piece at the store gives Only 0 ready at this store, with no row", async () => {
    const moves = await ledger();
    const empty = allSkus.find((k) => k.style.status === "active" && k.id !== EMBER && readyAt(moves, k.id) <= 0);
    if (!empty) throw new Error("no SKU with zero ready at Bandra in the seed");
    await stockUp([EMBER]);
    await bundleRepo.create({ code: "BND-ZERO-KIT", name: "Zero kit", price: 1000, skuIds: [EMBER, empty.id], status: "active" });
    renderAs(<TillPage />, PRIYA);
    await scan("BND-ZERO-KIT");
    expect(await screen.findByRole("alert")).toHaveTextContent("Only 0 ready at this store");
    expect(screen.queryByText(/^Zero kit ×/)).not.toBeInTheDocument();
  });

  it("a discontinued bundle scanned in lower case with spaces gives No item with the code <trimmed>", async () => {
    await bundleRepo.update("bnd-run-kit", { status: "discontinued" });
    renderAs(<TillPage />, PRIYA);
    await scan("  bnd-run-kit ");
    expect(await screen.findByRole("alert")).toHaveTextContent("No item with the code bnd-run-kit");
  });
});

describe("E7.3 useSell with bundles", () => {
  it("member + ENZI10: the loose line gets the offer, the bundle children keep their shares; invoice one line per child with its HSN", async () => {
    await stockUp([EMBER, SAGE, BASE_LAYER.id]);
    const res = await hooks().sell({ storeId: BANDRA, lines: [{ skuId: BASE_LAYER.id, qty: 1 }], bundles: [{ bundleId: "bnd-run-kit", qty: 1 }], tenders: card(7518.1), customer: MEMBER, code: "ENZI10" });
    if (!res.ok) throw new Error(res.error);
    expect(res.sale.lines.map((l) => [l.skuId, l.unitPrice, l.bundleId])).toEqual([
      [BASE_LAYER.id, 2519.1, undefined],
      [EMBER, 2154.62, "bnd-run-kit"],
      [SAGE, 2844.38, "bnd-run-kit"],
    ]);
    expect(res.sale.lines[0]!.promotionId).toBeDefined();
    expect(res.sale.lines.slice(1).every((l) => l.promotionId === undefined)).toBe(true);
    expect(res.invoice.lines.map((l) => [l.skuId, l.hsn, l.total])).toEqual([
      [BASE_LAYER.id, BASE_LAYER.style.hsn, 2519.1],
      [EMBER, "6109", 2154.62],
      [SAGE, "6103", 2844.38],
    ]);
  });

  it("qty 2: invoice child lines total 2 × share, rate follows the per-piece share, CGST/SGST split the tax", async () => {
    await stockUp([EMBER, SAGE]);
    const res = await hooks().sell({ storeId: BANDRA, lines: [], bundles: [{ bundleId: "bnd-run-kit", qty: 2 }], tenders: card(9998) });
    if (!res.ok) throw new Error(res.error);
    const shares = { [EMBER]: 2154.62, [SAGE]: 2844.38 } as Record<string, number>;
    expect(res.invoice.lines.map((l) => [l.skuId, l.qty, l.total])).toEqual([[EMBER, 2, 4309.24], [SAGE, 2, 5688.76]]);
    expect(res.invoice.totals.total).toBe(9998);
    for (const l of res.invoice.lines) {
      expect(l.rate).toBe(splitGst(shares[l.skuId]!, l.hsn, "MH", "MH").rate);
      expect(Math.round((l.taxable + l.cgst + l.sgst) * 100)).toBe(Math.round(l.total * 100));
      expect(Math.abs(l.cgst - l.sgst)).toBeLessThanOrEqual(0.01);
      expect(l.igst).toBe(0);
    }
  });

  it.each<[string, Pick<SellInput, "lines" | "bundles">, string]>([
    ["loose + bundle sharing a SKU", { lines: [{ skuId: EMBER, qty: 1 }], bundles: [{ bundleId: "bnd-run-kit", qty: 1 }] }, ALREADY],
    ["two bundles sharing a SKU", { lines: [], bundles: [{ bundleId: "bnd-run-kit", qty: 1 }, { bundleId: "bnd-tee-trio", qty: 1 }] }, ALREADY],
    ["an unknown bundle id", { lines: [], bundles: [{ bundleId: "bnd-nope", qty: 1 }] }, "Unknown item bnd-nope"],
  ])("%s is refused and writes nothing", async (_name, input, error) => {
    await stockUp([EMBER, SAGE, "sku-pace-tee-bone-m", "sku-pace-tee-charcoal-m"]);
    const before = await counts();
    const res = await hooks().sell({ storeId: BANDRA, ...input, tenders: card(20000) });
    expect(res).toEqual({ ok: false, error });
    expect(await counts()).toEqual(before);
  });

  it("a discontinued bundle and more bundles than a child's stock are refused and write nothing", async () => {
    await stockUp([EMBER, SAGE]);
    const moves = await ledger();
    const over = Math.min(readyAt(moves, EMBER), readyAt(moves, SAGE)) + 1;
    const before = await counts();
    const tooMany = await hooks().sell({ storeId: BANDRA, lines: [], bundles: [{ bundleId: "bnd-run-kit", qty: over }], tenders: card(4999 * over) });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error).toMatch(/^Not enough stock: sku-(pace-tee-ember|flex-jogger-sage)-m has \d+ ready at this store, \d+ asked for$/);
    await bundleRepo.update("bnd-run-kit", { status: "discontinued" });
    expect(await hooks().sell({ storeId: BANDRA, lines: [], bundles: [{ bundleId: "bnd-run-kit", qty: 1 }], tenders: card(4999) })).toEqual({ ok: false, error: "Unknown item bnd-run-kit" });
    expect(await counts()).toEqual(before);
  });
});

describe("E7.3 sale view and returns", () => {
  it("only bundle lines carry · in Run kit; returning one Pace Tee of two refunds 2,154.62 as store credit and the piece awaits inspection", async () => {
    await stockUp([EMBER, SAGE, BASE_LAYER.id]);
    const { sell, ret } = hooks();
    const res = await sell({ storeId: BANDRA, lines: [{ skuId: BASE_LAYER.id, qty: 1 }], bundles: [{ bundleId: "bnd-run-kit", qty: 2 }], tenders: [{ method: "cash", amount: 20000 }], customer: MEMBER });
    if (!res.ok) throw new Error(res.error);

    const view = render(<AppProviders><SaleView id={res.sale.id} /></AppProviders>);
    expect(await screen.findByText("Pace Tee · Ember · M · in Run kit")).toBeInTheDocument();
    expect(screen.getByText("Flex Jogger · Sage · M · in Run kit")).toBeInTheDocument();
    expect(screen.queryByText(/Base Layer.* · in /)).not.toBeInTheDocument();
    view.unmount();

    const creditBefore = creditBalance((await creditRepo.list(ALL)).items, MEMBER.id);
    const back = await ret({ saleId: res.sale.id, lines: [{ skuId: EMBER, reason: "too-small", ready: 1, rework: 0, rejected: 0 }] });
    if (!back.ok) throw new Error(back.error);
    expect(back.amount).toBe(2154.62);
    expect(creditBalance((await creditRepo.list(ALL)).items, MEMBER.id)).toBe(Math.round((creditBefore + 2154.62) * 100) / 100);
    const moves = (await ledger()).filter((m) => m.refId === back.ret.id);
    expect(moves.some((m) => m.skuId === EMBER && m.state === "awaiting-inspection" && m.qty === 1)).toBe(true); // received into inspection (then graded on)
    expect(moves.some((m) => m.skuId === SAGE)).toBe(false);
  });
});
