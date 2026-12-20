// E13.5 edges: advances in payment runs (R6, ADR-180). Advances post only through the runner (ruling 3a / ADR-183), so a run
// that holds an advance with no journal yet is refused at "Mark paid" and nothing changes.
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fxSeed from "@/src/data/seed/fx.json";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { localToday } from "@enzi/domain/dates";
import type { RateRow } from "@enzi/domain/finance/money";
import { openCredits } from "@enzi/domain/finance/payables";
import type { Advance } from "@enzi/domain/finance/supplier-advance";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { invoiceRepo } from "../../buying/invoices/data";
import { advanceRepo, recordAdvance } from "../advances/data";
import { journalRepo } from "../data";
import { postNewEvents } from "../posting";
import { approveRunNow, bankListNow, cancelRunNow, createRun, markPaidNow, runRepo, toPayableAdvance } from "./data";
import { RunDetail } from "./detail";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/payment-runs"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const AT = "2026-12-19T04:30:00.000Z";
const FINANCE: Ctx = { user: { id: "usr-farah", name: "Finance User", role: "finance" }, at: AT };
const FOUNDER: Ctx = { user: { id: "usr-sujith", name: "Founder User", role: "founder" }, at: AT };
const RATES = fxSeed as RateRow[];
const ALL = { pageSize: 10_000 } as const;
const PO = "po-sg-000001";

const addInvoice = (id: string, qty = 300) =>
  invoiceRepo.createWithId(id, {
    number: id.toUpperCase(),
    supplierRef: `REF-${id}`,
    poId: PO,
    supplierId: "sup-valbiella",
    invoiceDate: "2026-12-09",
    dueDate: "2027-01-09",
    status: "approved",
    lines: [{ poLineId: "po-sg-000001-l1", materialId: "mat-mrn-charcoal", uom: "kg", qty, rate: 31 }],
    history: [{ at: AT, by: "Finance User", text: "Finance User approved the invoice." }],
  } as never);
const advance = async () => {
  const r = await recordAdvance({ poId: PO, amount: 5044.5, paidOn: localToday() }, FINANCE);
  if (!r.ok) throw new Error(r.error);
  return r.advance;
};
const make = async (invoiceIds: string[], creditNoteIds: string[] = []) => {
  const r = await createRun({ companyId: "co-sg", currency: "EUR", payDate: localToday(), items: [{ supplierId: "sup-valbiella", invoiceIds, creditNoteIds }] }, FINANCE);
  if (!r.ok) throw new Error(r.error);
  return (await runRepo.get(r.id))!;
};
const readyToPay = async (id: string) => {
  expect(await approveRunNow(id, FOUNDER)).toEqual({ ok: true });
  expect((await bankListNow(id, FINANCE)).ok).toBe(true);
};
const journals = async () => (await journalRepo.list(ALL)).items;
const paymentJournals = async () => (await journals()).filter((j) => j.source !== "manual" && j.source.type === "payment");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("toPayableAdvance", () => {
  const base: Advance = {
    id: "adv-000007",
    number: "ADV-000007",
    poId: "po-x",
    supplierId: "sup-x",
    currency: "EUR",
    amount: 1234.56,
    paidOn: "2026-12-10",
    status: "open",
    appliedTo: "inv-x",
    history: [],
  } as unknown as Advance;

  it("maps an open advance to an acknowledged advance credit in minor units, keeping its PO and applied invoice", () => {
    expect(toPayableAdvance(base)).toEqual({
      id: "adv-000007",
      number: "ADV-000007",
      supplierId: "sup-x",
      type: "advance",
      status: "acknowledged",
      raisedOn: "2026-12-10",
      currency: "EUR",
      totalMinor: 123456,
      poId: "po-x",
      appliedTo: "inv-x",
    });
  });

  it.each([["used"], ["refunded"]] as const)("maps a %s advance to settled, so it is no open credit", (status) => {
    const n = toPayableAdvance({ ...base, status, appliedTo: undefined });
    expect(n.status).toBe("settled");
    expect(openCredits([n], [])).toEqual([]);
  });
});

describe("makeRun with stored advances", () => {
  it("an advance already held by a draft run is not taken again by the next run of the same PO", async () => {
    await addInvoice("inv-one");
    await addInvoice("inv-two");
    const adv = await advance();
    const first = await make(["inv-one"]);
    expect(first.items[0]!.creditNoteIds).toEqual([adv.id]);
    const second = await make(["inv-two"]);
    expect(second.items[0]!.creditNoteIds).toEqual([]);
    expect(second.items[0]!.amountMinor).toBe(976500);
  });

  it.each([["used"], ["refunded"]] as const)("a %s advance is not taken", async (status) => {
    await addInvoice("inv-one");
    const adv = await advance();
    await advanceRepo.update(adv.id, { status });
    expect((await make(["inv-one"])).items[0]!.creditNoteIds).toEqual([]);
  });

  it("cancelling the run frees the advance: open, and listed as an open credit again", async () => {
    await addInvoice("inv-one");
    const adv = await advance();
    const run = await make(["inv-one"]);
    const asCredit = async () => openCredits([toPayableAdvance((await advanceRepo.get(adv.id))!)], (await runRepo.list(ALL)).items).map((n) => n.id);
    expect(await asCredit()).toEqual([]);
    expect(await cancelRunNow(run.id, FINANCE)).toEqual({ ok: true });
    expect((await advanceRepo.get(adv.id))!.status).toBe("open");
    expect(await asCredit()).toEqual([adv.id]);
  });
});

describe("markPaidNow with an advance", () => {
  it("refuses an advance with no journal yet with the exact sentence, and changes no run, advance, invoice or journal", async () => {
    await addInvoice("inv-one");
    await postNewEvents(FINANCE);
    const adv = await advance();
    const run = await make(["inv-one"]);
    await readyToPay(run.id);
    const before = { run: await runRepo.get(run.id), adv: await advanceRepo.get(adv.id), inv: await invoiceRepo.get("inv-one"), journals: await journals() };
    expect(await markPaidNow(run.id, localToday(), RATES, FINANCE)).toEqual({ ok: false, error: "ADV-000001 is not in the books yet; post new events first." });
    expect(await runRepo.get(run.id)).toEqual(before.run);
    expect(await advanceRepo.get(adv.id)).toEqual(before.adv);
    expect(await invoiceRepo.get("inv-one")).toEqual(before.inv);
    expect(await journals()).toEqual(before.journals);
  });

  it("after post new events it pays S$6,797.52 once with no FX line, marks the advance used once; a second pay changes nothing", async () => {
    await addInvoice("inv-one");
    const adv = await advance();
    await postNewEvents(FINANCE);
    const run = await make(["inv-one"]);
    expect(run.items[0]!.amountMinor).toBe(472050);
    await readyToPay(run.id);
    expect(await markPaidNow(run.id, localToday(), RATES, FINANCE)).toEqual({ ok: true });

    const pays = await paymentJournals();
    expect(pays).toHaveLength(1);
    const lines = pays[0]!.lines;
    expect(lines.some((l) => l.account === "4900" || l.account === "6900")).toBe(false);
    expect(lines.filter((l) => l.account === "1100").reduce((s, l) => s + l.credit, 0)).toBe(679752);
    const used = (await advanceRepo.get(adv.id))!;
    expect(used.status).toBe("used");
    expect(used.history.filter((h) => h.text === `Used in ${run.number}.`)).toHaveLength(1);

    const again = await markPaidNow(run.id, localToday(), RATES, FINANCE);
    expect(again.ok).toBe(false);
    expect(await paymentJournals()).toHaveLength(1);
    expect((await advanceRepo.get(adv.id))!.history).toEqual(used.history);
  });
});

describe("run detail Credits column", () => {
  it("shows the advance number in the run's Credits cell", async () => {
    await addInvoice("inv-one");
    await advance();
    const run = await make(["inv-one"]);
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<RunDetail id={run.id} />, { wrapper: AppProviders });
    const cell = await screen.findByRole("cell", { name: "ADV-000001" });
    expect(within(cell.closest("tr")!).getByText("INV-ONE")).toBeInTheDocument();
  });
});
