import { beforeEach, describe, expect, it } from "vitest";
import { issueTaxInvoice, issuedGstins } from "@/src/modules/selling/tax-invoices/data";
import { gstinRepo, loadRegistrations } from "./data";

const source = {
  series: "W" as const,
  locationId: "loc-bhiwandi",
  date: "2026-06-01",
  recipient: { name: "Test", address: "Somewhere" },
  placeOfSupplyState: "MH" as const,
  lines: [{ skuId: "sku-x", hsn: "6109", description: "Tee", qty: 1, unitPrice: 105 }],
  refType: "order",
  refId: "e33-ref-1",
};

describe("GSTIN store", () => {
  beforeEach(() => localStorage.clear());

  it("seeds four records with ids gst-27, gst-07, gst-29, gst-36", async () => {
    const ids = (await gstinRepo.list({ pageSize: 100 })).items.map((r) => r.id).sort();
    expect(ids).toEqual(["gst-07", "gst-27", "gst-29", "gst-36"]);
  });

  it("loadRegistrations gives each GSTIN its sites", async () => {
    const mh = (await loadRegistrations()).find((r) => r.state === "MH")!;
    expect(mh.locationIds).toEqual(expect.arrayContaining(["loc-bhiwandi", "loc-hq", "loc-store-bandra"]));
  });

  it("an edited MH address shows on the next MH invoice", async () => {
    await gstinRepo.update("gst-27", { address: "New address, Thane" });
    const inv = await issueTaxInvoice(source);
    expect(inv.supplierAddress).toBe("New address, Thane");
  });

  it("issuedGstins covers invoices and credit notes", async () => {
    expect((await issuedGstins()).has("27AAEZD1234A1Z5")).toBe(true);
  });
});
