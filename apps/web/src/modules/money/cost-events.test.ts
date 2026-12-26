import type { Ctx } from "@enzi/domain/procurement/requisition";
import { quantityEvents } from "@enzi/domain/finance/post-stock";
import { cogs, isQuantityEvent } from "@enzi/domain/finance/valuation";

import { costEvents, purchaseAverages, type ValuationInputs } from "./landed-costs/data";
import { loadPostingData, pendingPostings, postDrafts, type PostingData } from "./posting";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const SG_KEY = "customs-transfer:cus-000001:mat-twl-sage";
const IN_KEY = "customs-transfer-in:cus-000001:mat-twl-sage";

const inputs = (data: PostingData): ValuationInputs => ({ ...data, landedCosts: data.landedCosts ?? [] });
const transferIn = (data: PostingData) => costEvents(inputs(data)).events.find((e) => e.kind === "transferIn" && e.skuId === "mat-twl-sage")!;
const valueOf = (e: ReturnType<typeof transferIn>) => ("valueMinor" in e ? e.valueMinor : 0);
const keys = (data: PostingData) => pendingPostings(data).drafts.map((d) => d.source.key);

beforeEach(() => localStorage.clear());

it("carries freight into the customs transfer, and only from the day it was posted", async () => {
  const data = await loadPostingData();
  expect(valueOf(transferIn(data))).toBeGreaterThan(valueOf(transferIn({ ...data, landedCosts: [] })));
  const { events } = costEvents(inputs(data));
  const without = costEvents(inputs({ ...data, landedCosts: [] })).events;
  const cost = (e: typeof events, date: string) => cogs(e, "mat-twl-sage", 10, "co-sg", date);
  expect(cost(events, "2026-12-04")).toEqual(cost(without, "2026-12-04"));
  expect(cost(events, "2026-12-05")).not.toEqual(cost(without, "2026-12-05"));
});

it("keeps the value of a posted customs-transfer-in journal when a cost is added later", async () => {
  const data = await loadPostingData();
  const before = { ...data, landedCosts: [] };
  const drafts = pendingPostings(before).drafts.filter((d) => d.source.key === SG_KEY || d.source.key === IN_KEY);
  expect(await postDrafts({ drafts, exceptions: [] }, finance)).toMatchObject({ posted: 2 });
  expect(valueOf(transferIn(await loadPostingData()))).toBe(valueOf(transferIn(before)));
});

it("posts the seeded landed cost once", async () => {
  const data = await loadPostingData();
  const mine = pendingPostings(data).drafts.filter((d) => d.source.key.startsWith("landed-cost:lc-000001"));
  expect(mine.map((d) => d.companyId).sort()).toEqual(["co-in", "co-sg"]);
  await postDrafts({ drafts: mine, exceptions: [] }, finance);
  expect(keys(await loadPostingData()).filter((k) => k.startsWith("landed-cost:"))).toEqual([]);
});

it("carries what left stock, except into the purchase averages", async () => {
  const data = await loadPostingData();
  expect(costEvents(inputs(data)).events.filter(isQuantityEvent)).toEqual(quantityEvents(data.movements));
  // 1,000 m bought, 400 cleared to India: the purchase average still covers all of it
  expect(purchaseAverages(inputs(data), "co-sg", "2026-12-14")["mat-twl-sage"]!.qty).toBe(1000);
});
