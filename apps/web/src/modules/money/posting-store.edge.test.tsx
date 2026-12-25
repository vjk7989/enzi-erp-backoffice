import type { ChartAccount } from "@enzi/domain/finance/books";
import { sourceKey, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { locationRepo } from "../buying/masters";
import { accountRepo } from "./chart/data";
import { postJournals } from "./data";
import { loadPostingData, pendingPostings, type PostingData } from "./posting";

beforeEach(() => localStorage.clear());

type Pending = ReturnType<typeof pendingPostings>;
type Draft = Pending["drafts"][number];

const TAGGED = ["pos-invoice", "till-close", "credit-note", "cogs", "cogs-return"] as const;
const UNTAGGED = ["web-invoice", "web-payment", "credit-issue", "points", "receipt", "supplier-invoice", "debit-note", "customs-transfer", "customs-transfer-in", "capitalisation", "landed-cost"] as const;

const of = (p: Pending, type: string) => p.drafts.filter((d) => d.source.type === type);
const one = (p: Pending, type: string, id: string): Draft => {
  const d = p.drafts.find((x) => x.source.type === type && x.source.id === id);
  if (!d) throw new Error(`no ${type} draft ${id}; exceptions: ${JSON.stringify(p.exceptions.filter((e) => e.sourceId === id))}`);
  return d;
};
const tagsOf = (ds: readonly Draft[]) => ds.flatMap((d) => d.lines.flatMap((l) => (l.locationId ? [l.locationId] : [])));
const typeOf = (data: PostingData, code: string) => data.chart!.find((c) => c.code === code)?.type;
const isPnl = (data: PostingData, code: string) => ["income", "expense"].includes(typeOf(data, code) ?? "");
const strip = (ds: readonly Draft[]) => ds.map((d) => ({ ...d, lines: d.lines.map(({ locationId: _l, ...rest }) => rest) }));

/** The seed with every tagged kind present: a till close with a cash difference, a credit note on a store return, a COGS return at a store. */
async function richData(): Promise<PostingData> {
  const data = await loadPostingData();
  const sessions = data.sessions.map((s) => (s.id === "ses-seed-01" && s.counted ? { ...s, counted: { ...s.counted, cash: s.counted.cash + 100 } } : s));
  const returns = data.returns.map((r) => (r.id === "ret-seed-01" ? { ...r, locationId: "loc-store-khan" } : r));
  const movements = data.movements.map((m) => (m.id === "mv-ret-0001" ? { ...m, locationId: "loc-store-indira" } : m));
  return { ...data, sessions, returns, movements };
}

describe("R8: each tagged kind gets exactly its store", () => {
  it("POS invoice: every income line carries the sale's store", async () => {
    const data = await loadPostingData();
    const p = pendingPostings(data);
    const drafts = of(p, "pos-invoice");
    expect(drafts.length).toBeGreaterThan(0);
    for (const d of drafts) {
      const invoice = data.taxInvoices.find((t) => t.id === d.source.id)!;
      const store = data.sales.find((s) => s.number === invoice.refId)!.storeId;
      const pnl = d.lines.filter((l) => isPnl(data, l.account));
      expect(pnl.length).toBeGreaterThan(0);
      for (const l of pnl) expect(l.locationId).toBe(store);
    }
  });

  it("till close: the cash over/short line carries the session's store", async () => {
    const data = await richData();
    const d = one(pendingPostings(data), "till-close", "ses-seed-01");
    expect(d.lines.find((l) => l.account === "6200")).toMatchObject({ locationId: "loc-store-bandra" });
  });

  it("credit note on a store return carries the return's location", async () => {
    const data = await richData();
    const d = one(pendingPostings(data), "credit-note", "cn-seed-01");
    expect(d.lines.find((l) => l.account === "4050")).toMatchObject({ locationId: "loc-store-khan" });
  });

  it("credit note on a warehouse return is untagged", async () => {
    const data = await loadPostingData();
    expect(tagsOf(of(pendingPostings(data), "credit-note"))).toEqual([]);
  });

  it("COGS for a pos-sale carries the movement's store", async () => {
    const data = await loadPostingData();
    const p = pendingPostings(data);
    const pos = data.movements.filter((m) => m.kind === "sale" && m.refType === "pos-sale");
    expect(pos.length).toBeGreaterThan(0);
    for (const m of pos) {
      const d = one(p, "cogs", m.refId!);
      expect(d.lines.find((l) => l.account === "5000")).toMatchObject({ locationId: m.locationId });
    }
  });

  it("COGS for a web order is untagged, even when shipped from a store location", async () => {
    const data = await loadPostingData();
    const movements = data.movements.map((m) => (m.kind === "sale" && m.refType === "sales-order" ? { ...m, locationId: "loc-store-bandra" } : m));
    const p = pendingPostings({ ...data, movements });
    const web = new Set(data.movements.filter((m) => m.refType === "sales-order" && m.kind === "sale").map((m) => m.refId));
    const drafts = of(p, "cogs").filter((d) => web.has(d.source.id));
    expect(drafts.length).toBeGreaterThan(0);
    expect(tagsOf(drafts)).toEqual([]);
  });

  it("COGS return for a customer-return at a store carries that store", async () => {
    const data = await richData();
    const d = one(pendingPostings(data), "cogs-return", "ret-seed-01");
    expect(d.lines.find((l) => l.account === "5000")).toMatchObject({ locationId: "loc-store-indira" });
  });

  it("every untagged kind has no locationId on any line", async () => {
    const data = await richData();
    const p = pendingPostings(data);
    for (const type of UNTAGGED) expect({ type, tags: tagsOf(of(p, type)) }).toEqual({ type, tags: [] });
    const seen = new Set(p.drafts.map((d) => d.source.type));
    for (const type of seen) expect([...TAGGED, ...UNTAGGED]).toContain(type);
  });
});

describe("D2: only income and expense lines are tagged", () => {
  it("cash, receivable, inventory and tax lines stay untagged in every tagged draft", async () => {
    const data = await richData();
    const p = pendingPostings(data);
    let tagged = 0;
    for (const type of TAGGED)
      for (const d of of(p, type))
        for (const l of d.lines) {
          if (isPnl(data, l.account)) continue;
          expect({ type, account: l.account, locationId: l.locationId }).toEqual({ type, account: l.account, locationId: undefined });
          tagged++;
        }
    expect(tagged).toBeGreaterThan(0);
    for (const type of TAGGED) expect(tagsOf(of(p, type)).length).toBeGreaterThan(0);
  });
});

describe("COGS with mixed movements", () => {
  it("a pos-sale whose movements sit at two locations is untagged", async () => {
    const data = await loadPostingData();
    const first = data.movements.find((m) => m.id === "mv-pos-0001")!;
    const movements = [...data.movements, { ...first, id: "mv-edge-2", locationId: "loc-store-khan" }];
    const d = one(pendingPostings({ ...data, movements }), "cogs", first.refId!);
    expect(d.lines.every((l) => l.locationId === undefined)).toBe(true);
  });

  it("a pos-sale mixed with another refType is untagged", async () => {
    const data = await loadPostingData();
    const first = data.movements.find((m) => m.id === "mv-pos-0001")!;
    const movements = [...data.movements, { ...first, id: "mv-edge-3", refType: "sales-order" as const }];
    const d = one(pendingPostings({ ...data, movements }), "cogs", first.refId!);
    expect(d.lines.every((l) => l.locationId === undefined)).toBe(true);
  });

  it("two movements of one pos-sale at the same store stay tagged", async () => {
    const data = await loadPostingData();
    const first = data.movements.find((m) => m.id === "mv-pos-0001")!;
    const movements = [...data.movements, { ...first, id: "mv-edge-4" }];
    const d = one(pendingPostings({ ...data, movements }), "cogs", first.refId!);
    expect(d.lines.find((l) => l.account === "5000")).toMatchObject({ locationId: "loc-store-bandra" });
  });
});

describe("locations that are not active stores", () => {
  it("a retired (inactive) store is untagged; other stores keep their tags", async () => {
    const data = await richData();
    const locations = data.locations!.map((l) => (l.id === "loc-store-bandra" ? { ...l, status: "inactive" as const } : l));
    const tags = tagsOf(pendingPostings({ ...data, locations }).drafts);
    expect(tags).not.toContain("loc-store-bandra");
    expect(tags).toContain("loc-store-khan");
  });

  it("a POS sale and a till session at a warehouse are untagged", async () => {
    const data = await richData();
    const sales = data.sales.map((s) => ({ ...s, storeId: "loc-bhiwandi" }));
    const sessions = data.sessions.map((s) => ({ ...s, storeId: "loc-bhiwandi" }));
    const p = pendingPostings({ ...data, sales, sessions });
    expect(tagsOf(of(p, "pos-invoice"))).toEqual([]);
    expect(tagsOf(of(p, "till-close"))).toEqual([]);
  });

  it("an unknown location id is untagged and raises no exception", async () => {
    const data = await loadPostingData();
    const sales = data.sales.map((s) => ({ ...s, storeId: "loc-nowhere" }));
    const base = pendingPostings(data);
    const p = pendingPostings({ ...data, sales });
    expect(tagsOf(of(p, "pos-invoice"))).toEqual([]);
    expect(p.exceptions).toEqual(base.exceptions);
  });
});

describe("runner validates on the live chart", () => {
  it("the seed live chart (with founder accounts and headings) adds no exception over the starter chart", async () => {
    const data = await loadPostingData();
    expect(data.chart!.some((c) => c.code === "6310" && c.parentCode === "6300")).toBe(true);
    const live = pendingPostings(data);
    const starter = pendingPostings({ ...data, chart: undefined });
    expect(live.exceptions).toEqual(starter.exceptions);
    expect(strip(live.drafts)).toEqual(strip(starter.drafts));
  });

  it("an account retired in the chart refuses the source, naming the account", async () => {
    const data = await loadPostingData();
    const chart = data.chart!.map((c): ChartAccount => (c.code === "4000" ? { ...c, status: "retired" } : c));
    const p = pendingPostings({ ...data, chart });
    expect(of(p, "pos-invoice")).toEqual([]);
    const ex = p.exceptions.filter((e) => e.sourceType === "pos-invoice");
    expect(ex.length).toBeGreaterThan(0);
    for (const e of ex) expect(e.reason).toMatch(/Line \d: 4000 Sales store is retired\./);
  });

  it("an account that became a heading refuses the source", async () => {
    const data = await loadPostingData();
    const four = data.chart!.find((c) => c.code === "4000")!;
    const chart = [...data.chart!, { ...four, code: "4001", name: "Sales Bandra", parentCode: "4000" }];
    const p = pendingPostings({ ...data, chart });
    expect(of(p, "pos-invoice")).toEqual([]);
    expect(p.exceptions.find((e) => e.sourceType === "pos-invoice")!.reason).toMatch(/4000 Sales store is a heading; post to one of its accounts\./);
  });
});

describe("without locations", () => {
  it("nothing is tagged and store ids are not checked", async () => {
    const data = await richData();
    const p = pendingPostings({ ...data, locations: undefined });
    expect(tagsOf(p.drafts)).toEqual([]);
    expect(p.exceptions.some((e) => /is not a store/.test(e.reason))).toBe(false);
  });

  it("an empty location list tags nothing and refuses nothing extra", async () => {
    const data = await richData();
    const none = pendingPostings({ ...data, locations: undefined });
    const empty = pendingPostings({ ...data, locations: [] });
    expect(tagsOf(empty.drafts)).toEqual([]);
    expect(empty.drafts).toEqual(none.drafts);
    expect(empty.exceptions).toEqual(none.exceptions);
  });

  it("draft count, order, line counts and amounts are identical with and without locations", async () => {
    const data = await richData();
    const withLoc = pendingPostings(data);
    const without = pendingPostings({ ...data, locations: undefined });
    expect(withLoc.drafts.length).toBe(without.drafts.length);
    expect(withLoc.drafts.map((d) => d.source.key)).toEqual(without.drafts.map((d) => d.source.key));
    expect(withLoc.drafts.map((d) => d.lines.length)).toEqual(without.drafts.map((d) => d.lines.length));
    expect(strip(withLoc.drafts)).toEqual(strip(without.drafts));
    expect(withLoc.exceptions).toEqual(without.exceptions);
  });
});

describe("manual posting (postJournals) on the live chart and store ids", () => {
  const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
  const jl = (account: string, debit: number, credit: number, locationId?: string) => ({ account, debit, credit, ...(locationId ? { locationId } : {}) });
  const draft = (lines: NewJournal["lines"], over: Partial<NewJournal> = {}): NewJournal => ({
    companyId: "co-in",
    date: "2026-11-10",
    source: "manual",
    memo: "edge",
    lines,
    by: "usr-farah",
    at: "2026-12-14T10:00:00.000Z",
    ...over,
  });
  const errorOf = (r: Awaited<ReturnType<typeof postJournals>>) => (r.ok ? undefined : r.refusals.map((x) => x.error));

  it("accepts a founder account with a store, and keeps the store on the line", async () => {
    const r = await postJournals([draft([jl("6310", 5000, 0, "loc-store-bandra"), jl("1100", 0, 5000)])], finance);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.posted[0]!.lines[0]).toMatchObject({ account: "6310", locationId: "loc-store-bandra" });
  });

  it("refuses a heading account", async () => {
    const r = await postJournals([draft([jl("6300", 5000, 0), jl("1100", 0, 5000)])], finance);
    expect(errorOf(r)).toEqual(["Line 1: 6300 Store running costs is a heading; post to one of its accounts."]);
  });

  it("refuses a warehouse, an unknown id and an inactive store as the store", async () => {
    for (const loc of ["loc-bhiwandi", "loc-nowhere"]) {
      const r = await postJournals([draft([jl("6310", 5000, 0, loc), jl("1100", 0, 5000)])], finance);
      expect(errorOf(r)).toEqual([`Line 1: store ${loc} is not a store.`]);
    }
    await locationRepo.update("loc-store-bandra", { status: "inactive" });
    const r = await postJournals([draft([jl("6310", 5000, 0, "loc-store-bandra"), jl("1100", 0, 5000)])], finance);
    expect(errorOf(r)).toEqual(["Line 1: store loc-store-bandra is not a store."]);
  });

  it("two bad lines give one refusal naming both", async () => {
    const r = await postJournals([draft([jl("6300", 5000, 0), jl("1100", 0, 5000, "loc-nowhere")])], finance);
    const errors = errorOf(r)!;
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/Line 1: 6300 .* is a heading/);
    expect(errors[0]).toMatch(/Line 2: store loc-nowhere is not a store\./);
  });

  it("refuses an account missing from the live chart", async () => {
    const r = await postJournals([draft([jl("6999", 5000, 0), jl("1100", 0, 5000)])], finance);
    expect(errorOf(r)).toEqual(["Line 1: account 6999 is not in the chart."]);
  });

  it("refuses a retired founder account, except on a reversal", async () => {
    const first = await postJournals([draft([jl("6310", 5000, 0, "loc-store-bandra"), jl("1100", 0, 5000)])], finance);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    await accountRepo.update("acc-6310", { status: "retired" });
    const again = await postJournals([draft([jl("6310", 100, 0), jl("1100", 0, 100)])], finance);
    expect(errorOf(again)).toEqual(["Line 1: 6310 Store rent is retired."]);
    const original = first.posted[0]!;
    const reversal = draft([jl("1100", 5000, 0), jl("6310", 0, 5000, "loc-store-bandra")], { reversalOf: original.number, memo: "reverse" });
    expect(await postJournals([reversal], finance)).toMatchObject({ ok: true });
  });

  it("a system-coded draft from the runner still posts (source key)", async () => {
    const r = await postJournals([draft([jl("1310", 100, 0), jl("2100", 0, 100)], { source: { type: "grn", id: "g-edge", key: sourceKey("grn", "g-edge") } })], finance);
    expect(r.ok).toBe(true);
  });
});
