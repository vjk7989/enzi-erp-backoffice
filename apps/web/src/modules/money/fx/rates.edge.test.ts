import type { Ctx } from "@enzi/domain/procurement/requisition";

import { fxRepo } from "../../buying/masters";
import { journalRepo, periodRepo } from "../data";
import { loadPostingData, pendingPostings, postNewEvents } from "../posting";
import { deleteRate, saveRate } from "./rates";

// E24.5, rule R4 through the stores. Seed: November and December 2026 are open in both books, October is closed. Today is 14 December.
const as = (role: Ctx["user"]["role"]): Ctx => ({ user: { id: `usr-${role}`, name: role, role }, at: "2026-12-14T10:00:00.000Z" });
const finance = as("finance");
const ALL = { pageSize: 10_000 } as const;
/** No seed rate has this pair. */
const good = { date: "2026-12-10", from: "CNY", to: "SGD", rate: 0.19 };
const rates = async () => (await fxRepo.list(ALL)).items;
const journals = async () => (await journalRepo.list(ALL)).items;
const close = (periodId: string) => periodRepo.update(periodId, { status: "closed" });

/** Runs a change that must be refused, and checks that no rate was written. */
const refused = async (change: () => Promise<unknown>, error: RegExp) => {
  const before = await rates();
  expect(await change()).toEqual({ ok: false, error: expect.stringMatching(error) });
  expect(await rates()).toEqual(before);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 14, 12) });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

it.each([0, -0, -0.01, NaN, Infinity, -Infinity])("refuses the rate %s on a new and on an existing row", async (rate) => {
  const row = await fxRepo.create(good);
  await refused(() => saveRate({ ...good, date: "2026-12-11", rate }, finance), /above zero/);
  await refused(() => saveRate({ ...good, id: row.id, rate }, finance), /above zero/);
});

it("takes the smallest rate above zero", async () => {
  expect(await saveRate({ ...good, rate: 0.000001 }, finance)).toEqual({ ok: true });
  expect((await rates()).filter((r) => r.rate === 0.000001)).toHaveLength(1);
});

it.each(["", "2026-02-30", "2026-13-01", "2026-12-00", "2026-12-1", "10/12/2026", "2026-12-10T00:00"])("refuses the date %o", async (date) => {
  await refused(() => saveRate({ ...good, date }, finance), /Pick a date/);
});

it.each([
  ["just after midnight", 0, 1],
  ["just before midnight", 23, 59],
])("%s, today by the local clock is allowed and tomorrow is refused, also on an edit", async (_when, hour, minute) => {
  vi.setSystemTime(new Date(2026, 11, 14, hour, minute));
  await refused(() => saveRate({ ...good, date: "2026-12-15" }, finance), /after today/);
  expect(await saveRate({ ...good, date: "2026-12-14" }, finance)).toEqual({ ok: true });
  const row = (await rates()).find((r) => r.date === "2026-12-14")!;
  await refused(() => saveRate({ ...good, date: "2026-12-15", id: row.id }, finance), /after today/);
});

it.each([
  ["co-sg-2026-08", "ENZI Singapore"],
  ["co-in-2026-08", "ENZI India"],
])("with only %s closed, November is frozen for every pair and December is not", async (periodId, book) => {
  const nov = await fxRepo.create({ ...good, date: "2026-11-30" });
  const dec = await fxRepo.create(good);
  await close(periodId);
  const closed = new RegExp(`closed for ${book}`);
  await refused(() => saveRate({ ...good, date: "2026-11-29" }, finance), closed);
  await refused(() => saveRate({ ...good, date: "2026-11-30", rate: 0.2, id: nov.id }, finance), closed);
  await refused(() => saveRate({ ...good, date: "2026-12-01", id: nov.id }, finance), closed);
  await refused(() => saveRate({ ...good, date: "2026-11-29", id: dec.id }, finance), closed);
  await refused(() => deleteRate(nov.id, finance), closed);
  expect(await saveRate({ ...good, date: "2026-12-01", id: dec.id }, finance)).toEqual({ ok: true });
  expect(await deleteRate(dec.id, finance)).toEqual({ ok: true });
});

it("refuses to change or delete a rate that no longer exists, and does not add it back", async () => {
  const row = await fxRepo.create(good);
  expect(await deleteRate(row.id, finance)).toEqual({ ok: true });
  await refused(() => deleteRate(row.id, finance), /no longer listed/);
  await refused(() => saveRate({ ...good, id: row.id }, finance), /no longer listed/);
  await refused(() => saveRate({ ...good, id: "" }, finance), /no longer listed/);
});

it("edits a row under its own key, but not onto another row's key", async () => {
  const row = await fxRepo.create(good);
  const other = await fxRepo.create({ ...good, date: "2026-12-11" });
  const total = (await rates()).length;
  expect(await saveRate({ ...good, id: row.id }, finance)).toEqual({ ok: true });
  expect(await saveRate({ ...good, rate: 0.21, id: row.id }, finance)).toEqual({ ok: true });
  expect(await fxRepo.get(row.id)).toMatchObject({ ...good, rate: 0.21 });
  await refused(() => saveRate({ ...good, date: other.date, id: row.id }, finance), /already listed/);
  expect(await rates()).toHaveLength(total);
});

it("keeps one row per direction: the opposite pair on the same date is allowed", async () => {
  expect(await saveRate(good, finance)).toEqual({ ok: true });
  expect(await saveRate({ ...good, from: "SGD", to: "CNY", rate: 5.2 }, finance)).toEqual({ ok: true });
  await refused(() => saveRate({ ...good, rate: 0.3 }, finance), /already listed/);
});

it("stores one row when the same rate is saved twice at once", async () => {
  const total = (await rates()).length;
  const results = await Promise.all([saveRate(good, finance), saveRate(good, finance)]);
  expect(results.map((r) => r.ok)).toEqual([true, false]);
  expect(await rates()).toHaveLength(total + 1);
});

it.each(["auditor", "sourcing", "designer", "qc", "warehouse", "store", "support"] as const)("refuses the %s role to add, edit and delete", async (role) => {
  const row = await fxRepo.create(good);
  const only = /Only finance or the founder/;
  await refused(() => saveRate({ ...good, date: "2026-12-11" }, as(role)), only);
  await refused(() => saveRate({ ...good, rate: 0.3, id: row.id }, as(role)), only);
  await refused(() => deleteRate(row.id, as(role)), only);
});

it("lets the founder add and delete", async () => {
  expect(await saveRate(good, as("founder"))).toEqual({ ok: true });
  const row = (await rates()).find((r) => r.from === "CNY" && r.to === "SGD")!;
  expect(await deleteRate(row.id, as("founder"))).toEqual({ ok: true });
});

it("leaves posted journals as they are when the rates they used change or go, also after posting again", async () => {
  await postNewEvents(finance);
  const posted = await journals();
  expect(posted.some((j) => j.lines.some((l) => l.fx))).toBe(true);
  for (const r of await rates()) {
    const result = r.date === "2026-12-08" ? await deleteRate(r.id, finance) : await saveRate({ date: r.date, from: r.from, to: r.to, rate: r.rate * 2, id: r.id }, finance);
    expect(result).toEqual({ ok: true });
  }
  expect(await journals()).toEqual(posted);
  await postNewEvents(finance);
  const after = await journals();
  expect(after.filter((j) => posted.some((p) => p.id === j.id))).toEqual(posted);
  // No event is posted a second time at the new rate.
  const keys = after.flatMap((j) => (j.source === "manual" ? [] : [`${j.companyId} ${j.source.key}`]));
  expect(new Set(keys).size).toBe(keys.length);
});

it("AC 3: a receipt with no rate stays an exception with no journal, then posts at the rate that is added", async () => {
  const data = await loadPostingData();
  const pairOf = (poId: string) => {
    const po = data.pos.find((p) => p.id === poId);
    const book = data.books.find((b) => b.companyId === po?.companyId);
    return po && book && po.currency !== book.currency ? { from: po.currency, to: book.currency } : undefined;
  };
  const drafted = new Set(pendingPostings(data).drafts.map((d) => d.source.id));
  const receipt = data.receipts.find((r) => drafted.has(r.id) && pairOf(r.poId))!;
  const { from, to } = pairOf(receipt.poId)!;
  for (const r of await rates()) if ([r.from, r.to].includes(from) && [r.from, r.to].includes(to)) expect(await deleteRate(r.id, finance)).toEqual({ ok: true });
  const mine = async () => (await journals()).filter((j) => j.source !== "manual" && j.source.id === receipt.id);

  const first = await postNewEvents(finance);
  expect(first.exceptions.find((e) => e.sourceId === receipt.id)?.reason).toContain(`${from}→${to}`);
  expect(await mine()).toEqual([]);

  // A rate dated the day after the receipt does not count for it.
  const next = new Date(Date.parse(receipt.receivedOn) + 86_400_000).toISOString().slice(0, 10);
  expect(await saveRate({ date: next, from, to, rate: 9 }, finance)).toEqual({ ok: true });
  await postNewEvents(finance);
  expect(await mine()).toEqual([]);

  expect(await saveRate({ date: receipt.receivedOn, from, to, rate: 2 }, finance)).toEqual({ ok: true });
  const last = await postNewEvents(finance);
  expect(last.exceptions.map((e) => e.sourceId)).not.toContain(receipt.id);
  const lines = (await mine()).flatMap((j) => j.lines).filter((l) => l.fx?.currency === from);
  expect(lines.length).toBeGreaterThan(0);
  for (const l of lines) expect(Math.abs(l.debit + l.credit - Math.abs(l.fx!.amount) * 2)).toBeLessThanOrEqual(1);
});
