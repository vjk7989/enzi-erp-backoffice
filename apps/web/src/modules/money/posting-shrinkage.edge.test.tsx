import { sourceKey, trialBalance } from "@enzi/domain/finance/journal";
import { profitAndLoss, storePnl } from "@enzi/domain/finance/statements";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { Movement } from "@enzi/domain/stock/ledger";

import accountsSeed from "@/src/data/seed/money/accounts.json";
import { loadPostingData, pendingPostings, postDrafts, type PostingData } from "./posting";

// E9.1 edges in the posting runner (epic e9 §2.1 R2.2-R2.6, §6 E9.1 AC 3-6). Seed facts used: go-live 2026-11-01 in both books,
// loc-store-bandra / loc-store-khan are stores, loc-bhiwandi a warehouse, loc-lanka a factory; mat-twl-sage has a co-in and a co-sg cost.
beforeEach(() => localStorage.clear());

type Pending = ReturnType<typeof pendingPostings>;
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const EMBER = "sku-shift-hoodie-ember-s";
const DRIFT = "sku-drift-crew-stone-s";
const SAGE = "mat-twl-sage";

let n = 0;
/** An adjustment row built from a seed POS sale movement (owner co-in, a SKU with a cost), at noon IST on 2026-12-10. */
const adj = (data: PostingData, o: Partial<Movement>): Movement => {
  const sale = data.movements.find((m) => m.id === "mv-pos-0002")!;
  return { ...sale, id: `mv-e91-${++n}`, kind: "adjustment", refType: "adjustment", refId: "adj-e1", qty: -1, at: "2026-12-10T12:00:00+05:30", ...o };
};
const cnt = (data: PostingData, o: Partial<Movement>): Movement => adj(data, { kind: "count-correction", refType: "count", refId: "cnt-e1", ...o });
const run = (data: PostingData, extra: readonly Movement[], o: Partial<PostingData> = {}): Pending => pendingPostings({ ...data, ...o, movements: [...data.movements, ...extra] });
const mine = (p: Pending, id: string) => p.drafts.filter((d) => d.source.id === id);
const excOf = (p: Pending, id: string) => p.exceptions.filter((e) => e.sourceId === id);
/** The one-unit cost of a SKU, read from the seed COGS draft of a one-unit POS sale. */
const unit = (p: Pending, refId: string) => p.drafts.find((d) => d.source.type === "cogs" && d.source.id === refId)!.lines[0]!.debit;

describe("R2.3 net value in the runner (AC 3)", () => {
  it("a net of exactly 0 gives no draft and no exception", async () => {
    const data = await loadPostingData();
    const p = run(data, [cnt(data, { skuId: EMBER, qty: 1 }), cnt(data, { skuId: EMBER, qty: -1 })]);
    expect(mine(p, "cnt-e1")).toEqual([]);
    expect(excOf(p, "cnt-e1")).toEqual([]);
    expect(p.exceptions).toEqual(pendingPostings(data).exceptions);
  });

  it("a gain and a loss across SKUs net to one loss journal tagged with the store", async () => {
    const data = await loadPostingData();
    const base = pendingPostings(data);
    const ember = unit(base, "BD-R-0002");
    const drift = unit(base, "BD-R-0001");
    expect(ember).toBeGreaterThan(0);
    const p = run(data, [cnt(data, { skuId: EMBER, qty: 1 }), cnt(data, { skuId: DRIFT, qty: -2 })]);
    const ds = mine(p, "cnt-e1");
    expect(ds).toHaveLength(1);
    const v = 2 * drift - ember;
    expect(ds[0]!).toMatchObject({ companyId: "co-in", date: "2026-12-10", memo: "Stock count cnt-e1", source: { type: "stock-count", key: sourceKey("stock-count", "cnt-e1", "co-in") } });
    expect(ds[0]!.lines).toEqual([
      { account: "5300", debit: v, credit: 0, locationId: "loc-store-bandra" },
      { account: "1300", debit: 0, credit: v },
    ]);
  });

  it("a gain at a store puts the store on the 5300 credit line", async () => {
    const data = await loadPostingData();
    const [d] = mine(run(data, [adj(data, { qty: 2 })]), "adj-e1");
    expect(d!.lines[0]).toMatchObject({ account: "1300", credit: 0 });
    expect(d!.lines[0]!.locationId).toBeUndefined();
    expect(d!.lines[1]).toMatchObject({ account: "5300", debit: 0, locationId: "loc-store-bandra" });
  });
});

describe("R2.2 two owners on one count (AC 3, worked example co-sg)", () => {
  it("gives two journals, each in its own book at its own cost; the SG one is in SGD", async () => {
    const data = await loadPostingData();
    const rows = [cnt(data, { skuId: SAGE, locationId: "loc-lanka" }), cnt(data, { skuId: SAGE, locationId: "loc-lanka", ownerId: "co-sg" })];
    const ds = mine(run(data, rows), "cnt-e1");
    expect(ds.map((d) => d.source.key).sort()).toEqual([sourceKey("stock-count", "cnt-e1", "co-in"), sourceKey("stock-count", "cnt-e1", "co-sg")]);
    const sg = ds.find((d) => d.companyId === "co-sg")!;
    const inr = ds.find((d) => d.companyId === "co-in")!;
    expect(data.books.find((b) => b.companyId === sg.companyId)!.currency).toBe("SGD");
    // S$5.62 a metre in the SG book (E31.9, was 5.05: LC-000001 freight is now in cost, (505400 + 56280) / 1000 = 561.68); the India book carries its own INR cost after the customs transfer.
    expect(sg.lines).toEqual([{ account: "5300", debit: 562, credit: 0 }, { account: "1300", debit: 0, credit: 562 }]);
    expect(inr.lines[0]!.debit).not.toBe(562);
    expect(inr.lines[0]).toMatchObject({ account: "5300", credit: 0 });
  });
});

describe("R2.4 no cost becomes an exception (AC 3)", () => {
  it("an adjustment gives the exact sentence and links to the adjustment", async () => {
    const data = await loadPostingData();
    const p = run(data, [adj(data, { refId: "adj-7", skuId: "sku-x", at: "2026-12-20T12:00:00+05:30" })]);
    expect(mine(p, "adj-7")).toEqual([]);
    expect(excOf(p, "adj-7")).toEqual([
      {
        sourceType: "stock-adjustment", sourceId: "adj-7", label: "Stock adjustment adj-7", reason: "Stock adjustment adj-7: No cost for sku-x on 2026-12-20",
        href: "/stock/adjustments/view?id=adj-7", companyId: "co-in", date: "2026-12-20",
      },
    ]);
  });

  it("a count links to the count, with its id encoded", async () => {
    const data = await loadPostingData();
    const p = run(data, [cnt(data, { refId: "CNT/9", skuId: "sku-x" })]);
    expect(excOf(p, "CNT/9")).toMatchObject([{ sourceType: "stock-count", reason: "Stock count CNT/9: No cost for sku-x on 2026-12-10", href: "/stock/counts/view?id=CNT%2F9" }]);
  });
});

describe("R2.5 store tag (AC 3)", () => {
  it("rows at two stores give no store tag", async () => {
    const data = await loadPostingData();
    const [d] = mine(run(data, [cnt(data, {}), cnt(data, { skuId: DRIFT, locationId: "loc-store-khan" })]), "cnt-e1");
    expect(d!.lines.map((l) => l.locationId)).toEqual([undefined, undefined]);
  });

  it("a count at the warehouse is untagged; the same count at a store is tagged", async () => {
    const data = await loadPostingData();
    const [wh] = mine(run(data, [cnt(data, { locationId: "loc-bhiwandi" })]), "cnt-e1");
    expect(wh!.lines.every((l) => l.locationId === undefined)).toBe(true);
    const [st] = mine(run(data, [cnt(data, { locationId: "loc-store-khan" })]), "cnt-e1");
    expect(st!.lines.find((l) => l.account === "5300")!.locationId).toBe("loc-store-khan");
    expect(st!.lines.find((l) => l.account === "1300")!.locationId).toBeUndefined();
  });
});

describe("R2.6 go-live and closed periods (AC 3)", () => {
  it("an adjustment the day before go-live is earlier; one on go-live day posts", async () => {
    const data = await loadPostingData();
    const before = pendingPostings(data).earlier?.["co-in"] ?? 0;
    const old = run(data, [adj(data, { at: "2026-10-31T12:00:00+05:30" })]);
    expect(mine(old, "adj-e1")).toEqual([]);
    expect(excOf(old, "adj-e1")).toEqual([]);
    expect(old.earlier?.["co-in"]).toBe(before + 1);
    const day = run(data, [adj(data, { at: "2026-11-01T12:00:00+05:30" })]);
    expect(mine(day, "adj-e1").map((d) => d.date)).toEqual(["2026-11-01"]);
    expect(day.earlier?.["co-in"] ?? 0).toBe(before);
  });

  it("a source in a closed period becomes an exception with the existing sentence", async () => {
    const data = await loadPostingData();
    const periods = data.periods.map((p) => (p.id === "co-in-2026-09" ? { ...p, status: "closed" as const } : p));
    const p = run(data, [adj(data, {})], { periods });
    expect(mine(p, "adj-e1")).toEqual([]);
    expect(excOf(p, "adj-e1")).toMatchObject([
      { sourceType: "stock-adjustment", label: "Stock adjustment adj-e1", reason: "co-in-2026-09 is closed; nothing can be posted on 2026-12-10.", href: "/stock/adjustments/view?id=adj-e1" },
    ]);
  });
});

describe("posting once and the P&L (AC 5, AC 6)", () => {
  it("Post now posts it once; it is not proposed again, but the other owner's half of the same adjustment still is", async () => {
    const data = await loadPostingData();
    const rows = [adj(data, { skuId: SAGE, locationId: "loc-lanka" }), adj(data, { skuId: SAGE, locationId: "loc-lanka", ownerId: "co-sg" })];
    const first = run(data, rows);
    const inDraft = mine(first, "adj-e1").find((d) => d.companyId === "co-in")!;
    expect(await postDrafts({ drafts: [inDraft], exceptions: [] }, finance)).toEqual({ posted: 1, exceptions: [] });
    const after = await loadPostingData();
    expect(after.journals.filter((j) => j.source !== "manual" && j.source.key === sourceKey("stock-adjustment", "adj-e1", "co-in"))).toHaveLength(1);
    const again = run(after, rows);
    expect(mine(again, "adj-e1").map((d) => d.companyId)).toEqual(["co-sg"]);
    expect(excOf(again, "adj-e1")).toEqual([]);
  });

  it("a posted shrinkage lands in Cost of goods sold, in the store column too", async () => {
    const data = await loadPostingData();
    const d = mine(run(data, [adj(data, { qty: -2 })]), "adj-e1")[0]!;
    const v = d.lines[0]!.debit;
    expect(await postDrafts({ drafts: [d], exceptions: [] }, finance)).toMatchObject({ posted: 1 });
    const after = await loadPostingData();
    const js = after.journals.filter((j) => j.source !== "manual" && j.source.type === "stock-adjustment");
    const range = { companyId: "co-in", from: "2026-12-01", to: "2026-12-31" };
    const pnl = profitAndLoss(trialBalance(js, range, after.chart), after.chart);
    expect(pnl).toMatchObject({ cogs: v, revenue: 0, expenses: 0, grossMargin: -v });
    const [bandra] = storePnl(js, range, ["loc-store-bandra"], after.chart);
    expect(bandra!.pnl.cogs).toBe(v);
  });
});

describe("what the runner leaves alone (AC 4)", () => {
  it("other kinds with refType adjustment or count, and crossed pairs, are ignored", async () => {
    const data = await loadPostingData();
    const extra = [
      adj(data, { kind: "state-change" }),
      adj(data, { kind: "bin-move" }),
      adj(data, { kind: "transfer-in", qty: 1 }),
      adj(data, { kind: "count-correction" }),
      cnt(data, { kind: "adjustment" }),
      cnt(data, { kind: "state-change" }),
      adj(data, { refType: undefined }),
      adj(data, { refId: undefined }),
    ];
    expect(run(data, extra)).toEqual(pendingPostings(data));
  });

  it("seed identity: the seed has no shrinkage source, no 5300 line, and the same drafts as without the new kinds", async () => {
    const data = await loadPostingData();
    expect(data.movements.some((m) => m.kind === "adjustment" || m.kind === "count-correction")).toBe(false);
    const p = pendingPostings(data);
    expect(p.drafts.some((d) => d.source.type === "stock-adjustment" || d.source.type === "stock-count")).toBe(false);
    expect(p.drafts.some((d) => d.lines.some((l) => l.account === "5300"))).toBe(false);
    expect(p.exceptions.map((e) => e.sourceType)).not.toContain("stock-adjustment");
    const old = pendingPostings({ ...data, movements: data.movements.filter((m) => m.kind !== "adjustment" && m.kind !== "count-correction") });
    expect(p).toEqual(old);
    expect(accountsSeed.find((a) => a.code === "5300")).toEqual({ id: "acc-5300", code: "5300", name: "Stock shrinkage", type: "expense", subType: "cost-of-sales", status: "active" });
  });
});
