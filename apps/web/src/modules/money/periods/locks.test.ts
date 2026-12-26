import { readFileSync } from "node:fs";
import { join } from "node:path";

import { MODULE_BY_SOURCE } from "@enzi/domain/finance/locks";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { draftRepo, journalRepo, lockRepo, postJournals } from "../data";
import { loadPostingData, pendingPostings, postNewEvents } from "../posting";
import { clearLock, setLock } from "./locks";

const at = "2026-12-14T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at };
const founder: Ctx = { user: { id: "usr-f", name: "F", role: "founder" }, at };
const sg = { companyId: "co-sg", module: "money" } as const;
const lines = [
  { account: "1100", debit: 100, credit: 0 },
  { account: "1110", debit: 0, credit: 100 },
];
const manual = (date: string) => ({ companyId: "co-sg", date, source: "manual" as const, memo: "m", lines, by: "usr-farah", at });

beforeAll(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 14) }));
afterAll(() => vi.useRealTimers());
beforeEach(() => localStorage.clear());

it("has a module for every source type the posting run names", async () => {
  const src = readFileSync(join(process.cwd(), "src/modules/money/posting.ts"), "utf8");
  const named = [...src.matchAll(/(?:\badd\(|\baddEntries\(|sources\.push\(\{ type: )"([a-z-]+)"/g)].map((m) => m[1]!);
  const built = [...src.matchAll(/const type = kind === .*;/g)].flatMap((m) => [...m[0].matchAll(/[?:] "([a-z-]+)"/g)].map((x) => x[1]!));
  const run = pendingPostings(await loadPostingData());
  const seen = [...run.drafts.map((d) => d.source.type), ...run.exceptions.map((e) => e.sourceType)];
  expect(named.length).toBeGreaterThan(10);
  expect(named).toEqual(expect.arrayContaining(["cogs", "credit-issue", "points"]));
  expect(built).toHaveLength(4);
  for (const type of [...named, ...built, ...seen]) expect(MODULE_BY_SOURCE).toHaveProperty([type]);
});

it("refuses on and before the date in postJournals, allows the day after and other companies", async () => {
  await postNewEvents(finance);
  expect(await setLock({ ...sg, through: "2026-11-30" }, finance)).toEqual({ ok: true });
  const refused = await postJournals([manual("2026-11-30")], finance);
  expect(refused).toEqual({ ok: false, refusals: [{ index: 0, error: "Money is locked to 2026-11-30 for ENZI Singapore; nothing can be posted on 2026-11-30." }] });
  expect((await postJournals([manual("2026-12-01")], finance)).ok).toBe(true);
  expect((await postJournals([{ ...manual("2026-11-12"), companyId: "co-in" }], finance)).ok).toBe(true);
});

it("posts neither leg of a two-company event when one is locked, with the same sentence", async () => {
  const data = await loadPostingData();
  const open = pendingPostings(data);
  const two = open.drafts.find((d) => d.companyId === "co-sg" && open.drafts.some((o) => o.companyId === "co-in" && o.source.id === d.source.id && o.source.type === d.source.type))!;
  const owner = MODULE_BY_SOURCE[two.source.type]!;
  const locked = pendingPostings({ ...data, locks: [{ companyId: "co-sg", module: owner, through: two.date, history: [] }] });
  expect(locked.drafts.filter((d) => d.source.type === two.source.type && d.source.id === two.source.id)).toEqual([]);
  expect(locked.exceptions.find((e) => e.sourceId === two.source.id)?.reason).toMatch(new RegExp(`is locked to ${two.date} for ENZI Singapore; nothing can be posted on ${two.date}\\.$`));
});

it("does not move forward over unposted events, exceptions or money drafts, and names the count", async () => {
  const unposted = await setLock({ companyId: "co-sg", module: "buying", through: "2026-11-30" }, finance);
  expect(unposted).toMatchObject({ ok: false, error: expect.stringMatching(/\d+ events? (is|are) not posted/) });
  await postNewEvents(finance);
  await draftRepo.create({ companyId: "co-sg", date: "2026-11-10", memo: "d", lines, by: "usr-farah" });
  expect(await setLock({ ...sg, through: "2026-11-30" }, finance)).toEqual({ ok: false, error: "On or before 2026-11-30: 1 draft journal is unposted. Clear them before locking." });
  expect(await lockRepo.get("co-sg:money")).toBeUndefined();
  expect((await journalRepo.list({})).total).toBeGreaterThan(0);
});

it("moves back only with period.reopen and a reason, and keeps the history", async () => {
  await postNewEvents(finance);
  expect(await setLock({ ...sg, through: "2026-12-31" }, finance)).toMatchObject({ ok: false });
  await setLock({ ...sg, through: "2026-11-30" }, finance);
  expect(await clearLock({ ...sg, reason: "late bill" }, finance)).toMatchObject({ ok: false });
  expect(await clearLock({ ...sg, reason: " " }, founder)).toMatchObject({ ok: false });
  expect(await setLock({ ...sg, through: "2026-10-31" }, founder)).toMatchObject({ ok: false });
  expect(await setLock({ ...sg, through: "2026-10-31", reason: "late bill" }, founder)).toEqual({ ok: true });
  expect(await clearLock({ ...sg, reason: "done" }, founder)).toEqual({ ok: true });
  const lock = await lockRepo.get("co-sg:money");
  expect(lock?.through).toBeUndefined();
  expect(lock?.history.map((h) => [h.through, h.reason])).toEqual([["2026-11-30", undefined], ["2026-10-31", "late bill"], [undefined, "done"]]);
  expect((await postJournals([manual("2026-11-12")], finance)).ok).toBe(true);
});

it("ignores what is already locked or in a closed month (L1)", async () => {
  await postNewEvents(finance);
  const draft = (date: string) => draftRepo.create({ companyId: "co-sg", date, memo: "d", lines, by: "usr-farah" });
  await draft("2026-10-15");
  expect(await setLock({ ...sg, through: "2026-11-30" }, finance)).toEqual({ ok: true });
  await draft("2026-11-10");
  vi.setSystemTime(new Date(2027, 0, 5));
  expect(await setLock({ ...sg, through: "2026-12-31" }, finance)).toEqual({ ok: true });
  vi.setSystemTime(new Date(2026, 11, 14));
});

it("judges each leg of a two-company event by its own company (L1)", async () => {
  await lockRepo.createWithId("co-sg:buying", { companyId: "co-sg", module: "buying", through: "2026-11-30", history: [] });
  await postNewEvents(finance);
  const stuck = pendingPostings(await loadPostingData()).exceptions.filter((e) => e.legs?.some((l) => l.companyId === "co-in" && l.date <= "2026-11-30"));
  expect(stuck.length).toBeGreaterThan(0);
  const count = stuck.length === 1 ? "1 posting exception is open" : `${stuck.length} posting exceptions are open`;
  expect(await setLock({ companyId: "co-in", module: "buying", through: "2026-11-30" }, finance)).toEqual({ ok: false, error: `On or before 2026-11-30: ${count}. Clear them before locking.` });
  vi.setSystemTime(new Date(2027, 0, 5));
  expect(await setLock({ companyId: "co-sg", module: "buying", through: "2026-12-31" }, finance)).toEqual({ ok: true });
  vi.setSystemTime(new Date(2026, 11, 14));
});

it("says nothing changes when finance picks the lock as it stands", async () => {
  await lockRepo.createWithId("co-sg:money", { ...sg, through: "2026-10-31", history: [] });
  expect(await setLock({ ...sg, through: "2026-10-31" }, finance)).toEqual({ ok: false, error: "It is already locked to 2026-10-31." });
  expect(await clearLock({ companyId: "co-in", module: "money", reason: "" }, finance)).toEqual({ ok: false, error: "There is no lock to remove." });
});
