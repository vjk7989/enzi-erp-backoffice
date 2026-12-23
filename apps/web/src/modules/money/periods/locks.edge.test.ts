import { MODULE_BY_SOURCE, moduleOf, type LockModule } from "@enzi/domain/finance/locks";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { draftRepo, journalRepo, lockRepo, periodRepo, postJournals } from "../data";
import { creditEventRepo } from "../payables/credits";
import { loadPostingData, pendingPostings, postNewEvents, type PendingDraft } from "../posting";
import { reopenPeriod } from "./data";
import { clearLock, setLock } from "./locks";

// E24.1 edges on seed data: rule R2 of docs/bmad/epics/e24-controls.md and build ruling L1.
// Seed: October and earlier are closed in both books. Of the India invoices that also post in Singapore,
// inv-000005 is dated 2026-11-30 and inv-000004 is dated 2026-12-01.
const at = "2026-12-14T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at };
const founder: Ctx = { user: { id: "usr-f", name: "F", role: "founder" }, at };
const ALL = { pageSize: 10_000 } as const;
const NOV = "2026-11-30";
const DEC = "2026-12-31";
const lines = [
  { account: "1100", debit: 100, credit: 0 },
  { account: "1110", debit: 0, credit: 100 },
];
const manual = (date: string, companyId = "co-sg") => ({ companyId, date, source: "manual" as const, memo: "m", lines, by: "usr-farah", at });
const money = (companyId = "co-sg") => ({ companyId, module: "money" as const });
const store = (companyId: string, module: LockModule, through: string) => lockRepo.createWithId(`${companyId}:${module}`, { companyId, module, through, history: [] });
const draft = (date: string, companyId = "co-sg") => draftRepo.create({ companyId, date, memo: "d", lines, by: "usr-farah" });
const pending = async () => pendingPostings(await loadPostingData());
const keys = (drafts: readonly PendingDraft[]) => drafts.map((d) => d.source.key).sort();
const errorOf = (r: Awaited<ReturnType<typeof setLock>>) => (r.ok ? "" : r.error);
const january = () => vi.setSystemTime(new Date(2027, 0, 5));

beforeAll(() => vi.useFakeTimers({ toFake: ["Date"] }));
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  localStorage.clear();
  vi.setSystemTime(new Date(2026, 11, 14));
});

describe("enforcement (AC1-3, AC5)", () => {
  it("every type the run produces has an explicit module, both legs in the same one", async () => {
    const run = await pending();
    const byEvent = new Map<string, Set<LockModule>>();
    for (const d of run.drafts) {
      expect(Object.hasOwn(MODULE_BY_SOURCE, d.source.type), d.source.type).toBe(true);
      const event = `${d.source.type.replace(/-in$/, "")}:${d.source.id}`;
      byEvent.set(event, (byEvent.get(event) ?? new Set()).add(moduleOf(d.source.type)));
    }
    expect(run.drafts.some((d) => d.source.type === "customs-transfer-in")).toBe(true);
    expect([...byEvent].filter(([, modules]) => modules.size > 1)).toEqual([]);
  });

  it("a Singapore buying lock stops exactly the buying events with a Singapore leg on or before the date", async () => {
    const open = await pending();
    await store("co-sg", "buying", NOV);
    const locked = await pending();
    const stopped = new Set(open.drafts.filter((d) => d.companyId === "co-sg" && d.date <= NOV && moduleOf(d.source.type) === "buying").map((d) => `${d.source.type}:${d.source.id}`));
    expect(stopped.size).toBeGreaterThan(0);
    expect(keys(locked.drafts)).toEqual(keys(open.drafts.filter((d) => !stopped.has(`${d.source.type}:${d.source.id}`))));
    expect(locked.exceptions).toHaveLength(open.exceptions.length + stopped.size);
  });

  it("finish and postJournals give the same sentence for the same journal", async () => {
    const receipt = (await pending()).drafts.find((d) => d.source.type === "receipt" && d.companyId === "co-sg" && d.date <= NOV)!;
    await store("co-sg", "buying", NOV);
    const sentence = `Buying is locked to ${NOV} for ENZI Singapore; nothing can be posted on ${receipt.date}.`;
    expect((await pending()).exceptions.find((e) => e.sourceId === receipt.source.id)?.reason).toBe(sentence);
    expect(await postJournals([{ ...receipt, by: "usr-farah", at }], finance)).toEqual({ ok: false, refusals: [{ index: 0, error: sentence }] });
  });

  it("neither leg is written when either side is locked on the event's day; an event one day later posts both", async () => {
    const booked = async (id: string) => (await journalRepo.list(ALL)).items.filter((j) => j.source !== "manual" && j.source.id === id).map((j) => j.companyId).sort();
    for (const side of ["co-sg", "co-in"]) {
      localStorage.clear();
      await store(side, "buying", NOV);
      await postNewEvents(finance);
      expect(await booked("inv-000005"), side).toEqual([]);
      expect(await booked("inv-000004"), side).toEqual(["co-in", "co-sg"]);
    }
  });

  it("no lock stored and a removed lock both change nothing, and the held events post again", async () => {
    const { locks, ...before } = await loadPostingData();
    expect(locks).toEqual([]);
    const open = pendingPostings(before);
    expect(await pending()).toEqual(open);
    await store("co-in", "selling", NOV);
    expect((await pending()).drafts.length).toBeLessThan(open.drafts.length);
    expect(await clearLock({ companyId: "co-in", module: "selling", reason: "late invoice" }, founder)).toEqual({ ok: true });
    expect(await pending()).toEqual(open);
  });
});

describe("moving forward (AC4, L1)", () => {
  it("counts the unposted events of that company and module only, and stores nothing", async () => {
    const n = (await pending()).drafts.filter((d) => d.companyId === "co-sg" && d.date <= NOV && moduleOf(d.source.type) === "buying").length;
    expect(n).toBeGreaterThan(1);
    expect(await setLock({ companyId: "co-sg", module: "buying", through: NOV }, finance)).toEqual({ ok: false, error: `On or before ${NOV}: ${n} events are not posted. Clear them before locking.` });
    expect((await lockRepo.list(ALL)).total).toBe(0);
    // Singapore sells nothing in November, so the unposted India sales do not block its selling lock.
    expect(await setLock({ companyId: "co-sg", module: "selling", through: NOV }, finance)).toEqual({ ok: true });
  });

  it("names exceptions and drafts together; an exception counts in any company, a draft only in its own", async () => {
    await postNewEvents(finance);
    await creditEventRepo.createWithId("refund-gone", { kind: "refund", subjectId: "gone", date: NOV, creditIds: ["gone"] });
    await draft("2026-11-10");
    await draft(NOV);
    await draft("2026-12-01");
    expect(await setLock({ ...money(), through: NOV }, finance)).toEqual({ ok: false, error: `On or before ${NOV}: 1 posting exception is open, 2 draft journals are unposted. Clear them before locking.` });
    expect(await setLock({ ...money("co-in"), through: NOV }, finance)).toEqual({ ok: false, error: `On or before ${NOV}: 1 posting exception is open. Clear them before locking.` });
    // Neither a draft nor a money exception is the business of another module.
    expect(await setLock({ companyId: "co-sg", module: "buying", through: NOV }, finance)).toEqual({ ok: true });
  });

  it("L1: counts from the day after the current lock up to the new date, both ends exact", async () => {
    await postNewEvents(finance);
    expect(await setLock({ ...money(), through: NOV }, finance)).toEqual({ ok: true });
    for (const date of ["2026-11-29", NOV, "2027-01-01"]) await draft(date);
    const first = await draft("2026-12-01");
    const last = await draft(DEC);
    january();
    expect(errorOf(await setLock({ ...money(), through: DEC }, finance))).toContain("2 draft journals are unposted");
    await draftRepo.remove(first.id);
    expect(errorOf(await setLock({ ...money(), through: DEC }, finance))).toContain("1 draft journal is unposted");
    await draftRepo.remove(last.id);
    expect(await setLock({ ...money(), through: DEC }, finance)).toEqual({ ok: true });
  });

  it("L1: a month closed for that company does not count; closed only in the other company it does", async () => {
    await postNewEvents(finance);
    await periodRepo.update("co-sg-2026-08", { status: "closed" });
    await draft("2026-11-10", "co-sg");
    await draft("2026-11-10", "co-in");
    expect(await setLock({ ...money("co-sg"), through: NOV }, finance)).toEqual({ ok: true });
    expect(errorOf(await setLock({ ...money("co-in"), through: NOV }, finance))).toContain("1 draft journal is unposted");
  });

  it("L1: the India leg of a two-company event does not hold back Singapore, and the other way round", async () => {
    await store("co-in", "buying", NOV);
    await postNewEvents(finance);
    const held = (await pending()).exceptions.filter((e) => e.legs?.length === 2);
    expect(held.length).toBeGreaterThan(0);
    january();
    // India: every held leg is already inside its lock. Singapore: the same events would be newly shut out.
    expect(await setLock({ companyId: "co-in", module: "buying", through: DEC }, finance)).toEqual({ ok: true });
    expect(errorOf(await setLock({ companyId: "co-sg", module: "buying", through: DEC }, finance))).toContain(`${held.length} posting exceptions are open`);
  });

  it("refuses a month that has not ended and a date inside a month, and two clicks lock once", async () => {
    await postNewEvents(finance);
    vi.setSystemTime(new Date(2026, 10, 30));
    expect(errorOf(await setLock({ ...money(), through: NOV }, finance))).toBe("Lock to the last day of a month that has ended.");
    vi.setSystemTime(new Date(2026, 11, 1));
    expect(errorOf(await setLock({ ...money(), through: "2026-11-15" }, finance))).toBe("Lock to the last day of a month that has ended.");
    const twice = await Promise.all([setLock({ ...money(), through: NOV }, finance), setLock({ ...money(), through: NOV }, finance)]);
    expect(twice.filter((r) => r.ok)).toHaveLength(1);
    expect((await lockRepo.get("co-sg:money"))?.history).toHaveLength(1);
  });
});

describe("moving back, removing and closed months (AC4, R2)", () => {
  it("refused without period.reopen or a reason and leaves the record as it was; drafts do not stop a move back", async () => {
    await postNewEvents(finance);
    await setLock({ ...money(), through: NOV }, finance);
    await draft("2026-11-10");
    const before = await lockRepo.get("co-sg:money");
    for (const r of [
      await setLock({ ...money(), through: "2026-10-31", reason: "late bill" }, finance),
      await clearLock({ ...money(), reason: "late bill" }, finance),
      await setLock({ ...money(), through: "2026-10-31" }, founder),
      await clearLock({ ...money(), reason: "  " }, founder),
    ])
      expect(r.ok).toBe(false);
    expect(await lockRepo.get("co-sg:money")).toEqual(before);
    expect(await setLock({ ...money(), through: "2026-10-31", reason: " late bill " }, founder)).toEqual({ ok: true });
    expect((await postJournals([manual("2026-11-10")], finance)).ok).toBe(true);
  });

  it("keeps who, when, date and reason of every change, also after removing and locking again", async () => {
    await postNewEvents(finance);
    await setLock({ ...money(), through: NOV }, finance);
    await clearLock({ ...money(), reason: "late bill" }, founder);
    const later = "2026-12-14T12:00:00.000Z";
    expect(await setLock({ ...money(), through: NOV }, { ...finance, at: later })).toEqual({ ok: true });
    const lock = await lockRepo.get("co-sg:money");
    expect(lock?.through).toBe(NOV);
    expect(lock?.history).toEqual([
      { by: "usr-farah", at, through: NOV },
      { by: "usr-f", at, reason: "late bill" },
      { by: "usr-farah", at: later, through: NOV },
    ]);
  });

  it("a closed month stays closed after the lock goes, and reopening a month leaves the lock", async () => {
    await postNewEvents(finance);
    await setLock({ ...money(), through: NOV }, finance);
    await setLock({ ...money("co-in"), through: NOV }, finance);
    for (const id of ["co-sg-2026-08", "co-in-2026-08"]) await periodRepo.update(id, { status: "closed" });
    const say = async (companyId: string) => {
      const r = await postJournals([manual("2026-11-12", companyId)], finance);
      return r.ok ? "posted" : r.refusals[0]!.error;
    };
    expect(await clearLock({ ...money(), reason: "late bill" }, founder)).toEqual({ ok: true });
    expect(await say("co-sg")).toBe("co-sg-2026-08 is closed; nothing can be posted on 2026-11-12.");
    expect(await reopenPeriod("co-in-2026-08", "late bill", founder)).toEqual({ ok: true });
    expect((await lockRepo.get("co-in:money"))?.through).toBe(NOV);
    expect(await say("co-in")).toMatch(/^Money is locked to 2026-11-30 for ENZI India/);
  });
});
