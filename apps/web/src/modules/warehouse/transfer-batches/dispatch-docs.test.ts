// E21.3: the batch dispatch makes the tax invoices of transfers that cross GSTINs, and refuses before anything moves when one needs an e-way bill.
import { combinedPickRows } from "@enzi/domain/warehouse/transfer-batch";
import type { Carton, Transfer } from "@enzi/domain/stock/transfer";
import { beforeEach, describe, expect, it } from "vitest";
import { ledgerRepo } from "../../stock/ledger/data";
import { styleRepo } from "../../stock/styles/data";
import { transferRepo } from "../../stock/transfers/data";
import { transferDocRepo } from "../transfer-docs/data";
import { confirmBatchPicked, dispatchBatch, saveCartons, transferBatchRepo, type PickedRow } from "./data";

const BH = "loc-bhiwandi";
const WH = { id: "usr-rajesh", name: "Rajesh Patil", role: "warehouse" as const };
const IDS = ["tr-seed-5", "tr-seed-6", "tr-seed-7"];
const ALLM = { pageSize: Number.MAX_SAFE_INTEGER };

const transfer = async (id: string) => (await transferRepo.get(id))!;
const fullCartons = (t: Transfer): Carton[] => [{ code: `${t.number}-C1`, lines: t.lines.filter((l) => (l.pickedQty ?? 0) > 0).map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) }];

async function pickedAndPacked(ids: readonly string[]) {
  const b = await transferBatchRepo.create({ number: "TB-000001", transferIds: [...ids], dispatchDay: "Fri", status: "open" } as never);
  const r = combinedPickRows(await Promise.all(ids.map(transfer)), (await ledgerRepo.list(ALLM)).items, BH, "co-in");
  const rows: PickedRow[] = r.rows.map((x) => ({ skuId: x.skuId, ...(x.binId ? { binId: x.binId } : {}), ...(x.lotId ? { lotId: x.lotId } : {}), needed: x.qty, picked: x.qty }));
  expect(await confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH })).toBeUndefined();
  for (const id of ids) expect(await saveCartons(id, fullCartons(await transfer(id)))).toBeUndefined();
  return b;
}
const docs = async () => (await transferDocRepo.list(ALLM)).items;

beforeEach(() => localStorage.clear());

describe("dispatchBatch with tax invoices", () => {
  it("TR-000005/6/7 make ST27-000001 to ST27-000003 with their totals, and dispatch", async () => {
    const b = await pickedAndPacked(IDS);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    const made = (await docs()).sort((a, c) => a.number.localeCompare(c.number));
    expect(made.map((d) => [d.number, d.transferNumber, d.total])).toEqual([
      ["ST27-000001", "TR-000005", 23814],
      ["ST27-000002", "TR-000006", 29610],
      ["ST27-000003", "TR-000007", 26166],
    ]);
    expect((await transferBatchRepo.get(b.id))!.status).toBe("dispatched");
    expect((await transfer("tr-seed-5")).status).toBe("dispatched");
  });

  it("a transfer over ₹50,000 with no invoice refuses the whole batch: nothing moves and no invoice is made", async () => {
    const b = await pickedAndPacked(IDS);
    for (const s of (await styleRepo.list(ALLM)).items) await styleRepo.update(s.id, { cost: 10000 } as never);
    const before = JSON.stringify({ ledger: (await ledgerRepo.list(ALLM)).items, transfers: (await transferRepo.list(ALLM)).items });
    const problem = await dispatchBatch({ batchId: b.id, user: WH });
    expect(problem).toMatch(/^TR-000005 is worth ₹[\d,]+, over ₹50,000, so it needs an e-way bill\. Open its tax invoice, make it, and enter the e-way bill before dispatch\.$/);
    expect(await docs()).toEqual([]);
    expect(JSON.stringify({ ledger: (await ledgerRepo.list(ALLM)).items, transfers: (await transferRepo.list(ALLM)).items })).toBe(before);
    expect((await transferBatchRepo.get(b.id))!.status).toBe("picked");
  });

  it("the existing refusal for an unpacked transfer still comes first", async () => {
    const b = await pickedAndPacked(IDS);
    await transferRepo.update("tr-seed-6", { cartons: [] } as never);
    for (const s of (await styleRepo.list(ALLM)).items) await styleRepo.update(s.id, { cost: 10000 } as never);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("Pack TR-000006 into cartons before dispatch.");
    expect(await docs()).toEqual([]);
  });

  it("a batch of same-GSTIN transfers makes no invoice", async () => {
    const b = await pickedAndPacked(["tr-seed-4"]);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    expect(await docs()).toEqual([]);
  });
});
