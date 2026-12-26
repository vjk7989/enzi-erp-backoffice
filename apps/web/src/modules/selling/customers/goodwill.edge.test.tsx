// E35.3 edges: useGiveGoodwill through the real store: quick clicks, gifts at once, India days, the policy, rights, old rows.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { savePolicy } from "@/src/data/policies";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { ALL, creditRepo, useGiveGoodwill } from "./data";

const FOUNDER = "usr-sujith";
const SUPPORT = "usr-neha";
const CUS = "cus-040"; // no credit in the demo data
const as = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => useGiveGoodwill(), { wrapper: AppProviders }).result;
};
const rows = async () => (await creditRepo.list(ALL)).items;
const gifts = async () => (await rows()).filter((e) => e.goodwill).map((e) => [e.ref, e.customerId, e.amount, e.at]);
const now = (iso: string) => vi.setSystemTime(new Date(iso));
const only = (left: string) => ({ ok: false, error: `Only ₹${left} goodwill can still be given to this customer in 30 days.` });

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T06:30:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("gifts at once", () => {
  it("two quick clicks, also from two open cards, give one entry; the same gift later is a second one", async () => {
    const [one, two] = [as(FOUNDER), as(FOUNDER)];
    const gift = { customerId: CUS, amount: 300, reason: "Late parcel" };
    await act(() => Promise.all([one.current(gift), one.current({ ...gift }), two.current(gift)]));
    expect(await gifts()).toEqual([["GW-000001", CUS, 300, "2026-12-11"]]);
    await act(() => one.current(gift));
    expect(await gifts()).toEqual([["GW-000001", CUS, 300, "2026-12-11"], ["GW-000002", CUS, 300, "2026-12-11"]]);
  });

  it("two different gifts that together pass the limit: the first is kept, the second hears what is left; both fit for two customers", async () => {
    const give = as(FOUNDER);
    const res = await act(() => Promise.all([
      give.current({ customerId: CUS, amount: 600, reason: "Late parcel" }),
      give.current({ customerId: CUS, amount: 400.01, reason: "Torn seam" }),
      give.current({ customerId: "cus-033", amount: 1000, reason: "Torn seam" }),
      give.current({ customerId: CUS, amount: 400, reason: "Torn seam" }),
    ]));
    expect(res.map((r) => r.ok)).toEqual([true, false, true, true]);
    expect(res[1]).toEqual(only("400.00"));
    expect(await gifts()).toEqual([["GW-000001", CUS, 600, "2026-12-11"], ["GW-000002", "cus-033", 1000, "2026-12-11"], ["GW-000003", CUS, 400, "2026-12-11"]]);
  });

  it("a save that fails gives nothing and does not block the next gift", async () => {
    const give = as(FOUNDER);
    vi.spyOn(creditRepo, "create").mockRejectedValueOnce(new Error("full"));
    const gift = { customerId: CUS, amount: 1000, reason: "Late parcel" };
    await act(() => expect(give.current(gift)).rejects.toThrow("full"));
    expect(await gifts()).toEqual([]);
    expect(await act(() => give.current(gift))).toMatchObject({ ok: true, entry: { ref: "GW-000001" } });
    expect(await gifts()).toHaveLength(1);
  });
});

it("the 30 days run on India's calendar: the limit is free again at midnight in India, not in UTC", async () => {
  const give = as(FOUNDER);
  const gift = (amount: number) => act(() => give.current({ customerId: CUS, amount, reason: "Late parcel" }));
  now("2026-11-30T18:30:00Z"); // 00:00 on 1 December in India
  expect(await gift(1000)).toMatchObject({ ok: true, entry: { at: "2026-12-01" } });
  now("2026-12-30T18:29:59Z"); // 23:59:59 on 30 December, the last of the 30 days
  expect(await gift(0.01)).toEqual(only("0.00"));
  now("2026-12-30T18:30:00Z"); // 00:00 on 31 December
  expect(await gift(1000)).toMatchObject({ ok: true, entry: { at: "2026-12-31" } });
});

it("a limit changed on the Policies page counts at once in an open screen, and zero stops goodwill", async () => {
  const give = as(SUPPORT);
  const gift = (amount: number) => act(() => give.current({ customerId: CUS, amount, reason: "Late parcel" }));
  const cap = (value: number) => act(async () => expect(await savePolicy("selling.goodwillCap", value, { role: "founder" })).toBeUndefined());
  await cap(200);
  expect(await gift(200.01)).toEqual(only("200.00"));
  expect((await gift(200)).ok).toBe(true);
  await cap(1500);
  expect((await gift(1300)).ok).toBe(true);
  await cap(0);
  expect(await gift(0.01)).toEqual(only("0.00"));
  expect((await gifts()).map((g) => g[2])).toEqual([200, 1300]);
});

it("refused gifts write nothing: store staff, finance and the auditor, a blank reason, bad amounts", async () => {
  const before = await rows();
  const gift = { customerId: CUS, amount: 50, reason: "Late parcel" };
  for (const id of ["usr-priya", "usr-farah", "usr-anil"]) {
    const other = as(id);
    expect(await act(() => other.current(gift)), id).toEqual({ ok: false, error: "Only the founder or customer service can give goodwill credit." });
  }
  const give = as(FOUNDER);
  for (const bad of [{ reason: "  " }, { amount: 0 }, { amount: -50 }, { amount: Number.NaN }, { amount: 0.001 }, { amount: 0.1 + 0.2 }]) {
    expect((await act(() => give.current({ ...gift, ...bad }))).ok, JSON.stringify(bad)).toBe(false);
  }
  expect(await rows()).toEqual(before);
});

it("credit rows stored before this story load unchanged, do not count towards the limit, and a goodwill row survives a reload", async () => {
  const stamps = { createdAt: "2026-12-10T06:00:00.000Z", updatedAt: "2026-12-10T06:00:00.000Z" };
  const old = [
    { id: "cr-old-1", at: "2026-12-10", customerId: CUS, kind: "issue", amount: 2500, ref: "ENZ-100230", ...stamps },
    { id: "cr-old-2", at: "2026-12-10", customerId: CUS, kind: "spend", amount: 100, ref: "ENZ-100231", ...stamps },
  ];
  localStorage.setItem("enzi:v1:credit-entries", JSON.stringify(old));
  expect(await rows()).toEqual(old);
  const give = as(SUPPORT);
  expect((await act(() => give.current({ customerId: CUS, amount: 1000, reason: "Late parcel" }))).ok).toBe(true);
  const saved = JSON.parse(localStorage.getItem("enzi:v1:credit-entries")!) as object[];
  expect(saved.slice(0, 2)).toEqual(old);
  expect(saved[2]).toMatchObject({ customerId: CUS, amount: 1000, ref: "GW-000001", goodwill: { reason: "Late parcel", by: expect.stringMatching(/\S/) } });
  expect(await rows()).toEqual(saved);
});
