// E35.1 edges: the cash in/out hook. Double clicks, two movements at once, a movement against a close, and who may do it.
import { TENDER_METHODS, type Amounts, type CashMove } from "@enzi/domain/sales/till";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { sessionRepo, useCashMove, useCloseSession } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const FOUNDER = "usr-sujith";
const PRIYA = "usr-priya"; // store, Bandra
const OPEN = "ses-seed-14"; // Bandra, float 2,000, no sales
const zero = Object.fromEntries(TENDER_METHODS.map((m) => [m, 0])) as Amounts;
const cash = (n: number): Amounts => ({ ...zero, cash: n });
const mv = (reason: CashMove["reason"], amount: number, note = "Tea") => ({ reason, amount, note });

const hooks = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => ({ move: useCashMove(), close: useCloseSession() }), { wrapper: AppProviders }).result.current;
};
const get = async (id = OPEN) => (await sessionRepo.get(id))!;
const stored = async (id = OPEN) => ((await get(id)).cashMoves ?? []).map((m) => [m.reason, m.amount]);

beforeEach(() => localStorage.clear());

describe("clicks at the same moment (AC 5)", () => {
  it("a double click that takes the last free rupees is one movement and both clicks succeed; the same again later is a new one", async () => {
    const { move } = hooks(PRIYA);
    await move(OPEN, mv("change", 200));
    const out = await Promise.all([move(OPEN, mv("expense", 200)), move(OPEN, mv("expense", 200))]);
    expect(out.map((r) => r.ok)).toEqual([true, true]);
    expect(await stored()).toEqual([["change", 200], ["expense", 200]]);
    expect((await move(OPEN, mv("change", 200))).ok).toBe(true);
    expect(await stored()).toEqual([["change", 200], ["expense", 200], ["change", 200]]);
  });

  it("two different movements are both kept, also when only the note differs", async () => {
    const { move } = hooks(PRIYA);
    const out = await Promise.all([move(OPEN, mv("change", 200, "from HO")), move(OPEN, mv("change", 200, "from the bank")), move(OPEN, mv("expense", 150))]);
    expect(out.map((r) => r.ok)).toEqual([true, true, true]);
    expect(await stored()).toEqual([["change", 200], ["change", 200], ["expense", 150]]);
  });

  it("two movements that together go below the float: the second sees the first and is refused", async () => {
    const { move } = hooks(PRIYA);
    await move(OPEN, mv("change", 300));
    const out = await Promise.all([move(OPEN, mv("expense", 200)), move(OPEN, mv("to-bank", 200))]);
    expect(out[0]!.ok).toBe(true);
    expect(out[1]).toEqual({ ok: false, error: "Only ₹100.00 can be taken out; the float stays in the till." });
    expect(await stored()).toEqual([["change", 300], ["expense", 200]]);
  });
});

describe("a movement while the till is being closed", () => {
  it("close first: the movement is refused and the closed session does not change", async () => {
    const { move, close } = hooks(PRIYA);
    const [closed, moved] = await Promise.all([close(OPEN, cash(2000)), move(OPEN, mv("change", 500))]);
    expect(closed.ok).toBe(true);
    expect(moved).toEqual({ ok: false, error: "Cash can move only while the till is open" });
    expect(await get()).toMatchObject({ status: "closed", expected: cash(2000), counted: cash(2000) });
    expect(await stored()).toEqual([]);
  });

  it("movement first: the close expects it, so the old count now needs a reason", async () => {
    const { move, close } = hooks(PRIYA);
    const [moved, closed] = await Promise.all([move(OPEN, mv("change", 500)), close(OPEN, cash(2000))]);
    expect(moved.ok).toBe(true);
    expect(closed).toEqual({ ok: false, error: "Counted and expected differ: give a reason" });
    expect((await get()).status).toBe("open");
    expect((await close(OPEN, cash(2500))).ok).toBe(true);
    expect(await get()).toMatchObject({ status: "closed", expected: cash(2500), cashMoves: [{ reason: "change", amount: 500, by: "Priya Nair" }] });
  });
});

describe("who may do it", () => {
  it("a store user only at their own store; the founder at any; an unknown session is not found", async () => {
    const khan = await sessionRepo.create({ storeId: "loc-store-khan", openedAt: "2026-12-11T04:30:00.000Z", openedBy: "Sujith", float: 1000, status: "open" });
    const refused = await hooks(PRIYA).move(khan.id, mv("change", 1));
    expect(refused).toEqual({ ok: false, error: "You can move cash only in your own store's till" });
    expect(await stored(khan.id)).toEqual([]);
    const { move } = hooks(FOUNDER);
    expect((await move(khan.id, mv("change", 1))).ok).toBe(true);
    expect((await move(OPEN, mv("change", 1))).ok).toBe(true);
    expect(await move("ses-nope", mv("change", 1))).toEqual({ ok: false, error: "We can't find that till session" });
  });

  it.each([["finance", "usr-farah"], ["auditor", "usr-anil"], ["support", "usr-neha"], ["warehouse", "usr-rajesh"], ["designer", "usr-kabir"]])("%s cannot move cash", async (_, user) => {
    const before = await get();
    expect((await hooks(user).move(OPEN, mv("change", 1))).ok).toBe(false);
    expect(await get()).toEqual(before);
  });

  it("a refused note or amount writes nothing", async () => {
    const before = await get();
    const { move } = hooks(PRIYA);
    for (const bad of [mv("change", 1, "  "), mv("change", 0.001), mv("change", Number.NaN), mv("change", -1), mv("expense-returned", 1)]) expect((await move(OPEN, bad)).ok).toBe(false);
    expect(await get()).toEqual(before);
  });
});
