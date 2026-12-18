// E3.3 edge cases: the GSTIN store, loadRegistrations, and the readers that use it (invoices, credit notes, list, print, till).
import { ValidationError } from "@enzi/domain";
import { skusOf, type Style } from "@enzi/domain/product/style";
import { gstinCheckChar } from "@enzi/domain/sales/gst";
import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, renderHook, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { locationRepo } from "@/src/modules/buying/masters";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { issueCreditNote, issuedGstins, issueTaxInvoice, taxInvoiceRepo, type InvoiceSource } from "@/src/modules/selling/tax-invoices/data";
import { TaxInvoiceList } from "@/src/modules/selling/tax-invoices/tax-invoice-list";
import { TaxInvoicePrint } from "@/src/modules/selling/tax-invoices/tax-invoice-print";
import { saleRepo, sessionRepo, useSell } from "@/src/modules/selling/till/data";
import { gstinRepo, loadRegistrations } from "./data";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));

const KEY = "enzi:v1:gst-registrations";
const MH = "27AAEZD1234A1Z5";
const DL = "07AAEZD1234A1Z6";
const GJ = `24AAEZD1234A1Z${gstinCheckChar("24AAEZD1234A1Z")}`; // a real check character, so no demo flag is needed
const KHAN = "loc-store-khan";

const line = { skuId: "sku-1", hsn: "6109", description: "Pace Tee M", qty: 1, unitPrice: 999 };
const base: InvoiceSource = {
  series: "W",
  locationId: "loc-bhiwandi",
  date: "2026-12-11",
  recipient: { name: "Asha Rao", address: "12 MG Road, Pune" },
  placeOfSupplyState: "MH",
  lines: [line],
  refType: "sales-order",
  refId: "e33-o1",
};
const addGujarat = () => gstinRepo.create({ gstin: GJ, state: "GJ", stateCode: "24", legalName: "ENZI Gujarat Pvt Ltd", address: "Ring Road, Surat, Gujarat" } as never);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:tax-invoices", "[]");
  localStorage.setItem("enzi:v1:credit-notes", "[]");
});

describe("the store", () => {
  it("lives under enzi:v1:gst-registrations with the 4 seeded ids, each demo and with no locationIds stored", async () => {
    await gstinRepo.update("gst-07", { address: "Khan Market, New Delhi, Delhi" }); // forces a write of the seeded rows
    const rows = JSON.parse(localStorage.getItem(KEY)!) as Record<string, unknown>[];
    expect(rows.map((r) => r.id).sort()).toEqual(["gst-07", "gst-27", "gst-29", "gst-36"]);
    for (const r of rows) {
      expect(r.demo).toBe(true);
      expect(r).not.toHaveProperty("locationIds");
    }
  });

  it("a new GSTIN for a state with no sites gets locationIds []", async () => {
    await addGujarat();
    const gj = (await loadRegistrations()).find((r) => r.state === "GJ");
    expect(gj).toMatchObject({ gstin: GJ, locationIds: [] });
  });

  it("refuses a non-demo GSTIN with a wrong check character", async () => {
    const wrong = GJ.slice(0, 14) + (GJ[14] === "A" ? "B" : "A");
    await expect(gstinRepo.create({ gstin: wrong, state: "GJ", stateCode: "24", legalName: "X", address: "Y" } as never)).rejects.toBeInstanceOf(ValidationError);
  });

  it("a new India store in an existing state is picked up; a factory or a non-India site in that state is not", async () => {
    const store = await locationRepo.create({ name: "Bengaluru Koramangala store", kind: "store", country: "India", city: "Bengaluru", state: "KA", status: "active" } as never);
    const factory = await locationRepo.create({ name: "KA factory", kind: "factory", country: "India", state: "KA", status: "active" } as never);
    const abroad = await locationRepo.create({ name: "Odd office", kind: "office", country: "Singapore", state: "KA", status: "active" } as never);
    const ka = (await loadRegistrations()).find((r) => r.state === "KA")!;
    expect(ka.locationIds).toContain(store.id);
    expect(ka.locationIds).toContain("loc-store-indira");
    expect(ka.locationIds).not.toContain(factory.id);
    expect(ka.locationIds).not.toContain(abroad.id);
  });
});

describe("invoices and credit notes read the store", () => {
  it("numbering continues the same series after the MH record is edited", async () => {
    const first = await issueTaxInvoice(base);
    await gstinRepo.update("gst-27", { address: "New address, Thane", legalName: "ENZI Renamed Pvt Ltd" });
    const second = await issueTaxInvoice({ ...base, refId: "e33-o2" });
    expect(first.number).toBe("MH-W-2627-000001");
    expect(second.number).toBe("MH-W-2627-000002");
    expect(second.supplierGstin).toBe(MH);
  });

  it("a credit note takes the store's current address; the invoice keeps its snapshot", async () => {
    const inv = await issueTaxInvoice(base);
    await gstinRepo.update("gst-27", { address: "Credit address, Thane" });
    const cn = await issueCreditNote(inv, [line], "2026-12-12");
    expect(cn.supplierAddress).toBe("Credit address, Thane");
    expect((await taxInvoiceRepo.get(inv.id))!.supplierAddress).toBe("Bhiwandi warehouse, Bhiwandi, Maharashtra");
  });

  it("issuedGstins is empty when nothing has been issued", async () => {
    expect((await issuedGstins()).size).toBe(0);
  });

  it("issuedGstins covers an invoice's and a credit note's GSTIN", async () => {
    const inv = await issueTaxInvoice({ ...base, series: "KM", locationId: KHAN, placeOfSupplyState: "DL", refType: "till-sale", refId: "e33-t1" });
    await issueCreditNote(inv, [line], "2026-12-12");
    localStorage.setItem("enzi:v1:tax-invoices", "[]"); // only the credit note is left
    expect([...(await issuedGstins())]).toEqual([DL]);
  });
});

describe("screens read the store", () => {
  it("the list's registration filter offers a newly added GSTIN, and a store in its state gets a chip", async () => {
    Element.prototype.scrollIntoView = vi.fn(); // jsdom lacks these; Radix Select calls them
    Element.prototype.hasPointerCapture = vi.fn(() => false);
    await addGujarat();
    await locationRepo.create({ name: "Surat Ring Road store", kind: "store", country: "India", city: "Surat", state: "GJ", status: "active" } as never);
    await issueTaxInvoice(base); // a non-empty register, so the toolbar is there
    renderAs(createElement(TaxInvoiceList));
    expect(await screen.findByRole("radio", { name: "Surat Ring Road store" })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "GST registration" }), { key: "Enter" });
    expect(await screen.findByRole("option", { name: `GJ ${GJ}` })).toBeInTheDocument();
  });

  it("print shows the store's legal name", async () => {
    const inv = await issueTaxInvoice(base);
    await gstinRepo.update("gst-27", { legalName: "ENZI Printed Legal Ltd" });
    renderAs(createElement(TaxInvoicePrint, { id: inv.id }));
    expect(await screen.findByText("ENZI Printed Legal Ltd")).toBeInTheDocument();
  });
});

describe("the till reads the store", () => {
  const FOUNDER = "usr-sujith";
  const styles = seedStyles as never as Style[];
  const allSkus = styles.flatMap((s) => skusOf(s).map((k) => ({ ...k, style: s })));

  beforeEach(() => {
    localStorage.removeItem("enzi:v1:tax-invoices"); // the till numbers after the seeded invoices
    localStorage.removeItem("enzi:v1:credit-notes");
    localStorage.setItem("enzi:v1:promotions", "[]");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
  });
  afterEach(() => vi.useRealTimers());

  const stocked = async (store: string) => {
    const moves = (await ledgerRepo.list({ pageSize: 100_000 })).items;
    const hit = allSkus.find((k) => onHand(moves, { skuId: k.id, locationId: store, state: "ready", ownerId: "co-in" }) >= 1);
    if (!hit) throw new Error(`no stocked SKU at ${store}`);
    return hit;
  };
  const sellAtKhan = async () => {
    const sku = await stocked(KHAN);
    await sessionRepo.create({ storeId: KHAN, openedAt: "2026-12-11T03:30:00.000Z", openedBy: "x", float: 2000, status: "open" } as never);
    localStorage.setItem(SESSION_KEY, FOUNDER);
    const sell = renderHook(() => useSell(), { wrapper: AppProviders }).result.current;
    return sell({ storeId: KHAN, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }] });
  };

  it("a store sale's invoice carries the store's DL address", async () => {
    await gstinRepo.update("gst-07", { address: "Till address, Delhi" });
    const res = await sellAtKhan();
    if (!res.ok) throw new Error(res.error);
    expect(res.invoice).toMatchObject({ supplierGstin: DL, supplierAddress: "Till address, Delhi" });
  });

  it("with no site left in DL, the till refuses with the registrationFor message", async () => {
    await locationRepo.update(KHAN, { state: "GJ" } as never); // DL now has no sites, GJ has no GSTIN
    expect((await loadRegistrations()).find((r) => r.state === "DL")!.locationIds).toEqual([]);
    await expect(sellAtKhan()).rejects.toThrow(`No GST registration for location ${KHAN}`);
  });

  it("a refused till sale writes no sale (nothing half-done without an invoice)", async () => {
    await locationRepo.update(KHAN, { state: "GJ" } as never);
    const before = (await saleRepo.list({ pageSize: 10_000 })).total;
    await sellAtKhan().catch(() => undefined);
    expect((await saleRepo.list({ pageSize: 10_000 })).total).toBe(before);
  });
});
