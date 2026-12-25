import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { ReturnNote } from "@enzi/domain/procurement/return-note";
import type { Movement } from "@enzi/domain/stock/ledger";

import { loadPostingData, pendingPostings, postDrafts, type PostingData } from "./posting";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const SKU = "sku-pace-tee-ember-s";
const at = "2026-12-10T06:00:00.000Z";

beforeEach(() => localStorage.clear());

/** India bought 10 pieces at Rs 110 and sends them back against a note raised at Rs 105 plus 5 % tax. */
async function world(note: Partial<ReturnNote> = {}): Promise<PostingData> {
  const d = await loadPostingData();
  const po = { id: "po-r", number: "PO-R", companyId: "co-in", currency: "INR", lines: [{ id: "l1", materialId: "mat-gar-pace-tee", qty: 10, uom: "pcs", rate: 110, taxPct: 5, tolerancePct: 0 }] } as unknown as PurchaseOrder;
  const rc = { id: "rcp-r", number: "GRN-R", status: "posted", poId: "po-r", receivedOn: "2026-11-30", lines: [{ poLineId: "l1", materialId: "mat-gar-pace-tee", uom: "pcs", qty: 10, qc: "passed", sizes: [{ size: "S", qty: 10 }] }] } as unknown as Receipt;
  const n = {
    id: "grt-r", number: "GRT-000003", type: "goods-return", poId: "po-r", currency: "INR", fxRate: 1, status: "sent", raisedOn: "2026-12-01", history: [], sent: { on: "2026-12-10", locationId: "loc-bhiwandi" },
    lines: [{ poLineId: "l1", materialId: "mat-gar-pace-tee", description: "Tee", qty: 10, uom: "pcs", rate: 105, taxPct: 5 }], ...note,
  } as unknown as ReturnNote;
  const out = { id: "mv-r", at, skuId: SKU, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty: -10, kind: "supplier-return", refType: "return-note", refId: "grt-r" } as unknown as Movement;
  return { ...d, journals: [], pos: [po], receipts: [rc], notes: [n], movements: [out], invoices: [], landedCosts: [] };
}
const mine = (d: PostingData) => pendingPostings(d).drafts.filter((x) => x.source.type === "debit-note");

it("posts a sent return at average cost, once", async () => {
  const data = await world();
  const drafts = mine(data);
  expect(drafts[0]).toMatchObject({ date: "2026-12-10", memo: "GRT-000003 sent" });
  expect(drafts[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["2500", 110_250, 0], ["1400", 0, 5250], ["1300", 0, 110_000], ["5100", 5000, 0]]);
  expect(await postDrafts({ drafts, exceptions: [] }, finance)).toMatchObject({ posted: 2 });
  const journals = (await loadPostingData()).journals;
  const acknowledged = { ...data.notes[0]!, status: "acknowledged" as const, history: [{ at, by: "x", text: "x acknowledged it." }] };
  expect(mine({ ...data, journals, notes: [acknowledged] })).toEqual([]);
});

it("gives an exception naming the item with no cost", async () => {
  const data = await world();
  const p = pendingPostings({ ...data, receipts: [] });
  expect(p.drafts.filter((x) => x.source.type === "debit-note")).toEqual([]);
  expect(p.exceptions.find((e) => e.sourceId === "grt-r")?.reason).toContain(SKU);
});

it("an old note with no sent record posts on acknowledgement at the note's price", async () => {
  const data = await world({ sent: undefined, status: "acknowledged" });
  const [d] = mine(data);
  expect(d!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["2500", 110_250, 0], ["1300", 0, 105_000], ["1400", 0, 5250]]);
  expect(d!.memo).toBe("GRT-000003 acknowledged");
});
