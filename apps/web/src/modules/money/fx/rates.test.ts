import type { Ctx } from "@enzi/domain/procurement/requisition";

import { fxRepo } from "../../buying/masters";
import { loadPostingData, pendingPostings } from "../posting";
import { deleteRate, saveRate } from "./rates";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const auditor: Ctx = { ...finance, user: { id: "usr-anil", name: "Anil", role: "auditor" } };
const good = { date: "2026-12-10", from: "USD", to: "SGD", rate: 1.35 };
const all = async () => (await fxRepo.list({ pageSize: 10_000 })).items;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 14) });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

it("adds, changes and deletes a rate", async () => {
  const before = (await all()).length;
  expect(await saveRate(good, finance)).toEqual({ ok: true });
  const row = (await all()).find((r) => r.date === good.date && r.from === "USD" && r.to === "SGD")!;
  expect(await saveRate({ ...good, rate: 1.36, id: row.id }, finance)).toEqual({ ok: true });
  expect((await fxRepo.get(row.id))?.rate).toBe(1.36);
  expect(await deleteRate(row.id, finance)).toEqual({ ok: true });
  expect(await all()).toHaveLength(before);
});

it.each([
  [{ to: "USD" }, "Pick two different currencies."],
  [{ rate: 0 }, "Enter a rate above zero."],
  [{ rate: -1 }, "Enter a rate above zero."],
  [{ date: "2026-12-15" }, "The date cannot be after today."],
  [{ date: "2026-12-01" }, "A USD→SGD rate for 2026-12-01 is already listed."],
  [{ date: "2026-10-31" }, /closed for ENZI/],
])("refuses %o and writes nothing", async (change, error) => {
  const before = await all();
  const r = await saveRate({ ...good, ...change }, finance);
  expect(r).toEqual({ ok: false, error: expect.stringMatching(error) });
  expect(await all()).toEqual(before);
});

it("keeps a rate of a closed month, and lets nothing move out of or into it", async () => {
  const old = await fxRepo.create({ ...good, date: "2026-10-15" });
  const open = await fxRepo.create(good);
  expect(await deleteRate(old.id, finance)).toMatchObject({ ok: false, error: expect.stringMatching(/closed/) });
  expect(await saveRate({ ...good, date: "2026-12-11", id: old.id }, finance)).toMatchObject({ ok: false });
  expect(await saveRate({ ...good, date: "2026-10-16", id: open.id }, finance)).toMatchObject({ ok: false });
  expect((await fxRepo.get(old.id))?.date).toBe("2026-10-15");
});

it("refuses anyone without money.post", async () => {
  const before = await all();
  expect(await saveRate(good, auditor)).toMatchObject({ ok: false });
  expect(await deleteRate(before[0]!.id, auditor)).toMatchObject({ ok: false });
  expect(await all()).toEqual(before);
});

it("a receipt that had no rate posts once the rate is added", async () => {
  const data = await loadPostingData();
  const foreign = (r: (typeof data.receipts)[number]) => {
    const po = data.pos.find((p) => p.id === r.poId);
    const book = data.books.find((b) => b.companyId === po?.companyId);
    return po && book && po.currency !== book.currency ? { from: po.currency, to: book.currency } : undefined;
  };
  const drafted = new Set(pendingPostings(data).drafts.map((d) => d.source.id));
  const receipt = data.receipts.find((r) => drafted.has(r.id) && foreign(r))!;
  const { from, to } = foreign(receipt)!;
  for (const r of await all()) if ([r.from, r.to].includes(from) && [r.from, r.to].includes(to)) await fxRepo.remove(r.id);
  const without = pendingPostings(await loadPostingData());
  expect(without.exceptions.find((e) => e.sourceId === receipt.id)?.reason).toContain(`${from}→${to}`);

  expect(await saveRate({ date: receipt.receivedOn, from, to, rate: 1.3 }, finance)).toEqual({ ok: true });
  const after = pendingPostings(await loadPostingData());
  expect(after.drafts.map((d) => d.source.id)).toContain(receipt.id);
  expect(after.exceptions.map((e) => e.sourceId)).not.toContain(receipt.id);
});
