import type { CustomerReceipt } from "@enzi/domain/finance/receivables";
import type { Journal } from "@enzi/domain/finance/journal";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Movement } from "@enzi/domain/stock/ledger";

import { landedSplit, costEvents } from "./landed-costs/data";
import { loadPostingData, pendingPostings, sourceHref, type PostingData } from "./posting";
import { receiptRepo } from "./receivables/data";

// Section 4 of the E25+E26 epic: 100 tees at 800 + 5%, cost 320 each, within Maharashtra.
const SKU = "sku-pace-tee-ember-s";
const row = (id: string, on: string, qty: number, over: Partial<Movement> = {}) =>
  ({ id, at: `${on}T06:00:00.000Z`, createdAt: `${on}T06:00:00.000Z`, skuId: SKU, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind: "sale", refType: "business-delivery", refId: "BO-000001-1", ...over }) as Movement;
const doc = (id: string, date: string, taxable: number, tax: number, over: object) =>
  ({ id, number: id.toUpperCase(), date, totals: { taxable, cgst: tax, sgst: tax, igst: 0, total: taxable + 2 * tax }, lines: [], ...over }) as never;
const money = (id: string, on: string, amountMinor: number, over: Partial<CustomerReceipt> = {}) =>
  ({ id, number: id.toUpperCase(), customerId: "bc-1", kind: "receipt", on, amountMinor, ledgerCode: "1100", allocations: [], createdAt: "", updatedAt: "", ...over }) as CustomerReceipt;

const invoice = doc("inv-b1", "2026-12-19", 80_000, 2_000, { refType: "business-delivery", refId: "BO-000001-1" });
const note = doc("cn-b1", "2026-12-21", 8_000, 200, { originalInvoiceNumber: "INV-B1" });

async function world(over: Partial<PostingData> = {}): Promise<PostingData> {
  const d = await loadPostingData();
  const po = { id: "po-s", number: "PO-S", companyId: "co-in", currency: "INR", lines: [{ id: "l1", materialId: "mat-gar-pace-tee", qty: 200, uom: "pcs", rate: 320, taxPct: 0, tolerancePct: 0 }] } as unknown as PurchaseOrder;
  const rc = { id: "rcp-s", number: "GRN-S", status: "posted", poId: "po-s", receivedOn: "2026-11-30", lines: [{ poLineId: "l1", materialId: "mat-gar-pace-tee", uom: "pcs", qty: 200, qc: "passed", sizes: [{ size: "S", qty: 200 }] }] } as unknown as Receipt;
  const stock = row("mv-in", "2026-11-30", 200, { kind: "receipt", refType: undefined, refId: undefined });
  return {
    ...d, journals: [], pos: [po], receipts: [rc], landedCosts: [], invoices: [], notes: [], taxInvoices: [], sales: [], orders: [], creditNotes: [], creditEntries: [], pointEntries: [],
    returns: [], sessions: [], conversions: [], advances: [], creditEvents: [], jobberBills: [], productionOrders: [], claims: [], customerReceipts: [], ...over, movements: [stock, ...(over.movements ?? [])],
  };
}

const TYPES = ["business-invoice", "cogs", "customer-receipt", "credit-note", "cogs-return", "customer-receipt-cancel", "customer-write-off"];
const mine = (d: PostingData) => pendingPostings(d).drafts.filter((x) => TYPES.includes(x.source.type));
const made = (d: PostingData) => mine(d).map((x) => `${x.source.type} ${x.date} ${x.lines.map((l) => (l.debit ? `Dr ${l.account} ${l.debit / 100}` : `Cr ${l.account} ${l.credit / 100}`)).join(", ")}`).sort();
const post = (d: PostingData): PostingData => ({ ...d, journals: [...d.journals, ...mine(d).map((x, i) => ({ ...x, number: `JE-${d.journals.length + i}`, periodId: "p", by: "u", at: "2026-12-28T10:00:00.000Z" }) as unknown as Journal)] });

const example = () =>
  world({
    taxInvoices: [invoice],
    creditNotes: [note],
    movements: [row("out", "2026-12-19", -100), row("back", "2026-12-21", 10, { kind: "sale-return", refType: "business-return", refId: "BO-000001-1-R1" })],
    customerReceipts: [money("rct-1", "2026-12-20", 5_000_000, { cancelled: { on: "2026-12-22", reason: "Bounced", by: "F" } }), money("rct-2", "2026-12-23", 2_560_000, { kind: "write-off", ledgerCode: "6600" })],
  });

describe("business sales posting", () => {
  it("posts the whole example once, both journals of a cancelled receipt included", async () => {
    const d = await example();
    expect(made(d)).toEqual([
      "business-invoice 2026-12-19 Dr 1200 84000, Cr 4020 80000, Cr 2200 2000, Cr 2210 2000",
      "cogs 2026-12-19 Dr 5000 32000, Cr 1300 32000",
      "cogs-return 2026-12-21 Dr 1300 3200, Cr 5000 3200",
      "credit-note 2026-12-21 Dr 4050 8000, Dr 2200 200, Dr 2210 200, Cr 1200 8400",
      "customer-receipt 2026-12-20 Dr 1100 50000, Cr 1200 50000",
      "customer-receipt-cancel 2026-12-22 Dr 1200 50000, Cr 1100 50000",
      "customer-write-off 2026-12-23 Dr 6600 25600, Cr 1200 25600",
    ]);
    expect(made(post(d))).toEqual([]);
  });

  it("posts the cost of a second delivery after a run in between", async () => {
    const first = post(await world({ movements: [row("a", "2026-12-19", -100)] }));
    const second = { ...first, movements: [...first.movements, row("b", "2026-12-19", -5, { refId: "BO-000001-2" })] };
    expect(made(second)).toEqual(["cogs 2026-12-19 Dr 5000 1600, Cr 1300 1600"]);
  });

  it("counts delivered pieces as sold, less returns, for a later landed cost", async () => {
    const d = post(await example());
    const lc = { receiptId: "rcp-s", lineWeights: { l1: 1 }, charges: [{ kind: "freight" as const, amount: 100, currency: "INR", payerCompanyId: "co-in", vendorName: "X" }] };
    const inputs = { ...d, landedCosts: [] };
    const split = landedSplit(inputs, costEvents(inputs).events, lc as never, "2026-12-21");
    expect("refusal" in split ? split : split.pieces("co-in")).toEqual({ gone: 90, total: 200 });
  });

  it("reads saved receipts and links an exception to receivables", async () => {
    await receiptRepo.createWithId("rct-000001", money("x", "2026-12-20", 100, { number: "RCT-000001" }));
    expect((await loadPostingData()).customerReceipts?.map((r) => r.number)).toContain("RCT-000001");
    expect(sourceHref("customer-write-off", "rct-000001")).toBe("/money/receivables");
  });
});
