// S3.3.5 edge cases: useSell / useOpenSession rights, sessions, stock limits, tenders, serialisation, numbering after the seed, recipient.
import { ValidationError } from "@enzi/domain";
import { skusOf, type Style } from "@enzi/domain/product/style";
import type { Customer } from "@enzi/domain/sales/customer";
import { balance } from "@enzi/domain/sales/loyalty";
import { POS_REF } from "@enzi/domain/sales/pos-sale";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import { onHand } from "@enzi/domain/stock/ledger";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import posSeed from "@/src/data/seed/selling/pos-sales.json";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { creditRepo, customerRepo, pointsRepo } from "../customers/data";
import { taxInvoiceRepo } from "../tax-invoices/data";
import { ALL, canSellAt, counterAddress, nextSaleNumber, saleRepo, sessionRepo, useCloseSession, useOpenSession, useSell, type SellInput } from "./data";

const FOUNDER = "usr-sujith";
const PRIYA = "usr-priya"; // store, Bandra
const BANDRA = "loc-store-bandra";
const KHAN = "loc-store-khan";
const INDIRA = "loc-store-indira";
const JUBILEE = "loc-store-jubilee";
const REFUSED = "You can sell only at your own store";
const NO_SESSION = "Open a till session before selling";
const NOW = new Date(2026, 11, 11, 12);
const TODAY = "2026-12-11";
const styles = seedStyles as never as Style[];
const allSkus = styles.flatMap((s) => skusOf(s).map((k) => ({ ...k, style: s })));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ledger = async () => (await ledgerRepo.list({ pageSize: 100_000 })).items;
const readyAt = (moves: Awaited<ReturnType<typeof ledger>>, skuId: string, at: string) => onHand(moves, { skuId, locationId: at, state: "ready", ownerId: "co-in" });
async function stocked(store: string, min = 1, filter: (k: (typeof allSkus)[number]) => boolean = () => true) {
  const moves = await ledger();
  const hit = allSkus.find((k) => readyAt(moves, k.id, store) >= min && filter(k));
  if (!hit) throw new Error(`no stocked SKU at ${store}`);
  return hit;
}
const openTill = (storeId: string) => sessionRepo.create({ storeId, openedAt: "2026-12-11T03:30:00.000Z", openedBy: "x", float: 2000, status: "open" });
const as = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => ({ sell: useSell(), open: useOpenSession() }), { wrapper: AppProviders }).result.current;
};
const counts = async () => ({
  moves: (await ledger()).length,
  sales: (await saleRepo.list(ALL)).total,
  sessions: (await sessionRepo.list(ALL)).total,
  invoices: (await taxInvoiceRepo.list(ALL)).total,
  points: (await pointsRepo.list(ALL)).total,
  credit: (await creditRepo.list(ALL)).total,
});
const customer = async (id: string) => (await customerRepo.get(id))! as unknown as Customer;
const one = (skuId: string, amount: number, method: SellInput["tenders"][number]["method"] = "card"): Pick<SellInput, "lines" | "tenders"> => ({
  lines: [{ skuId, qty: 1 }],
  tenders: [{ method, amount }],
});

describe("selling rights", () => {
  it("canSellAt: founder anywhere, a store user only at their own location, a store user with no location nowhere", () => {
    const can = (a: string) => a === "pos.sell";
    const no = () => false;
    const store = { id: "u", role: "store", locationId: BANDRA } as never;
    const loose = { id: "u", role: "store" } as never;
    const founder = { id: "f", role: "founder" } as never;
    expect(canSellAt(store, can, BANDRA)).toBe(true);
    expect(canSellAt(store, can, KHAN)).toBe(false);
    expect(canSellAt(store, can, "")).toBe(false);
    expect(canSellAt(store, can, ` ${BANDRA}`)).toBe(false);
    expect(canSellAt(loose, can, "")).toBe(false);
    expect(canSellAt(loose, can, BANDRA)).toBe(false);
    expect(canSellAt(founder, can, JUBILEE)).toBe(true);
    expect(canSellAt(founder, no, JUBILEE)).toBe(false);
    expect(canSellAt(store, no, BANDRA)).toBe(false);
  });

  it("a store user forcing another store's id can neither open its till nor sell there; nothing is written", async () => {
    const sku = await stocked(KHAN);
    const { open } = as(PRIYA);
    const before = await counts();
    expect(await open(KHAN, 1000)).toEqual({ ok: false, error: REFUSED });
    expect(await counts()).toEqual(before);
    await openTill(KHAN);
    const mid = await counts();
    const { sell } = as(PRIYA);
    for (const storeId of [KHAN, INDIRA, JUBILEE, "loc-bhiwandi", ""]) {
      expect(await sell({ storeId, ...one(sku.id, sku.style.mrp) })).toEqual({ ok: false, error: REFUSED });
    }
    expect(await counts()).toEqual(mid);
  });

  it.each([
    ["finance", "usr-farah"],
    ["auditor", "usr-anil"],
    ["support", "usr-neha"],
    ["warehouse", "usr-rajesh"],
  ])("%s can neither open a till nor sell", async (_, userId) => {
    const sku = await stocked(BANDRA);
    await openTill(KHAN);
    const before = await counts();
    const { sell, open } = as(userId);
    expect(await open(BANDRA, 0)).toMatchObject({ ok: false });
    expect(await sell({ storeId: KHAN, ...one(sku.id, sku.style.mrp) })).toMatchObject({ ok: false });
    expect(await counts()).toEqual(before);
  });

  it("the store user sells at their own store", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const res = await as(PRIYA).sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp) });
    expect(res.ok && res.sale.storeId).toBe(BANDRA);
  });
});

describe("sessions", () => {
  // S3.3.6 seeds Bandra open today (ses-seed-14); these tests start from no open till, so close it through the hook first.
  const closeSeededBandra = async () => {
    localStorage.setItem(SESSION_KEY, FOUNDER);
    const close = renderHook(() => useCloseSession(), { wrapper: AppProviders }).result.current;
    const res = await close("ses-seed-14", { cash: 2000, card: 0, "store-credit": 0, points: 0 });
    if (!res.ok) throw new Error(res.error);
  };
  beforeEach(closeSeededBandra);

  it("the seed leaves exactly one till open (Bandra); once it is closed, a sale is refused and writes nothing", async () => {
    localStorage.clear(); // back to the raw seed
    expect((await sessionRepo.list(ALL)).items.filter((s) => s.status === "open").map((s) => [s.id, s.storeId])).toEqual([["ses-seed-14", BANDRA]]);
    await closeSeededBandra();
    const sku = await stocked(BANDRA);
    const before = await counts();
    expect(await as(FOUNDER).sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp) })).toEqual({ ok: false, error: NO_SESSION });
    expect(await counts()).toEqual(before);
  });

  it("an open till at another store does not let this store sell", async () => {
    const sku = await stocked(BANDRA);
    await openTill(KHAN);
    expect(await as(FOUNDER).sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp) })).toEqual({ ok: false, error: NO_SESSION });
  });

  it("a sale lands in the store's open session", async () => {
    const sku = await stocked(BANDRA);
    const ses = await openTill(BANDRA);
    await openTill(KHAN);
    const res = await as(FOUNDER).sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp) });
    expect(res.ok && res.sale.sessionId).toBe(ses.id);
  });

  it("opening: a float of 0 is fine, a second open at the same store is refused, bad floats are refused", async () => {
    const { open } = as(PRIYA);
    for (const bad of [-1, Number.NaN, 0.001, Number.POSITIVE_INFINITY]) expect(await open(BANDRA, bad)).toMatchObject({ ok: false });
    const first = await open(BANDRA, 0);
    expect(first).toMatchObject({ ok: true, session: { storeId: BANDRA, float: 0, status: "open", openedBy: "Priya Nair" } });
    expect(await open(BANDRA, 500)).toEqual({ ok: false, error: "This store already has an open till session" });
    expect((await sessionRepo.list(ALL)).items.filter((s) => s.status === "open")).toHaveLength(1);
  });

  it("a double click on Open till opens one session", async () => {
    const { open } = as(PRIYA);
    const [a, b] = await Promise.all([open(BANDRA, 2000), open(BANDRA, 2000)]);
    expect(a.ok && b.ok && a.session.id === b.session.id).toBe(true);
    expect((await sessionRepo.list(ALL)).items.filter((s) => s.status === "open")).toHaveLength(1);
  });
});

describe("stock at the store", () => {
  it("exactly the ready qty sells (the last piece), then the store has none and one more is refused", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const have = readyAt(await ledger(), sku.id, BANDRA);
    const { sell } = as(PRIYA);
    const all = await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: have }], tenders: [{ method: "card", amount: sku.style.mrp * have }] });
    if (!all.ok) throw new Error(all.error);
    expect(readyAt(await ledger(), sku.id, BANDRA)).toBe(0);
    const before = await counts();
    const more = await sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp) });
    expect(more).toMatchObject({ ok: false, error: expect.stringContaining("Not enough stock") });
    expect(await counts()).toEqual(before);
  });

  it("the same SKU on two lines counts together against the ready qty", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const have = readyAt(await ledger(), sku.id, BANDRA);
    const res = await as(PRIYA).sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: have }, { skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp * (have + 1) }] });
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("Not enough stock") });
  });

  it("stock at another store or at Bhiwandi does not count", async () => {
    const moves = await ledger();
    const sku = allSkus.find((k) => readyAt(moves, k.id, BANDRA) === 0 && (readyAt(moves, k.id, KHAN) > 0 || readyAt(moves, k.id, "loc-bhiwandi") > 0));
    if (!sku) throw new Error("no SKU sold out at Bandra but ready elsewhere");
    await openTill(BANDRA);
    expect(await as(PRIYA).sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp) })).toMatchObject({ ok: false, error: expect.stringContaining("Not enough stock") });
  });

  it.each([
    ["no lines", []],
    ["qty 0", [{ qty: 0 }]],
    ["negative qty", [{ qty: -1 }]],
    ["fractional qty", [{ qty: 0.5 }]],
    ["an unknown SKU", [{ qty: 1, skuId: "sku-nope" }]],
  ])("refuses %s and writes nothing", async (_, raw) => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const before = await counts();
    const lines = (raw as { qty: number; skuId?: string }[]).map((l) => ({ skuId: l.skuId ?? sku.id, qty: l.qty }));
    expect(await as(PRIYA).sell({ storeId: BANDRA, lines, tenders: [{ method: "cash", amount: sku.style.mrp }] })).toMatchObject({ ok: false });
    expect(await counts()).toEqual(before);
  });
});

describe("tenders", () => {
  it("exact cash: no change", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const res = await as(PRIYA).sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp, "cash") });
    expect(res.ok && res.sale).toMatchObject({ changeGiven: 0, tenders: [{ method: "cash", amount: sku.style.mrp }] });
  });

  it("short by ₹0.01 is refused and writes nothing", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const before = await counts();
    const res = await as(PRIYA).sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp - 0.6 }, { method: "cash", amount: 0.59 }] });
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("do not cover") });
    expect(await counts()).toEqual(before);
  });

  it("a card over the total by ₹0.01 is refused: only cash gives change", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const before = await counts();
    const res = await as(PRIYA).sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp + 0.01, "card") });
    expect(res).toEqual({ ok: false, error: "Only cash can be over the total, so change cannot be given" });
    expect(await counts()).toEqual(before);
  });

  it("card plus cash over the total: the change comes out of the cash, the card stays as tendered", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const res = await as(PRIYA).sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp - 100 }, { method: "cash", amount: 500 }] });
    expect(res.ok && res.sale).toMatchObject({ changeGiven: 400, tenders: [{ method: "cash", amount: 500 }, { method: "card", amount: sku.style.mrp - 100, ref: "DEMO-APPROVED" }] });
    expect(res.ok && res.invoice.totals.total).toBe(sku.style.mrp);
  });

  it("points over the member's balance are refused and nothing is written", async () => {
    const cus = await customer("cus-001");
    const have = balance((await pointsRepo.list(ALL)).items, cus.id, TODAY);
    expect(have).toBeGreaterThan(0);
    const sku = await stocked(BANDRA, 1, (k) => k.style.mrp > have + 1);
    await openTill(BANDRA);
    const before = await counts();
    const price = sku.style.memberPrice ?? sku.style.mrp;
    const res = await as(PRIYA).sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "points", amount: have + 1 }, { method: "card", amount: price - have - 1 }], customer: cus });
    expect(res).toEqual({ ok: false, error: `Only ${have} points available` });
    expect(await counts()).toEqual(before);
  });

  it("points exactly at the balance are spent and the redemption is recorded", async () => {
    const cus = await customer("cus-001");
    const have = balance((await pointsRepo.list(ALL)).items, cus.id, TODAY);
    const sku = await stocked(BANDRA, 1, (k) => k.style.mrp > have + 1);
    await openTill(BANDRA);
    const price = sku.style.memberPrice ?? sku.style.mrp;
    const res = await as(PRIYA).sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "points", amount: have }, { method: "card", amount: price - have }], customer: cus });
    if (!res.ok) throw new Error(res.error);
    expect(balance((await pointsRepo.list(ALL)).items, cus.id, TODAY)).toBe(Math.floor((price - have) / 100) * 2); // founding: earn on the card part only
    expect(res.invoice.totals.total).toBe(price); // points are a tender, the taxable value is unchanged (ADR-034 d6)
  });

  it("store credit over the balance is refused; exactly the balance is spent", async () => {
    const cus = await customer("cus-004");
    const have = creditBalance((await creditRepo.list(ALL)).items, cus.id);
    expect(have).toBeGreaterThan(0);
    const sku = await stocked(BANDRA, 2, (k) => (k.style.memberPrice ?? k.style.mrp) > have + 1);
    await openTill(BANDRA);
    const price = sku.style.memberPrice ?? sku.style.mrp;
    const { sell } = as(PRIYA);
    const before = await counts();
    const over = await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "store-credit", amount: r2(have + 0.01) }, { method: "card", amount: r2(price - have - 0.01) }], customer: cus });
    expect(over).toMatchObject({ ok: false, error: expect.stringContaining("store credit available") });
    expect(await counts()).toEqual(before);
    const exact = await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "store-credit", amount: have }, { method: "card", amount: r2(price - have) }], customer: cus });
    if (!exact.ok) throw new Error(exact.error);
    expect(creditBalance((await creditRepo.list(ALL)).items, cus.id)).toBe(0);
  });

  it("points and store credit without a customer, and points from a guest, are refused", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const { sell } = as(PRIYA);
    const before = await counts();
    const split = (m: "points" | "store-credit") => [{ method: m, amount: 10 }, { method: "card" as const, amount: sku.style.mrp - 10 }];
    expect(await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: split("points") })).toEqual({ ok: false, error: "Points and store credit need a customer" });
    expect(await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: split("store-credit") })).toEqual({ ok: false, error: "Points and store credit need a customer" });
    expect(await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: split("points"), customer: await customer("cus-029") })).toEqual({ ok: false, error: "Only members can pay with points" });
    expect(await counts()).toEqual(before);
  });

  it("no tenders at all is refused", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    expect(await as(PRIYA).sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [] })).toMatchObject({ ok: false });
  });
});

describe("member price", () => {
  it("a guest customer pays the full price; a member pays the member price", async () => {
    const sku = await stocked(BANDRA, 2, (k) => k.style.memberPrice !== undefined);
    await openTill(BANDRA);
    const { sell } = as(PRIYA);
    const guest = await sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp), customer: await customer("cus-029") });
    const member = await sell({ storeId: BANDRA, ...one(sku.id, sku.style.memberPrice!), customer: await customer("cus-007") });
    expect(guest.ok && guest.sale.lines[0].unitPrice).toBe(sku.style.mrp);
    expect(member.ok && member.sale.lines[0].unitPrice).toBe(sku.style.memberPrice);
    expect(member.ok && member.invoice.totals.total).toBe(sku.style.memberPrice);
  });

  it("a member paying the full price gets change in cash, not a refused sale", async () => {
    const sku = await stocked(BANDRA, 1, (k) => k.style.memberPrice !== undefined);
    await openTill(BANDRA);
    const res = await as(PRIYA).sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp, "cash"), customer: await customer("cus-007") });
    expect(res.ok && res.sale.changeGiven).toBe(Math.round((sku.style.mrp - sku.style.memberPrice!) * 100) / 100);
  });
});

describe("serialised and all-or-nothing", () => {
  it("a double click with a member makes one sale, one invoice and one points entry", async () => {
    const sku = await stocked(BANDRA, 2, (k) => k.style.memberPrice !== undefined);
    await openTill(BANDRA);
    const { sell } = as(PRIYA);
    const input = { storeId: BANDRA, ...one(sku.id, sku.style.memberPrice!), customer: await customer("cus-007") };
    const before = await counts();
    const [a, b, c] = await Promise.all([sell(input), sell(input), sell(input)]);
    expect(a.ok && b.ok && c.ok && a.sale.id === b.sale.id && b.sale.id === c.sale.id).toBe(true);
    const after = await counts();
    expect([after.sales - before.sales, after.invoices - before.invoices, after.points - before.points]).toEqual([1, 1, 1]);
  });

  it("the same basket rung up again after the first finished is a second sale", async () => {
    const sku = await stocked(BANDRA, 2);
    await openTill(BANDRA);
    const { sell } = as(PRIYA);
    const input = { storeId: BANDRA, ...one(sku.id, sku.style.mrp) };
    const a = await sell(input);
    const b = await sell(input);
    expect(a.ok && b.ok && a.sale.number !== b.sale.number).toBe(true);
  });

  it("two different sales at the same moment get consecutive, distinct numbers and invoices", async () => {
    const sku = await stocked(BANDRA, 2);
    await openTill(BANDRA);
    const { sell } = as(PRIYA);
    const [a, b] = await Promise.all([sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp, "card") }), sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp, "cash") })]);
    if (!a.ok || !b.ok) throw new Error("both should sell");
    const n = Number(nextSaleNumber(posSeed, BANDRA).slice(5)); // the seed count is checked in "numbers after the seed"
    const pad = (k: number, w: number) => String(k).padStart(w, "0");
    expect([a.sale.number, b.sale.number].sort()).toEqual([`BD-R-${pad(n, 4)}`, `BD-R-${pad(n + 1, 4)}`]);
    expect([a.invoice.number, b.invoice.number].sort()).toEqual([`MH-BD-2627-${pad(n, 5)}`, `MH-BD-2627-${pad(n + 1, 5)}`]);
  });

  it("two sales racing for the last piece: one sells, the other is refused", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const have = readyAt(await ledger(), sku.id, BANDRA);
    const { sell } = as(PRIYA);
    const before = await counts();
    const res = await Promise.all([
      sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: have }], tenders: [{ method: "card", amount: sku.style.mrp * have }] }),
      sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: have }], tenders: [{ method: "cash", amount: sku.style.mrp * have }] }),
    ]);
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect((await counts()).sales).toBe(before.sales + 1);
    expect(readyAt(await ledger(), sku.id, BANDRA)).toBe(0);
  });

  it("a ledger refusal for a member writes no sale, no invoice, no points; the next sale still goes through", async () => {
    const sku = await stocked(BANDRA, 1, (k) => k.style.memberPrice !== undefined);
    await openTill(BANDRA);
    const { sell } = as(PRIYA);
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new ValidationError({ qty: ["Not enough stock: raced"] }));
    const before = await counts();
    const input = { storeId: BANDRA, ...one(sku.id, sku.style.memberPrice!), customer: await customer("cus-007") };
    expect(await sell(input)).toEqual({ ok: false, error: "Not enough stock: raced" });
    expect(await counts()).toEqual(before);
    const next = await sell(input);
    expect(next.ok && next.sale.number).toBe(nextSaleNumber(posSeed, BANDRA)); // the refused sale burnt no number
  });

  it("an unexpected ledger failure rejects, writes nothing, and does not block the queue", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const { sell } = as(PRIYA);
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new Error("disk full"));
    const before = await counts();
    const input = { storeId: BANDRA, ...one(sku.id, sku.style.mrp) };
    await expect(sell(input)).rejects.toThrow("disk full");
    expect(await counts()).toEqual(before);
    expect((await sell(input)).ok).toBe(true);
  });
});

describe("numbers after the seed", () => {
  it.each([
    [BANDRA, "BD-R-0012", "MH-BD-2627-00012", "27"],
    [KHAN, "KM-R-0009", "DL-KM-2627-00009", "07"],
    [INDIRA, "IN-R-0008", "KA-IN-2627-00008", "29"],
    [JUBILEE, "JH-R-0005", "TG-JH-2627-00005", "36"],
  ])("the next sale at %s is %s with invoice %s", async (storeId, saleNo, invoiceNo, stateCode) => {
    const sku = await stocked(storeId);
    await openTill(storeId);
    const res = await as(FOUNDER).sell({ storeId, ...one(sku.id, sku.style.mrp) });
    if (!res.ok) throw new Error(res.error);
    expect(res.sale.number).toBe(saleNo);
    expect(res.sale.id).toMatch(/^sale-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(res.invoice).toMatchObject({ number: invoiceNo, refType: POS_REF, refId: saleNo, placeOfSupply: { stateCode }, date: TODAY });
    expect(res.invoice.supplierGstin.slice(0, 2)).toBe(stateCode);
  });

  it("nextSaleNumber: starts at 0001, ignores other stores, follows the highest even with gaps, grows past 9999", () => {
    expect(nextSaleNumber([], BANDRA)).toBe("BD-R-0001");
    expect(nextSaleNumber([{ number: "KM-R-0040" }], BANDRA)).toBe("BD-R-0001");
    expect(nextSaleNumber([{ number: "BD-R-0002" }, { number: "BD-R-0009" }, { number: "BD-R-0003" }], BANDRA)).toBe("BD-R-0010");
    expect(nextSaleNumber([{ number: "BD-R-9999" }], BANDRA)).toBe("BD-R-10000");
  });
});

describe("invoice recipient", () => {
  it("counterAddress with and without a city", () => {
    expect(counterAddress("Hyderabad", "TG")).toBe("Counter sale, Hyderabad, TG");
    expect(counterAddress(undefined, "TG")).toBe("Counter sale, TG");
  });

  it.each([
    [JUBILEE, "Counter sale, Hyderabad, TG", "36"],
    [INDIRA, "Counter sale, Bengaluru, KA", "29"],
  ])("a walk-in at %s is billed at the counter in the store's state", async (storeId, address, stateCode) => {
    const sku = await stocked(storeId);
    await openTill(storeId);
    const res = await as(FOUNDER).sell({ storeId, ...one(sku.id, sku.style.mrp) });
    expect(res.ok && res.invoice.recipient).toEqual({ name: "Walk-in customer", address });
    expect(res.ok && res.invoice.placeOfSupply.stateCode).toBe(stateCode);
  });

  it("a customer with no name and no address is billed by phone at the counter", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const res = await as(PRIYA).sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp), customer: { id: "cus-z", phone: "+919800077777", addresses: [] } });
    expect(res.ok && res.invoice.recipient).toEqual({ name: "+919800077777", address: "Counter sale, Mumbai, MH" });
  });

  it("a customer with an address in another state keeps it, but the place of supply stays the store's state", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const res = await as(PRIYA).sell({
      storeId: BANDRA,
      ...one(sku.id, sku.style.mrp),
      customer: { id: "cus-y", phone: "+919800099998", name: "Ira", addresses: [{ name: "Ira", line: "5 Park St", city: "Kolkata", stateCode: "WB", pin: "700016" }] } as never,
    });
    if (!res.ok) throw new Error(res.error);
    expect(res.invoice.recipient).toEqual({ name: "Ira", address: "5 Park St, Kolkata" });
    expect(res.invoice.placeOfSupply.stateCode).toBe("27");
    expect(res.invoice.totals.igst).toBe(0);
  });

  it("the invoice is dated the sale's day in India: a sale at 00:30 IST is not dated the day before", async () => {
    const tz = process.env.TZ;
    process.env.TZ = "Asia/Kolkata";
    try {
      vi.setSystemTime(new Date("2026-12-10T19:00:00.000Z")); // 2026-12-11 00:30 IST
      const sku = await stocked(BANDRA);
      await openTill(BANDRA);
      const res = await as(PRIYA).sell({ storeId: BANDRA, ...one(sku.id, sku.style.mrp) });
      if (!res.ok) throw new Error(res.error);
      expect(res.invoice.date).toBe("2026-12-11");
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  });
});

function r2(n: number) {
  return Math.round(n * 100) / 100;
}
