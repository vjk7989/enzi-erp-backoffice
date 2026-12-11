// S2.3.2: a receipt that came in short or damaged is a carrier claim for finance, due 3 days after the receipt.
import { ATTENTION_KINDS } from "@enzi/domain/activity";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import { describe, expect, it } from "vitest";
import { buildAttention, itemsFor, type AttentionData, type Person } from "./engine";

const TODAY = "2026-12-11";
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const farah: Person = { id: "u-fa", name: "Farah", role: "finance" };
const rajesh: Person = { id: "u-r", name: "Rajesh", role: "warehouse" };
const users = [founder, farah, rajesh];

const receipt = (over: Partial<Receipt> = {}, line: Partial<Receipt["lines"][number]> = {}): Receipt => ({
  id: "rcp-9", createdAt: "t", updatedAt: "t", number: "GRN-000009", status: "posted", poId: "po", locationId: "loc-bhiwandi",
  receivedOn: "2026-12-09", receivedBy: "x", notes: "", history: [],
  lines: [{ poLineId: "l", materialId: "m", uom: "pcs", qty: 90, qc: "awaiting-inspection", shippedQty: 100, damagedQty: 4, ...line }],
  ...over,
});
const build = (receipts: Receipt[], user: Person = farah) =>
  buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users, receipts, supplierName: () => "", materialName: () => "" } as AttentionData, user, TODAY);

describe("receipt carrier claim item", () => {
  it("is a known kind", () => expect(ATTENTION_KINDS).toContain("receipt-claim"));

  it("names the short and damaged pieces, goes to finance and is due receipt + 3 days", () => {
    const [item] = build([receipt()]);
    expect(item).toMatchObject({ kind: "receipt-claim", ownerId: "u-fa", dueAt: "2026-12-12", ref: "GRN-000009", recordHref: expect.stringContaining("rcp-9") });
    expect(item.title).toBe("Receipt GRN-000009 short 6 / damaged 4: claim from the carrier");
  });

  it("is raised for damaged only, and for short only", () => {
    expect(build([receipt({}, { shippedQty: 94 })])[0].title).toContain("short 0 / damaged 4");
    expect(build([receipt({}, { shippedQty: 96, damagedQty: 0 })])[0].title).toContain("short 6 / damaged 0");
  });

  it("is not raised when everything arrived, no dispatch note was recorded, the receipt is a draft or the claim is already raised", () => {
    expect(build([receipt({}, { shippedQty: 100, qty: 100, damagedQty: 0 })])).toEqual([]);
    expect(build([receipt({}, { shippedQty: undefined, damagedQty: undefined })])).toEqual([]);
    expect(build([receipt({ status: "draft" })])).toEqual([]);
    for (const claim of ["claimed", "settled", "written-off"] as const) expect(build([receipt({ claim })]), claim).toEqual([]);
  });

  it("is on finance's own list but not on the warehouse's", () => {
    expect(itemsFor(build([receipt()], farah), farah)).toHaveLength(1);
    expect(itemsFor(build([receipt()], rajesh), rajesh)).toEqual([]);
  });

  it("the deadline crosses a month end", () => {
    expect(build([receipt({ receivedOn: "2026-12-30" })])[0].dueAt).toBe("2027-01-02");
  });
});
