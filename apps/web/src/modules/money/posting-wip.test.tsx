import type { JobberBill } from "@enzi/domain/procurement/jobber-bill";
import type { ProductionOrder } from "@enzi/domain/production/order";
import type { Movement } from "@enzi/domain/stock/ledger";

import { loadPostingData, pendingPostings, sourceHref, type PostingData } from "./posting";

const AT = "2026-12-19T10:00:00.000Z";
const BILL = {
  id: "jb-1", number: "JB-000001", supplierId: "sup-threadline", companyId: "co-in", supplierRef: "TE/118", billDate: "2026-12-15", taxPct: 5, status: "approved", history: [], createdAt: AT, updatedAt: AT,
  lines: [{ orderId: "prd-5", orderNumber: "PRD-000005", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 690, rate: 6 }],
} as JobberBill;
const order = (over: Record<string, unknown>) => ({ id: "prd-5", number: "PRD-000005", status: "closed", ...over }) as unknown as ProductionOrder;
const closedOut = order({ closeOut: { rows: [], closedBy: "x", closedAt: "2026-12-18T10:00:00.000Z" } });
const writtenOff = order({ writeOff: { reason: "r", toLocationId: "l", back: [], written: [], by: "x", at: AT } });
const consumption = { id: "m1", at: AT, skuId: "mat-jer-ember", qty: -60, ownerId: "co-in", kind: "consumption", refType: "production-order", refId: "prd-5", locationId: "loc-x", state: "ready" } as unknown as Movement;

const ofType = (data: PostingData, type: string) => pendingPostings(data).drafts.filter((d) => d.source.type === type);
const withBillPosted = (data: PostingData): PostingData => {
  const first = pendingPostings({ ...data, jobberBills: [BILL] }).drafts.filter((d) => d.source.type === "jobber-bill");
  const journals = first.map((d, i) => ({ ...d, id: `je-${i}`, number: `JE-${i}`, by: "u", at: AT, status: "posted" })) as unknown as PostingData["journals"];
  return { ...data, journals: [...data.journals, ...journals], jobberBills: [BILL] };
};

describe("E19.2 posting runner", () => {
  it("nothing is listed before the bill's own journal is posted", async () => {
    const data = await loadPostingData();
    const p = pendingPostings({ ...data, jobberBills: [BILL], productionOrders: [closedOut] });
    expect(p.drafts.filter((d) => d.source.type === "wip-clearance")).toEqual([]);
    expect(p.exceptions.filter((e) => e.sourceType === "wip-clearance")).toEqual([]);
  });

  it("a close-out clears 4,140.00 from 1330 to 1300 once the bill is posted", async () => {
    const data = withBillPosted(await loadPostingData());
    const d = ofType({ ...data, productionOrders: [closedOut] }, "wip-clearance");
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ memo: "WIP cleared PRD-000005 JB-000001", date: "2026-12-18", companyId: "co-in" });
    expect(d[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["1300", 414000, 0], ["1330", 0, 414000]]);
  });

  it("a write-off clears to 5300, and an open order clears nothing", async () => {
    const data = withBillPosted(await loadPostingData());
    expect(ofType({ ...data, productionOrders: [writtenOff] }, "wip-clearance")[0]!.lines[0]!.account).toBe("5300");
    expect(ofType({ ...data, productionOrders: [order({ status: "in-production" })] }, "wip-clearance")).toEqual([]);
  });

  it("a written-off order's consumption posts as wip-write-off 18,720.00, never as capitalisation", async () => {
    const data = { ...(await loadPostingData()), productionOrders: [writtenOff], movements: [consumption] };
    const p = pendingPostings(data);
    expect(p.drafts.filter((d) => d.source.type === "capitalisation")).toEqual([]);
    const w = p.drafts.filter((d) => d.source.type === "wip-write-off");
    expect(w).toHaveLength(1);
    expect(w[0]!.memo).toBe("WIP write-off PRD-000005");
    expect(w[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["5300", 1872000, 0], ["1310", 0, 1872000]]);
  });

  it("a closed-out order's consumption still capitalises", async () => {
    const data = { ...(await loadPostingData()), productionOrders: [closedOut], movements: [consumption] };
    expect(ofType(data, "capitalisation")).toHaveLength(1);
    expect(ofType(data, "wip-write-off")).toEqual([]);
  });

  it("the seed's pending list is unchanged by the new sources", async () => {
    const data = await loadPostingData();
    const { productionOrders: _p, ...old } = data;
    expect(pendingPostings(data)).toEqual(pendingPostings(old));
  });

  it("both types link to the WIP page", () => {
    expect(sourceHref("wip-clearance", "a:b")).toBe("/making/wip");
    expect(sourceHref("wip-write-off", "a")).toBe("/making/wip");
  });
});
