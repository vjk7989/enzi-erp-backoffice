import { beforeEach, describe, expect, it, vi } from "vitest";

import { customerStatementRows, openInvoices, owedMinor } from "@enzi/domain/finance/receivables";
import { runningStatement } from "@enzi/domain/finance/vendor-statement";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { creditNoteRepo, issueCreditNote, issueTaxInvoice, taxInvoiceRepo } from "../../selling/tax-invoices/data";
import { cancelReceipt, receiptRepo, saveReceipt, splitReceipt, writeOff, type ReceiptInput } from "./data";

const AT = "2026-12-19T04:30:00.000Z";
const as = (role: string): Ctx => ({ user: { id: `usr-${role}`, name: role, role } as Ctx["user"], at: AT });
const finance = as("finance");
const founder = as("founder");
const ALL = { pageSize: 1_000_000 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
});

/** 100 tees at 800 without GST, 5%: 84,000 (section 4). */
const invoice = (n = 1, customerId = "c1") =>
  issueTaxInvoice({
    series: "B", locationId: "loc-bhiwandi", date: "2026-12-19", recipient: { name: "Sample Traders", address: "1 Test Road" }, placeOfSupplyState: "MH",
    lines: [{ skuId: "sku-1", hsn: "6109", description: "Tee", qty: 100, unitPrice: 800 }], refType: "business-delivery", refId: `BO-00000${n}-1`, netPrices: true, customerId, dueOn: "2027-01-18",
  });
const input = (amountMinor: number, uses: Record<string, number> = {}, extra: Partial<ReceiptInput> = {}): ReceiptInput => ({
  customerId: "c1", on: "2026-12-19", amountMinor, ledgerCode: "1100", allocations: Object.entries(uses).map(([invoiceId, a]) => ({ invoiceId, amountMinor: a })), ...extra,
});
const stored = async () => (await receiptRepo.list(ALL)).items;
async function figures(today = "2026-12-19") {
  const [invoices, notes, receipts] = [(await taxInvoiceRepo.list(ALL)).items, (await creditNoteRepo.list(ALL)).items, await stored()];
  const open = openInvoices(invoices, notes, receipts, today);
  return {
    open: Object.fromEntries(open.map((i) => [i.id, i.openMinor])),
    owed: owedMinor("c1", open, receipts),
    closing: runningStatement(customerStatementRows("c1", invoices, notes, receipts), "2026-04-01", today, "debit").closing,
  };
}

describe("section 4 on stored documents", () => {
  it("84,000 less 50,000 less 10 pieces back leaves 25,600, written off to zero, and open again when the founder cancels it", async () => {
    const a = await invoice();
    expect((await saveReceipt(input(5_000_000, { [a.id]: 5_000_000 }), finance)).ok).toBe(true);
    await issueCreditNote(a, [{ skuId: "sku-1", hsn: "6109", description: "Tee", qty: 10, unitPrice: 800 }], "2026-12-19");
    expect(await figures()).toEqual({ open: { [a.id]: 2_560_000 }, owed: 2_560_000, closing: 2_560_000 });

    const w = await writeOff(a.id, " Closed down ", founder);
    expect(w).toMatchObject({ ok: true, receipt: { number: "RCT-000002", kind: "write-off", customerId: "c1", on: "2026-12-19", amountMinor: 2_560_000, ledgerCode: "6600", note: "Closed down" } });
    expect(await figures()).toEqual({ open: { [a.id]: 0 }, owed: 0, closing: 0 });
    expect((await writeOff(a.id, "Again", founder)).ok).toBe(false);

    expect((await cancelReceipt("rct-000002", "They paid after all", finance)).ok).toBe(false);
    expect((await cancelReceipt("rct-000002", "  ", founder)).ok).toBe(false);
    expect((await figures()).owed).toBe(0);
    expect((await cancelReceipt("rct-000002", "They paid after all", founder)).ok).toBe(true);
    expect(await figures()).toEqual({ open: { [a.id]: 2_560_000 }, owed: 2_560_000, closing: 2_560_000 });
  });
});

describe("two saves at once", () => {
  it("a double click saves one receipt, one write-off and one split", async () => {
    const a = await invoice();
    const b = await invoice(2, "c2"); // another customer: c1 has unused money, which would stop a write-off
    const same = input(1_000_000);
    const [x, y] = await Promise.all([saveReceipt(same, finance), saveReceipt({ ...same }, finance)]);
    expect(x.ok && y.ok && x.receipt.id === y.receipt.id).toBe(true);
    await Promise.all([1, 2].map(() => splitReceipt("rct-000001", [{ invoiceId: a.id, amountMinor: 400_000 }], finance)));
    await Promise.all([1, 2].map(() => writeOff(b.id, "Closed", founder)));
    const rows = await stored();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === "rct-000001")!.allocations).toEqual([{ invoiceId: a.id, amountMinor: 400_000 }]);
    expect((await figures()).open).toEqual({ [a.id]: 8_000_000, [b.id]: 0 });
  });

  it("two receipts split at once, or a receipt against a write-off, never overfill the invoice", async () => {
    const a = await invoice();
    await saveReceipt(input(6_000_000, {}, { reference: "one" }), finance);
    await saveReceipt(input(6_000_000, {}, { reference: "two" }), finance);
    const splits = await Promise.all(["rct-000001", "rct-000002"].map((id) => splitReceipt(id, [{ invoiceId: a.id, amountMinor: 6_000_000 }], finance)));
    expect(splits.map((r) => r.ok)).toEqual([true, false]);
    // The second receipt's money is unused and would stop the write-off, so it is cancelled and a new receipt races instead.
    expect((await cancelReceipt("rct-000002", "Bounced", finance)).ok).toBe(true);
    const race = await Promise.all([writeOff(a.id, "Closed", founder), saveReceipt(input(2_400_000, { [a.id]: 2_400_000 }), finance)]);
    expect(race.map((r) => r.ok)).toEqual([true, false]);
    expect((await figures()).open[a.id]).toBe(0);
  });
});

describe("splitting unused money later", () => {
  it("adds to what the receipt already covers, up to the money and the invoice, to the paisa", async () => {
    const a = await invoice();
    const b = await invoice(2);
    await saveReceipt(input(9_000_000, { [a.id]: 5_000_000 }), finance);
    const split = (id: string, amountMinor: number) => splitReceipt("rct-000001", [{ invoiceId: id, amountMinor }], finance);
    expect((await split(a.id, 3_400_001)).ok).toBe(false);
    expect((await split(b.id, 4_000_001)).ok).toBe(false);
    expect((await split(a.id, -1)).ok).toBe(false);
    expect((await stored())[0].allocations).toEqual([{ invoiceId: a.id, amountMinor: 5_000_000 }]);
    expect((await split(a.id, 3_400_000)).ok).toBe(true);
    expect((await split(b.id, 600_000)).ok).toBe(true);
    expect((await figures()).open).toEqual({ [a.id]: 0, [b.id]: 7_800_000 });
    expect((await split(b.id, 1)).ok).toBe(false);
  });

  it("refuses another customer's invoice, a write-off, a cancelled or unknown receipt, and a person without the right", async () => {
    const a = await invoice();
    const other = await invoice(2, "c2");
    await saveReceipt(input(1_000_000), finance);
    const to = (id: string) => [{ invoiceId: id, amountMinor: 100 }];
    expect((await splitReceipt("rct-000001", to(other.id), finance)).ok).toBe(false);
    expect((await splitReceipt("rct-000001", to(a.id), as("support"))).ok).toBe(false);
    expect((await splitReceipt("rct-000009", to(a.id), finance)).ok).toBe(false);
    await writeOff(other.id, "Closed", founder);
    expect((await splitReceipt("rct-000002", to(a.id), founder)).ok).toBe(false);
    await cancelReceipt("rct-000001", "Bounced", finance);
    expect((await splitReceipt("rct-000001", to(a.id), finance)).ok).toBe(false);
    expect((await figures()).open[a.id]).toBe(8_400_000);
  });
});

describe("cancelling and refusing", () => {
  it("a bounced cheque opens every invoice it covered, keeps its links, and is cancelled once", async () => {
    const a = await invoice();
    const b = await invoice(2);
    await saveReceipt(input(10_000_000, { [a.id]: 8_400_000, [b.id]: 1_000_000 }), finance);
    expect(await figures()).toEqual({ open: { [a.id]: 0, [b.id]: 7_400_000 }, owed: 6_800_000, closing: 6_800_000 });
    expect((await cancelReceipt("rct-000001", "Bounced", as("auditor"))).ok).toBe(false);
    expect((await cancelReceipt("rct-000001", "", finance)).ok).toBe(false);

    vi.setSystemTime(new Date("2026-12-21T04:30:00.000Z"));
    expect((await cancelReceipt("rct-000001", " Bounced ", finance)).ok).toBe(true);
    expect((await cancelReceipt("rct-000001", "Twice", finance)).ok).toBe(false);
    const [r] = await stored();
    expect(r.cancelled).toEqual({ on: "2026-12-21", reason: "Bounced", by: "finance" });
    expect(r.allocations).toHaveLength(2);
    // Until the 21st the money counts; on the 21st the statement goes up again.
    expect((await figures("2026-12-20")).closing).toBe(6_800_000);
    expect(await figures("2026-12-21")).toEqual({ open: { [a.id]: 8_400_000, [b.id]: 8_400_000 }, owed: 16_800_000, closing: 16_800_000 });
  });

  it("a refusal saves nothing and uses no number, and the next save still works", async () => {
    const a = await invoice();
    for (const bad of [input(0), input(100, { [a.id]: 101 }), input(100, {}, { ledgerCode: "1150" }), input(100, {}, { on: "2026-12-20" })]) expect((await saveReceipt(bad, finance)).ok).toBe(false);
    expect((await saveReceipt(input(100), as("warehouse"))).ok).toBe(false);
    expect((await writeOff(a.id, "", founder)).ok).toBe(false);
    expect((await writeOff("gone", "Closed", founder)).ok).toBe(false);
    expect(await stored()).toEqual([]);
    expect(await saveReceipt(input(100), finance)).toMatchObject({ ok: true, receipt: { number: "RCT-000001" } });
  });

  it("just after midnight in India the new day counts, for the receipt and for the write-off", async () => {
    vi.setSystemTime(new Date("2026-12-19T18:45:00.000Z")); // 20 December, 00:15
    const a = await invoice(1, "c2"); // not c1, whose unused money below would stop the write-off
    expect((await saveReceipt(input(100, {}, { on: "2026-12-20" }), finance)).ok).toBe(true);
    expect((await saveReceipt(input(100, {}, { on: "2026-12-21" }), finance)).ok).toBe(false);
    expect(await writeOff(a.id, "Closed", founder)).toMatchObject({ ok: true, receipt: { on: "2026-12-20", amountMinor: 8_400_000 } });
  });
});

describe("write-off beside unused money (ruling, E26.9)", () => {
  it("one unused paisa stops it, also when that money is saved at the same moment; nothing is stored", async () => {
    const a = await invoice();
    const race = await Promise.all([saveReceipt(input(5_000_001, { [a.id]: 5_000_000 }), finance), writeOff(a.id, "Closed", founder)]);
    expect(race.map((r) => r.ok)).toEqual([true, false]);
    expect(await stored()).toHaveLength(1);
    expect((await splitReceipt("rct-000001", [{ invoiceId: a.id, amountMinor: 1 }], finance)).ok).toBe(true);
    expect(await writeOff(a.id, "Closed", founder)).toMatchObject({ ok: true, receipt: { amountMinor: 3_399_999 } });
  });

  it("another customer's advance and a cancelled receipt do not stop it", async () => {
    const a = await invoice();
    await saveReceipt(input(100, {}, { customerId: "c2" }), finance);
    await saveReceipt(input(200), finance);
    await cancelReceipt("rct-000002", "Bounced", finance);
    expect(await writeOff(a.id, "Closed", founder)).toMatchObject({ ok: true, receipt: { amountMinor: 8_400_000 } });
  });
});
