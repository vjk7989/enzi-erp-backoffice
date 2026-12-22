import { configure, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localToday } from "@enzi/domain/dates";
import type { Movement } from "@enzi/domain/stock/ledger";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { landedCostRepo, valuation, type ValuationInputs } from "./data";
import { StockValueView } from "./stock-value";
import { bookRepo, journalRepo } from "../data";
import { materialRepo } from "../../buying/materials/data";
import { fxRepo } from "../../buying/masters";
import { poRepo } from "../../buying/purchase-orders/data";
import { receiptRepo } from "../../buying/receipts/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { styleRepo } from "../../stock/styles/data";

// E22.6 R7: valuation as of a date. Today is pinned to 22 Dec 2026, 10:00 IST (vitest.config sets TZ = Asia/Kolkata).
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const ALL = { pageSize: 10_000 } as const;
const TODAY = "2026-12-22";
const YESTERDAY = "2026-12-21";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

async function seedInputs(): Promise<ValuationInputs> {
  const [receipts, pos, materials, lcs, rates, books, styles, movements, journals] = await Promise.all([
    receiptRepo.list(ALL), poRepo.list(ALL), materialRepo.list(ALL), landedCostRepo.list(ALL), fxRepo.list(ALL), bookRepo.list(ALL), styleRepo.list(ALL), ledgerRepo.list(ALL), journalRepo.list(ALL),
  ]);
  return { receipts: receipts.items, pos: pos.items, materials: materials.items, landedCosts: lcs.items, rates: rates.items, books: books.items, styles: styles.items, movements: movements.items, journals: journals.items };
}

const ok = (i: ValuationInputs, asOf: string) => {
  const v = valuation(i, "co-in", asOf);
  if (!v.ok) throw new Error(v.error);
  return v.patch;
};

/** A valued co-in SKU as of yesterday, with a receipt of 5 pieces added at `at`. */
async function withReceipt(at: string) {
  const i = await seedInputs();
  const row = ok(i, YESTERDAY).rows.find((r) => r.avgMinor > 0);
  if (!row) throw new Error("seed has no valued co-in SKU");
  const loc = i.movements.find((m) => m.ownerId === "co-in" && m.skuId === row.skuId)!.locationId;
  const extra = { id: "mv-e22-6-edge", at, skuId: row.skuId, locationId: loc, state: "ready", ownerId: "co-in", qty: 5, kind: "receipt" } as Movement;
  return { base: i, plus: { ...i, movements: [...i.movements, extra] }, skuId: row.skuId };
}
const qtyOf = (p: ReturnType<typeof ok>, skuId: string) => p.rows.find((r) => r.skuId === skuId)?.qty ?? 0;

describe("valuation as of a date (R7)", () => {
  it("value as of yesterday leaves out today's receipt; today's value includes it", async () => {
    const { base, plus, skuId } = await withReceipt("2026-12-22T04:30:00.000Z"); // 10:00 IST today
    expect(ok(plus, YESTERDAY)).toEqual(ok(base, YESTERDAY));
    expect(qtyOf(ok(plus, TODAY), skuId) - qtyOf(ok(base, TODAY), skuId)).toBe(5);
    expect(ok(plus, TODAY).totalMinor).toBeGreaterThan(ok(base, TODAY).totalMinor);
  });

  it("a movement at 23:30 IST on asOf counts (local day, not the UTC day after)", async () => {
    const { base, plus, skuId } = await withReceipt("2026-12-21T18:00:00.000Z"); // 23:30 IST 21 Dec
    expect(qtyOf(ok(plus, YESTERDAY), skuId) - qtyOf(ok(base, YESTERDAY), skuId)).toBe(5);
  });

  it("a movement at 00:00 IST the next day is left out, though its UTC date is asOf", async () => {
    const { base, plus } = await withReceipt("2026-12-21T18:30:00.000Z"); // 00:00 IST 22 Dec, UTC 21 Dec
    expect(ok(plus, YESTERDAY)).toEqual(ok(base, YESTERDAY));
  });

  it("today's value equals the uncut current output: a future date equals today", async () => {
    const i = await seedInputs();
    expect(i.movements.every((m) => localToday(new Date(m.at)) <= TODAY)).toBe(true);
    expect(ok(i, "2027-06-30")).toEqual(ok(i, TODAY));
    expect(ok(i, "2099-12-31").totalMinor).toBe(ok(i, TODAY).totalMinor);
  });

  it("a date before any movement values nothing", async () => {
    const p = ok(await seedInputs(), "2000-01-01");
    expect(p.rows).toEqual([]);
    expect(p.totalMinor).toBe(0);
  });

  it("a journal dated after asOf is left out of the GL figure; one dated on asOf counts", async () => {
    const i = await seedInputs();
    const j = (date: string, debit: number) => ({ companyId: "co-in", date, lines: [{ account: "1310", debit, credit: 0 }, { account: "2000", debit: 0, credit: debit }] });
    const plus = { ...i, journals: [...i.journals, j(TODAY, 999), j(YESTERDAY, 7)] } as unknown as ValuationInputs;
    expect(ok(plus, YESTERDAY).glMinor - ok(i, YESTERDAY).glMinor).toBe(7);
    expect(ok(plus, TODAY).glMinor - ok(i, TODAY).glMinor).toBe(1006);
  });

  it("another company's journal never reaches the co-in GL figure", async () => {
    const i = await seedInputs();
    const plus = { ...i, journals: [...i.journals, { companyId: "co-sg", date: YESTERDAY, lines: [{ account: "1300", debit: 500, credit: 0 }] }] } as unknown as ValuationInputs;
    expect(ok(plus, TODAY).glMinor).toBe(ok(i, TODAY).glMinor);
  });
});

describe("Stock value screen As of", () => {
  const show = () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<AppProviders><StockValueView /></AppProviders>);
  };

  it("defaults to today and a date before any stock shows nothing valued", async () => {
    show();
    const input = await screen.findByLabelText("As of");
    expect(input).toHaveValue(TODAY);
    expect(await screen.findByText(/GL inventory against stock value/)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "2000-01-01" } });
    expect(await screen.findByText("No valued stock in this book.")).toBeInTheDocument();
  });

  it("a cleared date falls back to today rather than valuing nothing", async () => {
    show();
    const input = await screen.findByLabelText("As of");
    await screen.findByText(/GL inventory against stock value/);
    const rowsToday = screen.getByRole("table", { name: /Stock value by SKU/ }).querySelectorAll("tbody tr").length;
    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getByRole("table", { name: /Stock value by SKU/ }).querySelectorAll("tbody tr").length).toBe(rowsToday);
  });
});
