import type { LandedCost } from "@enzi/domain/finance/landed-cost";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { Movement } from "@enzi/domain/stock/ledger";

import { journalRepo } from "./data";
import { goneCosts, landedCostRepo, loadValuationInputs, postLandedCostNow, valuation, type ValuationInputs } from "./landed-costs/data";
import { loadPostingData, pendingPostings, type PostingData } from "./posting";

const SKU = "sku-pace-tee-ember-s";
const row = (id: string, day: string, kind: Movement["kind"], qty: number, refType?: string) =>
  ({ id, at: `${day}T06:00:00.000Z`, createdAt: `${day}T06:00:00.000Z`, skuId: SKU, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind, refType, refId: id }) as unknown as Movement;

beforeEach(() => localStorage.clear());

/** India bought 100 pieces at Rs 100; freight of Rs 1,000 is posted on 5 Dec. */
async function world(movements: Movement[]): Promise<PostingData> {
  const d = await loadPostingData();
  const po = { id: "po-s", number: "PO-S", companyId: "co-in", currency: "INR", lines: [{ id: "l1", materialId: "mat-gar-pace-tee", qty: 100, uom: "pcs", rate: 100, taxPct: 0, tolerancePct: 0 }] } as unknown as PurchaseOrder;
  const rc = { id: "rcp-s", number: "GRN-S", status: "posted", poId: "po-s", receivedOn: "2026-11-30", lines: [{ poLineId: "l1", materialId: "mat-gar-pace-tee", uom: "pcs", qty: 100, qc: "passed", sizes: [{ size: "S", qty: 100 }] }] } as unknown as Receipt;
  const lc = {
    id: "lc-s", number: "LC-S", receiptId: "rcp-s", status: "posted", lineWeights: { l1: 5 }, charges: [{ kind: "freight", amount: 100_000, currency: "INR", payerCompanyId: "co-in" }],
    history: [{ at: "2026-12-05T05:30:00.000Z", by: "x", text: "x posted the landed cost." }],
  } as unknown as LandedCost;
  return {
    ...d, journals: [], pos: [po], receipts: [rc], landedCosts: [lc], invoices: [], notes: [], taxInvoices: [], sales: [], orders: [], creditNotes: [], creditEntries: [], pointEntries: [],
    returns: [], sessions: [], conversions: [], movements: [row("mv-in", "2026-11-30", "receipt", 100), ...movements],
  };
}
const landed = (d: PostingData) => pendingPostings(d).drafts.find((x) => x.source.type === "landed-cost")!.lines.map((l) => [l.account, l.debit, l.credit]);

it("expenses the share of pieces already sold, and stock value then agrees with the books", async () => {
  const d = await world([row("so-1", "2026-12-01", "sale", -30, "sales-order"), row("so-2", "2026-12-10", "sale", -10, "sales-order")]);
  expect(landed(d)).toEqual([["1300", 70_000, 0], ["5000", 30_000, 0], ["2150", 0, 100_000]]);
  const v = valuation({ ...d, landedCosts: d.landedCosts!, journals: pendingPostings(d).drafts as unknown as ValuationInputs["journals"] }, "co-in", "2026-12-14");
  expect(v).toMatchObject({ ok: true, patch: { totalMinor: 660_000, glMinor: 660_000 } });
});

it("counts a sale of the posting day as gone only once it is in the books", async () => {
  const d = await world([row("so-1", "2026-12-05", "sale", -30, "sales-order")]);
  expect(landed(d)).toEqual([["1300", 100_000, 0], ["2150", 0, 100_000]]);
  const posted = { companyId: "co-in", date: "2026-12-05", lines: [], source: { type: "cogs", id: "so-1", key: "cogs:so-1:co-in" }, at: "2026-12-05T12:00:00.000Z" };
  expect(landed({ ...d, journals: [posted] as unknown as PostingData["journals"] })).toEqual([["1300", 70_000, 0], ["5000", 30_000, 0], ["2150", 0, 100_000]]);
});

it("Post to the books and Post new events give the same journal, and the form says the same amount", async () => {
  // the seeded cost as a draft again: 400 of its 1,000 m of fabric have since gone through customs
  const lc = (await landedCostRepo.get("lc-000001"))!;
  await landedCostRepo.update(lc.id, { status: "draft", history: lc.history.slice(0, 1) });
  const at = new Date().toISOString();
  const ctx: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at };
  const data = await loadPostingData();
  const later = { ...lc, status: "posted" as const, history: [...lc.history.slice(0, 1), { at, by: "x", text: "posted" }] };
  const pending = pendingPostings({ ...data, landedCosts: [later] }).drafts.filter((x) => x.source.type === "landed-cost");
  expect(goneCosts(await loadValuationInputs(), later, at.slice(0, 10))).toEqual([{ companyId: "co-sg", currency: "SGD", amountMinor: 22_680, gone: 400, total: 1000 }]);
  expect((await postLandedCostNow(lc.id, ctx)).ok).toBe(true);
  const booked = (await journalRepo.list({ pageSize: 10_000 })).items.flatMap((j) => (j.source !== "manual" && j.source.type === "landed-cost" ? [j] : []));
  const shape = (x: { companyId: string; lines: unknown }) => ({ companyId: x.companyId, lines: x.lines });
  expect(booked.map(shape)).toEqual(pending.map(shape));
  expect(pending[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["1320", 34_020, 0], ["5010", 22_680, 0], ["2150", 0, 56_700]]);
});
