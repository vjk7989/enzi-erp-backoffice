// E7.5 edges: Money posts conversions (R7), stock value carries their cost, WIP shows them as their own source,
// the detail links the journal (spec e7 §2.1 R7, §6 E7.5 AC 1-4; E19 WIP ruling).
import { reverseJournal } from "@enzi/domain/finance/journal";
import { conversionCostEvents } from "@enzi/domain/finance/post-conversion";
import type { CostEvent } from "@enzi/domain/finance/valuation";
import type { Conversion } from "@enzi/domain/stock/conversion";
import type { Movement } from "@enzi/domain/stock/ledger";
import { screen, waitFor } from "@testing-library/react";
import { createElement } from "react";

import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { WipPage } from "../making/wip/wip-page";
import { ConversionDetail } from "../stock/conversions/conversion-detail";
import { conversionRepo } from "../stock/conversions/data";
import { journalRepo, postJournals } from "./data";
import { costEvents, type ValuationInputs } from "./landed-costs/data";
import { loadPostingData, pendingPostings, postDrafts, type PostingData } from "./posting";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));

beforeEach(() => localStorage.clear());

const AT = "2026-12-19T20:00:00.000Z"; // 2026-12-20 01:30 in India
const BONE = "sku-pace-tee-bone-m";
const EMBER = "sku-pace-tee-ember-m";
const CAP = "sku-arch-cap-charcoal-m";
const CTX = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT } as never;

let n = 0;
const conv = (o: Partial<Conversion> = {}): Conversion => {
  n += 1;
  return {
    id: `cnv-e${n}`,
    number: "CNV-000001",
    locationId: "loc-bhiwandi",
    from: { skuId: BONE, qty: 2 },
    outputs: [{ skuId: EMBER, qty: 2 }],
    extraCost: 50,
    note: "",
    by: "Farah Khan",
    at: AT,
    createdAt: AT,
    updatedAt: AT,
    ...o,
  };
};
const withConv = (data: PostingData, ...cs: Conversion[]): PostingData => ({ ...data, conversions: cs });
const drafts = (data: PostingData) => pendingPostings(data).drafts.filter((d) => d.source.type === "stock-conversion");
const exceptions = (data: PostingData) => pendingPostings(data).exceptions.filter((e) => e.sourceType === "stock-conversion");
const linesOf = (d: { lines: readonly { account: string; debit: number; credit: number }[] }) => d.lines.map((l) => [l.account, l.debit, l.credit]);
const sides = (d: { lines: readonly { debit: number; credit: number }[] }) => [d.lines.reduce((s, l) => s + l.debit, 0), d.lines.reduce((s, l) => s + l.credit, 0)];
const store = (o: Partial<Conversion> = {}) => {
  const c = conv(o);
  return conversionRepo.create({ number: c.number, locationId: c.locationId, from: c.from, outputs: c.outputs, extraCost: c.extraCost, note: c.note, by: c.by, at: c.at });
};
const postAll = async () => postDrafts({ drafts: drafts(await loadPostingData()), exceptions: [] }, CTX);
const isTransferIn = <E extends CostEvent>(e: E): e is Extract<E, { kind: "transferIn" }> => e.kind === "transferIn";
const fact = async (label: string) => (await screen.findByText(label)).nextElementSibling as HTMLElement;

describe("R7 journal edges", () => {
  it("a one-paisa extra cost posts Dr 1300 164,001 / Cr 1300 164,000 / Cr 1330 1, balanced", async () => {
    const [d, ...rest] = drafts(withConv(await loadPostingData(), conv({ extraCost: 0.01 })));
    expect(rest).toEqual([]);
    expect(linesOf(d!)).toEqual([["1300", 164001, 0], ["1300", 0, 164000], ["1330", 0, 1]]);
    expect(sides(d!)[0]).toBe(sides(d!)[1]);
  });

  it("an awkward extra on a three-way split still balances to the paisa and the outputs carry exactly the debit", async () => {
    const data = withConv(await loadPostingData(), conv({ from: { skuId: BONE, qty: 3 }, outputs: [{ skuId: EMBER, qty: 1 }, { skuId: CAP, qty: 1 }, { skuId: BONE, qty: 1 }], extraCost: 33.33 }));
    const [d] = drafts(data);
    expect(linesOf(d!)).toEqual([["1300", 249333, 0], ["1300", 0, 246000], ["1330", 0, 3333]]);
    expect(sides(d!)[0]).toBe(sides(d!)[1]);
    const evs = conversionCostEvents(data.conversions!, [], data.styles).filter(isTransferIn);
    expect(evs).toHaveLength(3);
    expect(evs.reduce((s, e) => s + e.valueMinor, 0)).toBe(249333);
  });

  it("the R7 split example gives 167,000 with outputs 109,882 + 57,118", async () => {
    const data = withConv(await loadPostingData(), conv({ number: "CNV-000002", outputs: [{ skuId: EMBER, qty: 1 }, { skuId: CAP, qty: 1 }], extraCost: 30 }));
    expect(linesOf(drafts(data)[0]!)).toEqual([["1300", 167000, 0], ["1300", 0, 164000], ["1330", 0, 3000]]);
    expect(conversionCostEvents(data.conversions!, [], data.styles).filter(isTransferIn).map((e) => [e.skuId, e.valueMinor])).toEqual([[EMBER, 109882], [CAP, 57118]]);
  });

  it("a zero extra cost posts two lines, Dr 1300 / Cr 1300, and no 1330 line", async () => {
    const [d] = drafts(withConv(await loadPostingData(), conv({ extraCost: 0 })));
    expect(linesOf(d!)).toEqual([["1300", 164000, 0], ["1300", 0, 164000]]);
    expect(d!.lines.some((l) => l.account === "1330")).toBe(false);
  });

  it("dates the journal on the India day: 18:29:59Z is the 19th, 18:30:00Z the 20th", async () => {
    const data = await loadPostingData();
    expect(drafts(withConv(data, conv({ at: "2026-12-19T18:29:59.000Z" })))[0]!.date).toBe("2026-12-19");
    expect(drafts(withConv(data, conv({ at: "2026-12-19T18:30:00.000Z" })))[0]!.date).toBe("2026-12-20");
  });

  it("in a chain, the later conversion costs its input at the new average and the earlier journal is unchanged", async () => {
    const data = await loadPostingData();
    const a = conv({ number: "CNV-000001", at: "2026-12-19T06:00:00.000Z" });
    const b = conv({ number: "CNV-000002", at: "2026-12-19T07:00:00.000Z", from: { skuId: EMBER, qty: 2 }, outputs: [{ skuId: BONE, qty: 2 }], extraCost: 0 });
    const alone = drafts(withConv(data, a))[0]!;
    const both = drafts(withConv(data, a, b));
    expect(linesOf(both.find((d) => d.source.id === a.id)!)).toEqual(linesOf(alone));
    expect(linesOf(both.find((d) => d.source.id === b.id)!)).toEqual([["1300", 169000, 0], ["1300", 0, 169000]]);
  });
});

describe("refusals as pending exceptions", () => {
  it("an input with no cost shows the refusal sentence and links to the conversion", async () => {
    const c = conv({ from: { skuId: "sku-gone-x-m", qty: 1 } });
    const data = withConv(await loadPostingData(), c);
    expect(drafts(data)).toEqual([]);
    const [e, ...rest] = exceptions(data);
    expect(rest).toEqual([]);
    expect(e).toMatchObject({ label: "Conversion CNV-000001", reason: "Conversion CNV-000001: No cost for sku-gone-x-m on 2026-12-20", href: `/stock/conversions/view?id=${c.id}`, companyId: "co-in" });
  });

  it("an output with no known MRP shows the refusal sentence and links to the conversion", async () => {
    const c = conv({ outputs: [{ skuId: EMBER, qty: 1 }, { skuId: "sku-gone-y-m", qty: 1 }] });
    const data = withConv(await loadPostingData(), c);
    expect(drafts(data)).toEqual([]);
    expect(exceptions(data)).toEqual([expect.objectContaining({ reason: "Conversion CNV-000001: No MRP for sku-gone-y-m", href: `/stock/conversions/view?id=${c.id}` })]);
  });

  it("one refused conversion does not hide a good one", async () => {
    const bad = conv({ number: "CNV-000001", from: { skuId: "sku-gone-x-m", qty: 1 } });
    const good = conv({ number: "CNV-000002" });
    const data = withConv(await loadPostingData(), bad, good);
    expect(drafts(data).map((d) => d.source.id)).toEqual([good.id]);
    expect(exceptions(data).map((e) => e.sourceId)).toEqual([bad.id]);
  });

  it("stock value leaves an unpriced conversion out, so it never values what Money refuses", async () => {
    const data = await loadPostingData();
    const inputs = { ...data, landedCosts: [], conversions: [conv({ outputs: [{ skuId: "sku-gone-y-m", qty: 2 }] })] } as unknown as ValuationInputs;
    expect(costEvents(inputs).events.filter((e) => "conversion" in e)).toEqual([]);
  });
});

describe("posted conversions and the detail link", () => {
  it("once posted it is neither a draft nor an exception, and the detail links its journal", async () => {
    const c = await store();
    expect((await postAll()).posted).toBe(1);
    const data = await loadPostingData();
    expect(drafts(data)).toEqual([]);
    expect(exceptions(data)).toEqual([]);
    const j = (await journalRepo.list({ pageSize: 100 })).items.find((x) => x.source !== "manual" && x.source.type === "stock-conversion")!;
    renderAs(createElement(ConversionDetail, { id: c.id }), "usr-farah");
    expect(await screen.findByRole("link", { name: j.number })).toBeInTheDocument();
  });

  it("an unposted conversion's detail says it waits for Money, even when another conversion is posted", async () => {
    await store({ number: "CNV-000001" });
    await postAll();
    const other = await store({ number: "CNV-000002" });
    renderAs(createElement(ConversionDetail, { id: other.id }), "usr-farah");
    expect(await screen.findByText("Waiting for the next Money posting run.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^JE-/ })).not.toBeInTheDocument();
  });
});

describe("WIP view: conversions as their own source", () => {
  it("shows 0.00 for conversions and no difference note when there are none", async () => {
    renderAs(createElement(WipPage), "usr-farah");
    await waitFor(async () => expect(await fact("Conversions (extra cost)")).toHaveTextContent("0.00"));
    expect(screen.queryByText("The books differ until Money posts new events.")).not.toBeInTheDocument();
  });

  it("a reversed conversion journal is left out of the conversions line and the books still agree", async () => {
    await store();
    await postAll();
    const all = (await journalRepo.list({ pageSize: 100 })).items;
    const j = all.find((x) => x.source !== "manual" && x.source.type === "stock-conversion")!;
    const r = reverseJournal(j, j.date, "Farah Khan", "Wrong output", all);
    if (!r.ok) throw new Error(r.error);
    expect((await postJournals([r.patch.journal], CTX)).ok).toBe(true);
    renderAs(createElement(WipPage), "usr-farah");
    await waitFor(async () => expect(await fact("Conversions (extra cost)")).toHaveTextContent("0.00"));
    expect(screen.queryByText("The books differ until Money posts new events.")).not.toBeInTheDocument();
  });
});

describe("posting and stock value agree", () => {
  it("with no landed or customs costs, stock value's conversion events are the ones the journal debits", async () => {
    const data = withConv(await loadPostingData(), conv({ outputs: [{ skuId: EMBER, qty: 1 }, { skuId: CAP, qty: 1 }], extraCost: 30 }));
    const inputs = { ...data, landedCosts: [] } as unknown as ValuationInputs;
    const valued = costEvents(inputs).events.filter(isTransferIn).filter((e) => "conversion" in e);
    expect(valued.map((e) => [e.skuId, e.qty, e.valueMinor])).toEqual([[EMBER, 1, 109882], [CAP, 1, 57118]]);
    expect(valued.reduce((s, e) => s + e.valueMinor, 0)).toBe(drafts(data)[0]!.lines[0]!.debit);
  });
});

describe("movements: no new source, no double posting", () => {
  it("conversion movements are not picked up by the movement-group loop", async () => {
    const data = await loadPostingData();
    const c = conv();
    const seed = data.movements.find((m) => m.ownerId === "co-in")!;
    const mv = (id: string, skuId: string, qty: number): Movement => ({ ...seed, id, skuId, qty, kind: "conversion", refType: "conversion", refId: c.id, state: "ready", at: AT });
    const without = pendingPostings(withConv(data, c));
    const withMoves = pendingPostings({ ...withConv(data, c), movements: [...data.movements, mv("mv-c1", BONE, -2), mv("mv-c2", EMBER, 2)] });
    expect(withMoves.drafts.map((d) => d.source.key)).toEqual(without.drafts.map((d) => d.source.key));
    expect(withMoves.exceptions).toEqual(without.exceptions);
    expect(withMoves.drafts.filter((d) => d.source.id === c.id).map((d) => d.source.type)).toEqual(["stock-conversion"]);
  });

  it("a bundle sale and its return post per child under the existing COGS sources, one source each", async () => {
    const data = await loadPostingData();
    const sale = data.movements.find((m) => m.kind === "sale" && m.refType === "pos-sale")!;
    const out = (skuId: string, qty: number): Movement => ({ ...sale, id: `mv-s-${skuId}-${qty}`, skuId, refId: "sale-bundle", qty, at: "2026-12-19T10:00:00+05:30" });
    const back = (skuId: string): Movement => ({ ...sale, id: `mv-r-${skuId}`, kind: "sale-return", refType: "customer-return", skuId, refId: "ret-bundle", qty: 1, at: "2026-12-19T11:00:00+05:30" });
    const p = pendingPostings({ ...data, movements: [out(BONE, -1), out(EMBER, -1), out(BONE, -2), back(BONE), back(EMBER)] });
    const mine = p.drafts.filter((d) => d.source.id === "sale-bundle" || d.source.id === "ret-bundle");
    expect(mine.map((d) => [d.source.type, d.memo])).toEqual([["cogs", "COGS sale-bundle"], ["cogs-return", "COGS return ret-bundle"]]);
    expect(mine[0]!.lines[0]!.debit).toBe(4 * 82000);
    expect(sides(mine[1]!)[0]).toBe(2 * 82000);
    expect(p.exceptions.filter((e) => e.sourceId === "sale-bundle" || e.sourceId === "ret-bundle")).toEqual([]);
  });
});
