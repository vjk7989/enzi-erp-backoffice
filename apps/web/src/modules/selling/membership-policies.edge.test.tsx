// E38.8 edges: the stored founding numbers in the real order, cancel, enrolment and posting flows.
import { type PolicyKey } from "@enzi/domain/policy";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { balance } from "@enzi/domain/sales/loyalty";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POLICIES_KEY, savePolicy } from "@/src/data/policies";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { journalRepo } from "@/src/modules/money/data";
import { loadPostingData, pendingPostings, postNewEvents } from "@/src/modules/money/posting";
import { ALL, customerRepo, isMember, pointsRepo, useEnrol } from "./customers/data";
import { orderRepo, useCreateOrder, useOrderAction } from "./orders/data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const TIMES = "selling.foundingPointsTimes";
const MEMBERS = "selling.foundingMembers";
const TODAY = "2026-12-11";
const MEMBER = "cus-004"; // founding, phone 98000 10004
const HEADBAND = "sku-headband-ember-m"; // ₹599, no offer: 5 pieces are ₹2,995, so 29 whole points before the multiplier
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-11T10:00:00.000Z" };

const save = (key: PolicyKey, value: number) => act(async () => expect(await savePolicy(key, value, { role: "founder" })).toBeUndefined());
const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
const hooks = () => renderHook(() => ({ create: useCreateOrder(), step: useOrderAction(), enrol: useEnrol() }), { wrapper }).result.current;
const entries = async () => (await pointsRepo.list(ALL)).items;
const pointsOf = async (ref: string) => (await entries()).filter((e) => e.ref === ref).map((e) => `${e.kind} ${e.points}`);
const have = async () => balance(await entries(), MEMBER, TODAY);

async function sell() {
  const { create } = hooks();
  let id = "";
  await act(async () => {
    const shipTo = { name: "Demo Buyer", line: "12 Demo Road", city: "Pune", stateCode: "MH", pin: "411001" };
    const res = await create({ phone: "9800010004", shipTo, lines: [{ skuId: HEADBAND, qty: 5 }], method: "upi", points: 0, credit: 0 });
    if (!res.ok) throw new Error(res.error);
    id = res.id;
  });
  const order = (await orderRepo.get(id))!;
  expect(order.payment.amount).toBe(2995);
  return order;
}
const cancel = (id: string, qty: number) => {
  const { step } = hooks();
  return act(async () => expect(await step(id, { kind: "cancel", cancels: [{ line: 0, qty }] })).toMatchObject({ ok: true }));
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T06:30:00.000Z") });
});
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

it("orders: a new multiplier counts for the next order; cancelling the old one takes back what it earned", async () => {
  const start = await have();
  const old = await sell();
  expect(await pointsOf(old.number)).toEqual(["earn 58"]);
  await save(TIMES, 3);
  expect(await have()).toBe(start + 58);
  const next = await sell();
  expect(await pointsOf(next.number)).toEqual(["earn 87"]);

  await cancel(old.id, 2);
  await cancel(old.id, 3);
  expect(await pointsOf(old.number)).toEqual(["earn 58", "reverse 23", "reverse 35"]); // 2 of 5 is 23.2
  expect(await have()).toBe(start + 87);
  await cancel(next.id, 5);
  expect(await have()).toBe(start);
});

it("books: posted points stay as they are after both numbers change, nothing is offered again, and the next order posts its own", async () => {
  const journals = async () => (await journalRepo.list(ALL)).items;
  const offered = async () => pendingPostings(await loadPostingData()).drafts.map((d) => d.source.key);
  const pointsLines = async (ref: string) =>
    (await journals()).filter((j) => j.source !== "manual" && j.source.key.startsWith(`points:${ref}:earn`)).map((j) => j.lines.map((l) => [l.account, l.debit, l.credit]));
  const old = await sell();
  await postNewEvents(finance);
  expect(await pointsLines(old.number)).toEqual([[["6000", 5800, 0], ["2410", 0, 5800]]]);
  const posted = JSON.stringify(await journals());
  expect(await offered()).toEqual([]);

  await save(TIMES, 3);
  await save(MEMBERS, 0);
  expect(await offered()).toEqual([]);
  expect((await postNewEvents(finance)).posted).toBe(0);
  expect(JSON.stringify(await journals())).toBe(posted);

  const next = await sell();
  await postNewEvents(finance);
  expect(await pointsLines(next.number)).toEqual([[["6000", 8700, 0], ["2410", 0, 8700]]]);
  expect(await pointsLines(old.number)).toEqual([[["6000", 5800, 0], ["2410", 0, 5800]]]);
});

it("enrolment: the last founding place is taken once, and a lower limit or 0 rewrites no existing member", async () => {
  const members = async () => (await customerRepo.list(ALL)).items.filter(isMember);
  const join = async (...phones: string[]) => {
    const { enrol } = hooks();
    let tiers: (string | undefined)[] = [];
    await act(async () => {
      const all = await Promise.all(phones.map((p) => enrol(p, "246810", { via: "store", consent: { whatsapp: true, email: false }, preferredChannel: "whatsapp" })));
      tiers = all.map((r) => (r.ok ? r.customer.member?.tier : r.error));
    });
    return tiers;
  };
  const before = await members();
  await save(MEMBERS, before.length + 1);
  expect(await join("9876500041", "9876500042")).toEqual(["founding", "member"]); // both at once, one place left
  const now = await members();
  await save(MEMBERS, 1);
  expect(await join("9876500043")).toEqual(["member"]);
  await save(MEMBERS, 0);
  expect(await join("9876500044")).toEqual(["member"]);
  const ids = new Set(now.map((c) => c.id));
  expect((await members()).filter((c) => ids.has(c.id))).toEqual(now);
});

it("a stored value that cannot be read or is not allowed sells at the default", async () => {
  const at = "2026-12-01T00:00:00.000Z";
  for (const value of [1.5, 0, 11, "3", null]) {
    localStorage.setItem(POLICIES_KEY, JSON.stringify([{ id: TIMES, value, createdAt: at, updatedAt: at }]));
    expect(await pointsOf((await sell()).number), `${value}`).toEqual(["earn 58"]);
  }
});
