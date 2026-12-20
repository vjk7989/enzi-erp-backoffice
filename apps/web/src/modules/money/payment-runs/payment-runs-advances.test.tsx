// E13.5: an advance rides in the payment run of its order's invoice (R6). Posting only through the runner (ruling 3a).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { localToday } from "@enzi/domain/dates";
import fxSeed from "@/src/data/seed/fx.json";
import type { RateRow } from "@enzi/domain/finance/money";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { invoiceRepo } from "../../buying/invoices/data";
import { advanceRepo, recordAdvance } from "../advances/data";
import { journalRepo } from "../data";
import { postNewEvents } from "../posting";
import { approveRunNow, bankListNow, cancelRunNow, createRun, markPaidNow, runRepo } from "./data";

const AT = "2026-12-19T04:30:00.000Z";
const FARAH: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const SUJITH: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: AT };
const RATES = fxSeed as RateRow[];
const ALL = { pageSize: 10_000 };
const PO = "po-sg-000001";

const addInvoice = (id: string, qty = 300) =>
  invoiceRepo.createWithId(id, {
    number: id.toUpperCase(),
    supplierRef: "TV-2026-881",
    poId: PO,
    supplierId: "sup-valbiella",
    invoiceDate: "2026-12-09",
    dueDate: "2027-01-09",
    status: "approved",
    lines: [{ poLineId: "po-sg-000001-l1", materialId: "mat-mrn-charcoal", uom: "kg", qty, rate: 31 }],
    history: [{ at: AT, by: "Farah Khan", text: "Farah Khan approved the invoice." }],
  } as never);
const make = (invoiceIds: string[], creditNoteIds: string[] = []) =>
  createRun({ companyId: "co-sg", currency: "EUR", payDate: localToday(), items: [{ supplierId: "sup-valbiella", invoiceIds, creditNoteIds }] }, FARAH);
const runNumber = async () => (await runRepo.list(ALL)).items.sort((a, b) => b.number.localeCompare(a.number))[0]!;
const readyToPay = async (id: string) => {
  expect(await approveRunNow(id, SUJITH)).toEqual({ ok: true });
  expect((await bankListNow(id, FARAH)).ok).toBe(true);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("advance in a run", () => {
  it("takes ADV-000001, nets 4,720.50, pays with no FX line and marks the advance used", async () => {
    await addInvoice("inv-tv-881");
    expect((await recordAdvance({ poId: PO, amount: 5044.5, paidOn: localToday() }, FARAH)).ok).toBe(true);
    await postNewEvents(FARAH);
    const made = await make(["inv-tv-881"]);
    if (!made.ok) throw new Error(made.error);
    const run = (await runRepo.get(made.id))!;
    const adv = (await advanceRepo.list(ALL)).items[0]!;
    expect(run.items[0]!.creditNoteIds).toEqual([adv.id]);
    expect(run.items[0]!.amountMinor).toBe(472050);
    await readyToPay(made.id);
    expect(await markPaidNow(made.id, localToday(), RATES, FARAH)).toEqual({ ok: true });
    const used = (await advanceRepo.get(adv.id))!;
    expect(used.status).toBe("used");
    expect(used.history.at(-1)!.text).toBe(`Used in ${run.number}.`);
    expect((await invoiceRepo.get("inv-tv-881"))!.status).toBe("paid");
    const pay = (await journalRepo.list(ALL)).items.find((j) => j.source !== "manual" && j.source.type === "payment")!;
    expect(pay.lines.some((l) => l.account === "4900" || l.account === "6900")).toBe(false);
  });

  it("is refused, with nothing changed, when the advance has no journal yet", async () => {
    await addInvoice("inv-tv-881");
    await postNewEvents(FARAH);
    await recordAdvance({ poId: PO, amount: 5044.5, paidOn: localToday() }, FARAH);
    const made = await make(["inv-tv-881"]);
    if (!made.ok) throw new Error(made.error);
    await readyToPay(made.id);
    expect(await markPaidNow(made.id, localToday(), RATES, FARAH)).toEqual({ ok: false, error: "ADV-000001 is not in the books yet; post new events first." });
    expect((await runRepo.get(made.id))!.status).toBe("file-generated");
    expect((await advanceRepo.list(ALL)).items[0]!.status).toBe("open");
    expect((await invoiceRepo.get("inv-tv-881"))!.status).toBe("approved");
  });

  it("an advance larger than the chosen invoices stays out and open", async () => {
    await addInvoice("inv-small", 100);
    await recordAdvance({ poId: PO, amount: 5044.5, paidOn: localToday() }, FARAH);
    const made = await make(["inv-small"]);
    if (!made.ok) throw new Error(made.error);
    expect((await runRepo.get(made.id))!.items[0]!.creditNoteIds).toEqual([]);
    expect((await advanceRepo.list(ALL)).items[0]!.status).toBe("open");
  });

  it("cancelling the run frees the advance for the next run", async () => {
    await addInvoice("inv-tv-881");
    await recordAdvance({ poId: PO, amount: 5044.5, paidOn: localToday() }, FARAH);
    const first = await make(["inv-tv-881"]);
    if (!first.ok) throw new Error(first.error);
    expect(await cancelRunNow(first.id, FARAH)).toEqual({ ok: true });
    const again = await make(["inv-tv-881"]);
    if (!again.ok) throw new Error(again.error);
    expect((await runRepo.get(again.id))!.items[0]!.creditNoteIds).toHaveLength(1);
    expect((await runNumber()).id).toBe(again.id);
  });
});
