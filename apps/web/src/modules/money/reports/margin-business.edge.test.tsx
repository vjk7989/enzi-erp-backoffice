// E26.11 AC3: the margin total still equals the books, now with 4020. Section 4 of the epic by hand, then the seed with a real delivery and a real posting run.
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BUSINESS, marginRows, WEBSITE } from "@enzi/domain/finance/margin";
import type { Journal } from "@enzi/domain/finance/journal";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import { saleReturnIn, stateChange, type Movement } from "@enzi/domain/stock/ledger";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { useCreateBusinessOrder, useDeliver } from "../../selling/business-orders/data";
import { issueCreditNote, taxInvoiceRepo } from "../../selling/tax-invoices/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { storeIdsOf } from "../chart/data";
import { costEvents } from "../landed-costs/data";
import { loadPostingData, pendingPostings, postNewEvents, type PostingData } from "../posting";
import { MarginReport } from "./margin";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/money/reports" }));
vi.setConfig({ testTimeout: 60_000 });

const AT = "2026-12-19T04:30:00.000Z";
const BANDRA = "loc-store-bandra";
const finance = { user: { id: "usr-farah", name: "Farah Khan", role: "finance", status: "active" }, at: AT } as Ctx;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  resetAll();
});
afterEach(() => vi.useRealTimers());

const report = (d: PostingData, from: string, to: string, by: "style" | "place" = "style", place?: string) =>
  marginRows({ invoices: d.taxInvoices, notes: d.creditNotes, returns: d.returns, sales: d.sales, stores: storeIdsOf(d.locations!), movements: d.movements, events: costEvents({ ...d, landedCosts: d.landedCosts ?? [] }).events, styles: d.styles, from, to, by, place });
const money = (r: { salesMinor: number; costMinor: number | null; marginMinor: number | null }) => [r.salesMinor, r.costMinor, r.marginMinor];

/** India: sales accounts less returns, cost of sales, and the difference, from journals of sales documents and their cost. */
const SOURCES = ["pos-invoice", "web-invoice", "business-invoice", "credit-note", "cogs", "cogs-return"];
const account = (journals: readonly Pick<Journal, "companyId" | "source" | "date" | "lines">[], code: string, from: string, to: string) =>
  journals.filter((j) => j.companyId === "co-in" && j.source !== "manual" && SOURCES.includes(j.source.type) && j.date >= from && j.date <= to).flatMap((j) => j.lines).filter((l) => l.account === code).reduce((n, l) => n + l.debit - l.credit, 0);
const books = (journals: Parameters<typeof account>[0], from: string, to: string) => {
  const of = (code: string) => account(journals, code, from, to);
  const [sales, cost] = [-(of("4000") + of("4010") + of("4020") + of("4050")), of("5000")];
  return [sales, cost, sales - cost];
};

describe("section 4 beside a till and a web sale, by hand", () => {
  const SKU = "sku-pace-tee-ember-s"; // 200 bought at 320.00
  const row = (id: string, at: string, qty: number, refType: string, refId: string, over: Partial<Movement> = {}) =>
    ({ id, at, createdAt: at, updatedAt: at, by: "u", skuId: SKU, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind: "sale", refType, refId, ...over }) as Movement;
  const doc = (id: string, date: string, qty: number, taxable: number, [cgst, sgst, igst]: [number, number, number], over: object) => {
    const total = Math.round((taxable + cgst + sgst + igst) * 100) / 100;
    return { id, number: id, date, lines: [{ skuId: SKU, qty, taxable, rate: 5, cgst, sgst, igst, total }], totals: { taxable, cgst, sgst, igst, total }, ...over };
  };

  it("two deliveries, one to another state with paise at the end of the month, and 10 back in January: total and accounts agree to the paisa", async () => {
    const seed = await loadPostingData();
    const d = {
      ...seed, journals: [], landedCosts: [], invoices: [], notes: [], pointEntries: [], creditEntries: [], returns: [], sessions: [], conversions: [], advances: [], creditEvents: [], jobberBills: [], productionOrders: [], claims: [], customerReceipts: [],
      pos: [{ id: "po-s", number: "PO-S", companyId: "co-in", currency: "INR", lines: [{ id: "l1", materialId: "mat-gar-pace-tee", qty: 200, uom: "pcs", rate: 320, taxPct: 0, tolerancePct: 0 }] } as unknown as PurchaseOrder],
      receipts: [{ id: "rcp-s", number: "GRN-S", status: "posted", poId: "po-s", receivedOn: "2026-11-30", lines: [{ poLineId: "l1", materialId: "mat-gar-pace-tee", uom: "pcs", qty: 200, qc: "passed", sizes: [{ size: "S", qty: 200 }] }] } as unknown as Receipt],
      taxInvoices: [
        doc("BD-1", "2026-12-05", 3, 2_857.14, [71.43, 71.43, 0], { refType: "pos-sale", refId: "BD-R-9" }),
        doc("W-1", "2026-12-06", 2, 2_000, [0, 0, 100], { refType: "shipment", refId: "shp-1" }),
        doc("B-1", "2026-12-19", 100, 80_000, [2_000, 2_000, 0], { refType: "business-delivery", refId: "BO-000001-1", customerId: "bc-001", dueOn: "2027-01-18" }),
        doc("B-2", "2026-12-31", 3, 999.99, [0, 0, 50], { refType: "business-delivery", refId: "BO-000002-1", customerId: "bc-002", dueOn: "2027-01-30" }),
      ],
      creditNotes: [doc("CN-1", "2027-01-05", 10, 8_000, [200, 200, 0], { originalInvoiceNumber: "B-1", createdAt: "2027-01-05T06:00:00.000Z" })],
      sales: [{ id: "sale-1", number: "BD-R-9", storeId: BANDRA, changeGiven: 0, tenders: [{ method: "cash", amount: 3_000 }], lines: [] }],
      orders: [{ id: "so-1", number: "WEB-1", customerId: "cus-001", lines: [{ skuId: SKU, qty: 2, unitPrice: 1_050, reservedQty: 0, shippedQty: 2, cancelledQty: 0, returnedQty: 0 }], payment: { method: "upi", ref: "D", amount: 2_100, storeCredit: 0, points: 0, paidAt: "2026-12-04T06:00:00.000Z" } }],
      movements: [
        row("in", "2026-11-30T06:00:00.000Z", 200, "", "", { kind: "receipt", refType: undefined, refId: undefined }),
        row("m1", "2026-12-05T06:00:00.000Z", -3, "pos-sale", "BD-R-9", { locationId: BANDRA }),
        row("m2", "2026-12-06T06:00:00.000Z", -2, "sales-order", "so-1"),
        row("m3", "2026-12-19T06:00:00.000Z", -100, "business-delivery", "BO-000001-1"),
        row("m4", "2026-12-31T18:29:59.999Z", -3, "business-delivery", "BO-000002-1"), // the last second of the year in India
        row("m5", "2027-01-05T06:00:00.000Z", 10, "business-return", "BO-000001-1-R1", { kind: "sale-return", state: "awaiting-inspection" }),
      ],
    } as unknown as PostingData;
    const { drafts, exceptions } = pendingPostings(d);
    expect(exceptions).toEqual([]);

    const dec = ["2026-12-01", "2026-12-31"] as const;
    const jan = ["2027-01-01", "2027-01-31"] as const;
    // 2,857.14 + 2,000 + 80,000 + 999.99; 108 pieces at 320
    const december = [8_585_713, 3_456_000, 5_129_713];
    const january = [-800_000, -320_000, -480_000];
    expect(books(drafts, ...dec)).toEqual(december);
    expect(money(report(d, ...dec).total)).toEqual(december);
    expect(books(drafts, ...jan)).toEqual(january);
    expect(money(report(d, ...jan).total)).toEqual(january);
    expect(-account(drafts, "4020", ...dec)).toBe(8_099_999);
    expect(Object.fromEntries(report(d, ...dec, "place").rows.map((r) => [r.key, money(r)]))).toEqual({
      [BANDRA]: [285_714, 96_000, 189_714],
      [WEBSITE]: [200_000, 64_000, 136_000],
      [BUSINESS]: [8_099_999, 3_296_000, 4_803_999],
    });
  });
});

describe("the demo data, delivered and posted for real", () => {
  const SKU = "sku-pace-tee-bone-m";
  const pick = async (box: string, option: string) => {
    fireEvent.click(screen.getByRole("combobox", { name: box }));
    fireEvent.click(await screen.findByRole("option", { name: option }));
  };

  it("100 delivered and 10 back: the month's total equals the posted journals, the other places do not move, a second run posts nothing, and the screen shows Business", async () => {
    const month = ["2026-12-01", "2026-12-31"] as const;
    const before = await loadPostingData();
    const others = report(before, ...month, "place").rows;
    expect(others.map((r) => r.key)).toEqual(expect.arrayContaining([BANDRA, WEBSITE]));

    await ledgerRepo.append([{ at: AT, by: "test", kind: "opening", skuId: SKU, locationId: "loc-bhiwandi", ownerId: "co-in", state: "ready", qty: 150 } as never]);
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    const act = renderHook(() => ({ create: useCreateBusinessOrder(), deliver: useDeliver() }), { wrapper: AppProviders });
    const order = await act.result.current.create({ customerId: "bc-001", poRef: "", lines: [{ skuId: SKU, qty: 100, unitPrice: 800 }] });
    if (!order.ok) throw new Error(order.error);
    const sent = await act.result.current.deliver(order.id, { lines: [{ skuId: SKU, qty: 100 }], ewb: { vehicleNo: "MH04AB1234", distanceKm: "150", ewbNo: "123456789012" }, overLimitReason: "" });
    if (!sent.ok) throw new Error(sent.error);
    act.unmount();
    const invoice = (await taxInvoiceRepo.get(sent.invoiceId))!;
    await issueCreditNote(invoice, [{ skuId: SKU, hsn: "6109", description: "Tee", qty: 10, unitPrice: 800 }], "2026-12-19");
    // the stock rows that goods back write (E25.10)
    const back = { at: AT, by: "test", skuId: SKU, locationId: "loc-bhiwandi", ownerId: "co-in", qty: 10, refType: "business-return", refId: `${invoice.refId}-R1` };
    await ledgerRepo.append([saleReturnIn(back), ...stateChange({ ...back, from: "awaiting-inspection", to: "ready" })]);

    const run = await postNewEvents(finance);
    expect(run.refusal).toBeUndefined();
    expect(run.posted).toBeGreaterThan(0);
    const d = await loadPostingData();
    expect(d.journals.filter((j) => j.source !== "manual" && j.source.type === "business-invoice")).toHaveLength(1);
    expect(-account(d.journals, "4020", ...month)).toBe(8_000_000);

    const { total } = report(d, ...month);
    expect(money(total)).toEqual(books(d.journals, ...month));
    const rows = report(d, ...month, "place").rows;
    expect(rows.find((r) => r.key === BUSINESS)).toMatchObject({ pieces: 90, salesMinor: 7_200_000 });
    expect(rows.filter((r) => r.key !== BUSINESS)).toEqual(others);
    expect((await postNewEvents(finance)).posted).toBe(0);

    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<MarginReport />, { wrapper: AppProviders });
    await screen.findByRole("table", { name: "Margin (INR, without GST)" });
    await pick("Group by", "By place");
    await pick("Place", "Business");
    const cells = () => within(screen.getByRole("table")).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").slice(0, 3).map((c) => c.textContent));
    await waitFor(() => expect(cells()).toEqual([["Business", "90", "72000.00"], ["Total", "90", "72000.00"]]));
  });
});
