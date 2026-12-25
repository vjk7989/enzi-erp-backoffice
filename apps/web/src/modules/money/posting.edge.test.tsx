import { render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { trialBalance } from "@enzi/domain/finance/journal";
import type { Period } from "@enzi/domain/finance/calendar";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { LOYALTY_RULES } from "@enzi/domain/sales/customer";
import type { Movement } from "@enzi/domain/stock/ledger";

import { draftRepo, journalRepo } from "./data";
import { Exceptions } from "./exceptions";
import { bookFigures, MoneyOverview } from "./overview";
import { loadPostingData, pendingPostings, postDrafts, postNewEvents, type Pending, type PostingData } from "./posting";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const designer: Ctx = { user: { id: "usr-kabir", name: "Kabir", role: "designer" }, at: "2026-12-14T10:00:00.000Z" };
const BOOKS = ["co-sg", "co-in"] as const;
const allJournals = async () => (await journalRepo.list({ pageSize: 10_000 })).items;
const keyOf = (j: { source: { key: string } | "manual" }) => (j.source === "manual" ? "manual" : j.source.key);
const sumDrCr = (lines: readonly { debit: number; credit: number }[]) => [lines.reduce((s, l) => s + l.debit, 0), lines.reduce((s, l) => s + l.credit, 0)];
const closeMonth = (periods: readonly Period[], start: string): Period[] => periods.map((p) => (p.start === start ? { ...p, status: "closed" as const } : p));

beforeEach(() => localStorage.clear());

describe("AC1/AC5 pendingPostings on seed (go-live, earlier events, one exception)", () => {
  it("gives exactly one exception, the till close ses-seed-13 with its reason and a link to the session", async () => {
    const p = pendingPostings(await loadPostingData());
    expect(p.exceptions).toHaveLength(1);
    expect(p.exceptions[0]).toEqual({
      sourceType: "till-close",
      sourceId: "ses-seed-13",
      label: "Till close ses-seed-13",
      reason: expect.stringMatching(/cash is below the float/),
      href: "/selling/till-sessions/view?id=ses-seed-13",
      companyId: "co-in",
      date: "2026-12-10",
    });
  });

  it("counts 37 earlier co-in events and none for co-sg; no draft is dated before go-live", async () => {
    const data = await loadPostingData();
    const p = pendingPostings(data);
    expect(p.earlier?.["co-in"]).toBe(37);
    expect(p.earlier?.["co-sg"] ?? 0).toBe(0);
    for (const d of p.drafts) expect(d.date >= "2026-11-01").toBe(true);
  });

  it("every draft balances and source keys are unique across all drafts", async () => {
    const p = pendingPostings(await loadPostingData());
    for (const d of p.drafts) {
      const [dr, cr] = sumDrCr(d.lines);
      expect(dr, d.source.key).toBe(cr);
      expect(dr).toBeGreaterThan(0);
    }
    const keys = p.drafts.map((d) => d.source.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("empty data gives no drafts, no exceptions and nothing earlier", async () => {
    const data = await loadPostingData();
    const empty: PostingData = { ...data, landedCosts: [], receipts: [], invoices: [], notes: [], taxInvoices: [], sales: [], orders: [], creditNotes: [], creditEntries: [], pointEntries: [], returns: [], sessions: [], movements: [] };
    expect(pendingPostings(empty)).toEqual({ drafts: [], exceptions: [], earlier: {} });
  });

  it("go-live boundary: an event on the go-live day drafts, the day before is counted as earlier", async () => {
    const data = await loadPostingData();
    const base = data.receipts.find((r) => r.id === "rcp-000002")!;
    const on = { ...base, id: "rcp-edge-on", number: "GRN-EDGE-ON", receivedOn: "2026-11-01" };
    const before = { ...base, id: "rcp-edge-before", number: "GRN-EDGE-BEFORE", receivedOn: "2026-10-31" };
    const p = pendingPostings({ ...data, receipts: [...data.receipts, on, before] });
    expect(p.drafts.some((d) => d.source.key === "receipt:rcp-edge-on")).toBe(true);
    expect(p.drafts.some((d) => d.source.id === "rcp-edge-before")).toBe(false);
    expect(p.exceptions.some((e) => e.sourceId === "rcp-edge-before")).toBe(false);
    expect(p.earlier?.["co-in"]).toBe(38);
  });
});

describe("AC2 post new events: idempotence and numbering", () => {
  it("is idempotent across two runs and across a page reload (fresh modules over the same storage)", async () => {
    const first = await postNewEvents(finance);
    expect(first.posted).toBeGreaterThan(0);
    expect((await postNewEvents(finance)).posted).toBe(0);
    vi.resetModules();
    const reloaded = await import("./posting");
    const again = await reloaded.postNewEvents(finance);
    expect(again.posted).toBe(0);
    expect(reloaded.pendingPostings(await reloaded.loadPostingData()).drafts).toEqual([]);
    expect(await allJournals()).toHaveLength(first.posted);
  });

  it("stamps by = user id and at = the run time on every journal, and stores no drafts", async () => {
    await postNewEvents(finance);
    for (const j of await allJournals()) expect(j).toMatchObject({ by: "usr-farah", at: finance.at });
    expect((await draftRepo.list({})).total).toBe(0);
  });

  it("numbers each company's journals in date order, then source key", async () => {
    await postNewEvents(finance);
    const js = await allJournals();
    for (const id of BOOKS) {
      const mine = js.filter((j) => j.companyId === id).sort((a, b) => a.number.localeCompare(b.number));
      expect(mine.length).toBeGreaterThan(0);
      const order = mine.map((j) => `${j.date}|${keyOf(j)}`);
      expect(order).toEqual([...order].sort());
    }
  });

  it("gives the same number to each source whatever the input order of the drafts", async () => {
    const pending = pendingPostings(await loadPostingData());
    await postDrafts(pending, finance);
    const forward = new Map((await allJournals()).map((j) => [keyOf(j), j.number]));
    localStorage.clear();
    await postDrafts({ ...pending, drafts: [...pending.drafts].reverse() }, finance);
    const reversed = new Map((await allJournals()).map((j) => [keyOf(j), j.number]));
    expect(reversed.size).toBe(forward.size);
    expect(Object.fromEntries(reversed)).toEqual(Object.fromEntries(forward));
  });

  it("source keys are unique across all posted journals; each book's trial balance has Dr = Cr", async () => {
    await postNewEvents(finance);
    const js = await allJournals();
    const keys = js.map(keyOf);
    expect(new Set(keys).size).toBe(keys.length);
    for (const companyId of BOOKS) {
      const rows = trialBalance(js, { companyId, from: "2026-04-01", to: "2027-03-31" });
      expect(rows.length).toBeGreaterThan(0);
      const [dr, cr] = sumDrCr(rows);
      expect(dr).toBe(cr);
      for (const j of js.filter((x) => x.companyId === companyId)) {
        const [jdr, jcr] = sumDrCr(j.lines);
        expect(jdr, j.number).toBe(jcr);
      }
    }
  });
});

describe("AC2 permission: a user without money.post", () => {
  it("gets one refusal, no exceptions, and nothing is written", async () => {
    const run = await postNewEvents(designer);
    expect(run).toEqual({ posted: 0, exceptions: [], refusal: "Only finance or the founder can post." });
    expect((await journalRepo.list({})).total).toBe(0);
    expect((await draftRepo.list({})).total).toBe(0);
  });
});

describe("AC3 refusals become exceptions and do not block the rest", () => {
  it("one unbalanced draft in co-sg: the other co-sg drafts and every co-in draft post; the refused one is not stored", async () => {
    const pending = pendingPostings(await loadPostingData());
    const sg = pending.drafts.filter((d) => d.companyId === "co-sg");
    const bad = sg[0]!;
    const broken = { ...bad, lines: bad.lines.map((l, i) => (i === 0 ? { ...l, debit: l.debit + 1 } : l)) };
    const run = await postDrafts({ ...pending, drafts: pending.drafts.map((d) => (d === bad ? broken : d)) }, finance);
    expect(run.posted).toBe(pending.drafts.length - 1);
    const js = await allJournals();
    expect(js.filter((j) => j.companyId === "co-sg")).toHaveLength(sg.length - 1);
    expect(js.some((j) => keyOf(j) === bad.source.key)).toBe(false);
    expect(run.exceptions.filter((e) => e.sourceId === bad.source.id)).toHaveLength(1);
    expect(run.exceptions.find((e) => e.sourceId === bad.source.id)?.reason).toBeTruthy();
    // Not stored: the next pending list offers the original source again.
    expect(pendingPostings(await loadPostingData()).drafts.map((d) => d.source.key)).toEqual([bad.source.key]);
  });

  it("two refused drafts in one company: both are exceptions, the rest of that company posts", async () => {
    const pending = pendingPostings(await loadPostingData());
    const inn = pending.drafts.filter((d) => d.companyId === "co-in");
    const [a, b] = [inn[0]!, inn[inn.length - 1]!];
    const drafts = pending.drafts.map((d) => (d === a || d === b ? { ...d, date: "2026-05-10" } : d));
    const run = await postDrafts({ ...pending, drafts }, finance);
    expect(run.posted).toBe(pending.drafts.length - 2);
    for (const d of [a, b]) expect(run.exceptions.find((e) => e.sourceId === d.source.id)?.reason).toMatch(/co-in-2026-02 is closed/);
  });

  it("an empty batch posts 0 and keeps the pending exceptions", async () => {
    const pending: Pending = { drafts: [], exceptions: [{ sourceType: "x", sourceId: "y", label: "z", reason: "r" }] };
    expect(await postDrafts(pending, finance)).toEqual({ posted: 0, exceptions: pending.exceptions });
  });
});

describe("AC5 / ADR-057 add. 1: go-live = earlier of the earliest open period and the period of the first posted journal", () => {
  const extra = (data: PostingData) => {
    const base = data.receipts.find((r) => r.id === "rcp-000002")!;
    return [
      { ...base, id: "rcp-edge-nov", number: "GRN-EDGE-NOV", receivedOn: "2026-11-20" },
      { ...base, id: "rcp-edge-dec", number: "GRN-EDGE-DEC", receivedOn: "2026-12-12" },
    ];
  };

  it("after posting, closing November keeps go-live: a new November receipt is an exception naming co-in-2026-08, earlier unchanged, others still post", async () => {
    await postNewEvents(finance);
    const data = await loadPostingData();
    const periods = closeMonth(data.periods, "2026-11-01");
    const p = pendingPostings({ ...data, periods, receipts: [...data.receipts, ...extra(data)] });
    expect(p.drafts.some((d) => d.source.id === "rcp-edge-nov")).toBe(false);
    expect(p.exceptions.find((e) => e.sourceId === "rcp-edge-nov")).toMatchObject({ sourceType: "receipt", reason: expect.stringMatching(/co-in-2026-08 is closed/) });
    expect(p.earlier?.["co-in"]).toBe(37);
    expect(p.drafts.map((d) => d.source.key)).toEqual(["receipt:rcp-edge-dec"]);
    const run = await postDrafts(p, finance);
    expect(run.posted).toBe(1);
  });

  it("before any posting, closing November moves go-live to December: November events are opening history, not exceptions", async () => {
    const data = await loadPostingData();
    const before = pendingPostings(data);
    const novEvents = before.drafts.filter((d) => d.companyId === "co-in" && d.date < "2026-12-01").map((d) => d.source.id);
    expect(novEvents.length).toBeGreaterThan(0);
    const p = pendingPostings({ ...data, periods: closeMonth(data.periods, "2026-11-01"), receipts: [...data.receipts, ...extra(data)] });
    for (const d of p.drafts) expect(d.date >= "2026-12-01").toBe(true);
    expect(p.exceptions.filter((e) => /2026-08 is closed/.test(e.reason))).toEqual([]);
    expect(p.exceptions.some((e) => e.sourceId === "rcp-edge-nov")).toBe(false);
    expect(p.earlier?.["co-in"]).toBeGreaterThan(37);
    expect(p.drafts.some((d) => d.source.key === "receipt:rcp-edge-dec")).toBe(true);
  });

  it("an event on/after go-live in a closed period stays an exception naming the period; others still draft", async () => {
    await postNewEvents(finance);
    const data = await loadPostingData();
    const base = data.receipts.find((r) => r.id === "rcp-000002")!;
    const nov = { ...base, id: "rcp-edge-nov", number: "GRN-EDGE-NOV", receivedOn: "2026-11-20" };
    const dec = { ...base, id: "rcp-edge-dec", number: "GRN-EDGE-DEC", receivedOn: "2026-12-12" };
    const periods = closeMonth(data.periods, "2026-12-01");
    const p = pendingPostings({ ...data, periods, receipts: [...data.receipts, nov, dec] });
    expect(p.exceptions.find((e) => e.sourceId === "rcp-edge-dec")).toMatchObject({ sourceType: "receipt", reason: expect.stringMatching(/co-in-2026-09 is closed/), href: expect.stringContaining("rcp-edge-dec") });
    expect(p.drafts.map((d) => d.source.key)).toEqual(["receipt:rcp-edge-nov"]);
  });

  it("a book with no open period has no go-live: nothing is counted earlier, events become exceptions", async () => {
    const data = await loadPostingData();
    const periods = data.periods.map((p) => (p.companyId === "co-sg" ? { ...p, status: "closed" as const } : p));
    const p = pendingPostings({ ...data, periods });
    expect(p.drafts.some((d) => d.companyId === "co-sg")).toBe(false);
    expect(p.earlier?.["co-sg"] ?? 0).toBe(0);
    expect(p.exceptions.filter((e) => /closed/.test(e.reason)).length).toBeGreaterThan(0);
  });
});

describe("AC1 credit-note linking", () => {
  it("credit issued plus points restored on the note's day gives one balanced draft with 2400 and 2410", async () => {
    const data = await loadPostingData();
    const ret = data.returns.find((r) => r.creditNoteId === "cn-seed-01")!;
    const note = data.creditNotes.find((n) => n.id === "cn-seed-01")!;
    const points = 50;
    const pointRupees = points * LOYALTY_RULES.pointValue;
    const creditEntries = data.creditEntries.map((e) => (e.kind === "issue" && e.ref === ret.id ? { ...e, amount: e.amount - pointRupees } : e));
    const pointEntries = [...data.pointEntries, { id: "pt-edge", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", at: note.date, customerId: ret.customerId, kind: "restore" as const, points, ref: ret.orderNumber }];
    const p = pendingPostings({ ...data, creditEntries, pointEntries });
    const d = p.drafts.find((x) => x.source.key === "credit-note:cn-seed-01")!;
    expect(d).toBeDefined();
    const [dr, cr] = sumDrCr(d.lines);
    expect(dr).toBe(cr);
    expect(d.lines.find((l) => l.account === "2410")?.credit).toBe(pointRupees * 100);
    expect(d.lines.find((l) => l.account === "2400")?.credit).toBeGreaterThan(0);
    expect(p.exceptions.some((e) => e.sourceId === "cn-seed-01")).toBe(false);
    // The return's credit issue posts through the note, never as a separate credit issue.
    expect(p.drafts.some((x) => x.source.type === "credit-issue" && x.source.id === ret.id)).toBe(false);
  });

  it("a restore on another day is not linked, so the note does not balance and is an exception", async () => {
    const data = await loadPostingData();
    const ret = data.returns.find((r) => r.creditNoteId === "cn-seed-01")!;
    const creditEntries = data.creditEntries.map((e) => (e.kind === "issue" && e.ref === ret.id ? { ...e, amount: e.amount - 50 * LOYALTY_RULES.pointValue } : e));
    const pointEntries = [...data.pointEntries, { id: "pt-edge", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", at: "2026-12-04", customerId: ret.customerId, kind: "restore" as const, points: 50, ref: ret.orderNumber }];
    const p = pendingPostings({ ...data, creditEntries, pointEntries });
    expect(p.drafts.some((x) => x.source.key === "credit-note:cn-seed-01")).toBe(false);
    expect(p.exceptions.some((e) => e.sourceType === "credit-note" && e.sourceId === "cn-seed-01")).toBe(true);
  });
});

describe("AC1 customs transfers co-sg to co-in: keys per SKU", () => {
  const mv = (id: string, skuId: string, ownerId: string, qty: number): Movement => ({
    id, at: "2026-12-05T06:00:00.000Z", skuId, locationId: "loc-bhiwandi", state: "ready", ownerId, qty, kind: "owner-change",
    refType: "customs", refId: "cus-edge-1", reason: "Customs", by: "Seed", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  } as Movement);
  const pair = (skuId: string, n: number) => [mv(`mv-o-${n}`, skuId, "co-sg", -5), mv(`mv-i-${n}`, skuId, "co-in", 5)];
  const skus = ["sku-pace-tee-ember-s", "sku-pace-tee-ember-m"];

  it("two SKUs under one reference give two drafts in each book, keyed by SKU, balanced; posted once", async () => {
    const data = await loadPostingData();
    const withMv = { ...data, movements: [...data.movements, ...pair(skus[0]!, 1), ...pair(skus[1]!, 2)] };
    const p = pendingPostings(withMv);
    // S6.19: the seed adds its own owner change (cus-000001); look only at this test's reference.
    const customs = p.drafts.filter((d) => d.source.type.startsWith("customs-transfer") && d.source.id === "cus-edge-1");
    expect(p.exceptions.filter((e) => e.sourceType === "customs-transfer")).toEqual([]);
    expect(customs.map((d) => `${d.companyId} ${d.source.key}`).sort()).toEqual([
      "co-in customs-transfer-in:cus-edge-1:sku-pace-tee-ember-m",
      "co-in customs-transfer-in:cus-edge-1:sku-pace-tee-ember-s",
      "co-sg customs-transfer:cus-edge-1:sku-pace-tee-ember-m",
      "co-sg customs-transfer:cus-edge-1:sku-pace-tee-ember-s",
    ]);
    for (const d of customs) {
      const [dr, cr] = sumDrCr(d.lines);
      expect(dr).toBe(cr);
    }
    await postDrafts(p, finance);
    const after = pendingPostings({ ...withMv, journals: await allJournals() });
    expect(after.drafts.filter((d) => d.source.type.startsWith("customs-transfer"))).toEqual([]);
    expect(after.exceptions.map((e) => e.sourceId)).toEqual(["ses-seed-13"]);
  });

  it("an out row with no matching in row (qty differs) drafts nothing for that SKU", async () => {
    const data = await loadPostingData();
    const p = pendingPostings({ ...data, movements: [...data.movements, mv("mv-o-9", skus[0]!, "co-sg", -5), mv("mv-i-9", skus[0]!, "co-in", 4)] });
    expect(p.drafts.some((d) => d.source.type.startsWith("customs-transfer") && d.source.id === "cus-edge-1")).toBe(false);
    // The seeded owner change (S6.19) still drafts once per book.
    expect(p.drafts.filter((d) => d.source.type.startsWith("customs-transfer")).map((d) => `${d.companyId} ${d.source.key}`).sort()).toEqual([
      "co-in customs-transfer-in:cus-000001:mat-twl-sage",
      "co-sg customs-transfer:cus-000001:mat-twl-sage",
    ]);
  });
});

describe("AC4 overview numbers", () => {
  it("bookFigures on seed: pending per book, open periods, runs 0, nothing posted yet", async () => {
    const data = await loadPostingData();
    const p = pendingPostings(data);
    for (const id of BOOKS) {
      const f = bookFigures(data, p, id, "2026-12-14");
      expect(f).toMatchObject({ companyId: id, pending: p.drafts.filter((d) => d.companyId === id).length, openPeriods: 5, runsAwaitingApproval: 0, lastPostedAt: undefined });
    }
    expect(bookFigures(data, p, "co-sg", "2026-12-14").pending).toBe(14); // S6.19: + the seeded customs transfer cus-000001; E31.9: + landed-cost:lc-000001:co-sg
  });

  it("due this week includes today and today + 7 and not today + 8; overdue is strictly before today", async () => {
    const data = await loadPostingData();
    const p = pendingPostings(data);
    // co-in approved, unpaid: inv-000004 due 2026-12-31, inv-000005 due 2027-01-14.
    expect(bookFigures(data, p, "co-in", "2026-12-31")).toMatchObject({ dueThisWeek: 1, overdue: 0 });
    expect(bookFigures(data, p, "co-in", "2027-01-01")).toMatchObject({ dueThisWeek: 0, overdue: 1 });
    expect(bookFigures(data, p, "co-in", "2027-01-07")).toMatchObject({ dueThisWeek: 1, overdue: 1 });
    expect(bookFigures(data, p, "co-in", "2027-01-06")).toMatchObject({ dueThisWeek: 0, overdue: 1 });
    expect(bookFigures(data, p, "co-in", "2026-12-14")).toMatchObject({ dueThisWeek: 0, overdue: 0 });
    // Paid invoices are never due.
    expect(bookFigures(data, p, "co-sg", "2027-01-13")).toMatchObject({ dueThisWeek: 0, overdue: 0 });
  });

  it("after posting, last posted is the run time and pending drops to 0", async () => {
    await postNewEvents(finance);
    const data = await loadPostingData();
    const p = pendingPostings(data);
    for (const id of BOOKS) expect(bookFigures(data, p, id, "2026-12-14")).toMatchObject({ pending: 0, lastPostedAt: finance.at });
  });

  it("renders the earlier-events line for India only and the till exception linked to its session", async () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(
      <AppProviders>
        <MoneyOverview />
      </AppProviders>,
    );
    const india = await screen.findByRole("region", { name: "ENZI India book" });
    expect(within(india).getByText(/37 earlier events before the ledger start/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "ENZI Singapore book" })).queryByText(/earlier events/)).toBeNull();
    const ex = screen.getByRole("region", { name: "Exceptions" });
    expect(within(ex).getByRole("link", { name: "Till close ses-seed-13" })).toHaveAttribute("href", "/selling/till-sessions/view?id=ses-seed-13");
    expect(within(ex).getByText(/cash is below the float/)).toBeInTheDocument();
  }, 30_000);

  it("a user without money.post sees the button disabled", async () => {
    localStorage.setItem(SESSION_KEY, "usr-kabir");
    render(
      <AppProviders>
        <MoneyOverview />
      </AppProviders>,
    );
    await screen.findByRole("region", { name: "ENZI India book" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Post new events" })).toBeDisabled());
    expect(screen.getByText("Only finance or the founder can post.")).toBeInTheDocument();
  }, 30_000);
});

describe("Exceptions table", () => {
  it("shows the empty text when nothing is waiting", () => {
    render(<Exceptions exceptions={[]} />);
    expect(screen.getByText("Nothing is waiting: every event can post.")).toBeInTheDocument();
  });

  it("an exception without href is plain text, not a link", () => {
    render(<Exceptions exceptions={[{ sourceType: "cogs", sourceId: "x", label: "COGS x", reason: "No cost." }]} />);
    expect(screen.getByText("COGS x")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("S6.24 runs awaiting approval", () => {
  it("counts only draft runs of that book", async () => {
    const data = await loadPostingData();
    const p = pendingPostings(data);
    const runs = [
      { companyId: "co-sg", status: "draft" },
      { companyId: "co-sg", status: "approved" },
      { companyId: "co-in", status: "draft" },
      { companyId: "co-sg", status: "draft" },
    ] as const;
    expect(bookFigures(data, p, "co-sg", "2026-12-14", runs).runsAwaitingApproval).toBe(2);
    expect(bookFigures(data, p, "co-in", "2026-12-14", runs).runsAwaitingApproval).toBe(1);
  });
});

// S6.24 round 2 edges (AC a): "Runs awaiting approval" is the count of draft runs of each book.
describe("S6.24 runs awaiting approval edges", () => {
  const figures = async (runs?: readonly { companyId: string; status: string }[]) => {
    const data = await loadPostingData();
    const p = pendingPostings(data);
    return (id: string) => bookFigures(data, p, id, "2026-12-15", runs as never).runsAwaitingApproval;
  };

  it("no runs given, or an empty list, is 0 for both books", async () => {
    const none = await figures();
    const empty = await figures([]);
    for (const id of BOOKS) {
      expect(none(id)).toBe(0);
      expect(empty(id)).toBe(0);
    }
  });

  it.each(["approved", "file-generated", "paid", "cancelled"])("a %s run is not awaiting approval", async (status) => {
    const f = await figures([{ companyId: "co-sg", status }]);
    expect(f("co-sg")).toBe(0);
  });

  it("a run of another company (co-x) counts for neither book", async () => {
    const f = await figures([{ companyId: "co-x", status: "draft" }]);
    for (const id of BOOKS) expect(f(id)).toBe(0);
  });

  it("the screen: the seed's paid runs show 0; a run made by finance shows 1 in Singapore; once approved it is 0 again", async () => {
    const { approveRunNow, createRun } = await import("./payment-runs/data");
    const show = async () => {
      localStorage.setItem(SESSION_KEY, "usr-farah");
      const view = render(
        <AppProviders>
          <MoneyOverview />
        </AppProviders>,
      );
      const sg = await screen.findByRole("region", { name: "ENZI Singapore book" });
      const india = screen.getByRole("region", { name: "ENZI India book" });
      const count = (r: HTMLElement) => within(r).getByText("Runs awaiting approval").parentElement!.textContent;
      const out = [count(sg), count(india)];
      view.unmount();
      return out;
    };
    expect(await show()).toEqual(["Runs awaiting approval0", "Runs awaiting approval0"]);
    const made = await createRun({ companyId: "co-sg", currency: "INR", payDate: "2026-12-15", items: [{ supplierId: "sup-packcraft", invoiceIds: ["inv-000004"], creditNoteIds: [] }] }, finance);
    expect(made.ok).toBe(true);
    expect(await show()).toEqual(["Runs awaiting approval1", "Runs awaiting approval0"]);
    const founder: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: "2026-12-14T10:00:00.000Z" };
    expect(await approveRunNow(made.ok ? made.id : "", founder)).toEqual({ ok: true });
    expect(await show()).toEqual(["Runs awaiting approval0", "Runs awaiting approval0"]);
  }, 60_000);
});
