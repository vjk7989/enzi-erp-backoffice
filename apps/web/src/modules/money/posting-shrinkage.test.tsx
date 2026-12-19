import { sourceKey } from "@enzi/domain/finance/journal";
import type { Movement } from "@enzi/domain/stock/ledger";

import { loadPostingData, pendingPostings, sourceHref, type PostingData } from "./posting";

beforeEach(() => localStorage.clear());

/** A seed sale movement gives a SKU, owner and a date that have a cost. */
async function base(): Promise<{ data: PostingData; sale: Movement }> {
  const data = await loadPostingData();
  const sale = data.movements.find((m) => m.kind === "sale" && m.refType === "pos-sale")!;
  return { data, sale };
}
const adj = (sale: Movement, o: Partial<Movement>): Movement => ({ ...sale, id: `mv-x-${o.refId ?? "1"}-${o.skuId ?? ""}`, kind: "adjustment", refType: "adjustment", refId: "adj-t1", qty: -2, at: "2026-12-10T10:00:00+05:30", ...o });

describe("E9.1 stock shrinkage in the posting runner", () => {
  it("lists an adjustment source with its label, href and store tag", async () => {
    const { data, sale } = await base();
    const m = adj(sale, { locationId: "loc-store-bandra" });
    const p = pendingPostings({ ...data, movements: [...data.movements, m] });
    const d = p.drafts.find((x) => x.source.type === "stock-adjustment")!;
    expect(d.memo).toBe("Stock adjustment adj-t1");
    expect(d.lines.find((l) => l.account === "5300")).toMatchObject({ locationId: "loc-store-bandra" });
    expect(sourceHref("stock-adjustment", "adj-t1")).toBe("/stock/adjustments/view?id=adj-t1");
    expect(sourceHref("stock-count", "cnt-1")).toBe("/stock/counts/view?id=cnt-1");
  });

  it("leaves a warehouse untagged and posts a count under stock-count", async () => {
    const { data, sale } = await base();
    const m = adj(sale, { kind: "count-correction", refType: "count", refId: "cnt-t1", locationId: "loc-wh-main", qty: -1 });
    const p = pendingPostings({ ...data, movements: [...data.movements, m] });
    const d = p.drafts.find((x) => x.source.type === "stock-count")!;
    expect(d.memo).toBe("Stock count cnt-t1");
    expect(d.lines.every((l) => l.locationId === undefined)).toBe(true);
  });

  it("does not propose a posted source again", async () => {
    const { data, sale } = await base();
    const m = adj(sale, {});
    const first = pendingPostings({ ...data, movements: [...data.movements, m] }).drafts.find((x) => x.source.type === "stock-adjustment")!;
    expect(first.source.key).toBe(sourceKey("stock-adjustment", "adj-t1", sale.ownerId));
    const journals = [...data.journals, { ...first, id: "j-x", number: "JE-X", status: "posted" as const, by: "u", at: first.date } as never];
    const again = pendingPostings({ ...data, journals, movements: [...data.movements, m] });
    expect(again.drafts.some((x) => x.source.type === "stock-adjustment")).toBe(false);
  });

  it("counts a source before go-live as earlier, and a missing cost as an exception", async () => {
    const { data, sale } = await base();
    const old = adj(sale, { at: "2020-01-01T10:00:00+05:30" });
    const before = pendingPostings(data);
    const p = pendingPostings({ ...data, movements: [...data.movements, old] });
    expect(p.drafts.some((x) => x.source.type === "stock-adjustment")).toBe(false);
    expect(Object.values(p.earlier ?? {}).reduce((a, b) => a + b, 0)).toBe(Object.values(before.earlier ?? {}).reduce((a, b) => a + b, 0) + 1);
    const nocost = adj(sale, { skuId: "sku-none", refId: "adj-t2" });
    const q = pendingPostings({ ...data, movements: [...data.movements, nocost] });
    expect(q.exceptions.find((e) => e.sourceId === "adj-t2")).toMatchObject({ sourceType: "stock-adjustment", href: "/stock/adjustments/view?id=adj-t2" });
  });
});
