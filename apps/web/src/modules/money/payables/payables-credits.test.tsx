// E13.6: apply a credit to an invoice, full settlement, refunds; posting only through the runner (ADR-183). Run with TZ=Asia/Kolkata.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fxSeed from "@/src/data/seed/fx.json";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { localToday } from "@enzi/domain/dates";
import { convertUnits, rateOn, type RateRow } from "@enzi/domain/finance/money";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { invoiceRepo } from "../../buying/invoices/data";
import { poRepo } from "../../buying/purchase-orders/data";
import { returnRepo } from "../../buying/returns/data";
import { fxRepo } from "../../buying/masters";
import { advanceRepo, recordAdvance } from "../advances/data";
import { journalRepo } from "../data";
import { postOpening } from "../opening/data";
import { closePeriod, reopenPeriod } from "../periods/data";
import { postNewEvents } from "../posting";
import { applyCreditNow, creditEventRepo, refundNow } from "./credits";
import { Payables } from "./page";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/payables"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));

const AT = "2026-12-19T04:30:00.000Z";
const FARAH: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const SUJITH: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: AT };
const KABIR: Ctx = { user: { id: "usr-kabir", name: "Kabir Menon", role: "designer" }, at: AT };
const RATES = fxSeed as RateRow[];
const ALL = { pageSize: 10_000 };
const IN_PO = "po-in-000204"; // Shree, received; INV-000005 ₹4,85,100.00 (1,500 × ₹308 + 5 %)
const SG_PO = "po-sg-000001";

const journals = async () => (await journalRepo.list(ALL)).items;
const ofSource = async (type: string, id?: string) => (await journals()).filter((j) => j.source !== "manual" && j.source.type === type && (id === undefined || j.source.id === id));
const ap = async (type: string, id: string) =>
  (await ofSource(type, id)).filter((j) => j.companyId === "co-sg").flatMap((j) => j.lines).filter((l) => l.account === "2000").reduce((s, l) => s + l.credit - l.debit, 0);
const mustOk = async (p: Promise<{ ok: true } | { ok: false; error: string }>) => {
  const r = await p;
  if (!r.ok) throw new Error(r.error);
};
const openBooks = async () => {
  for (const companyId of ["co-in", "co-sg"]) {
    const r = await postOpening(companyId, [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], FARAH);
    if (!r.ok) throw new Error(r.error);
  }
};
const acknowledge = (id: string) => returnRepo.update(id, { status: "acknowledged" });
const credited = (id: string, amount: number) => returnRepo.update(id, { supplierCredit: { ref: "SC-1", date: localToday(), amount } });
const advanceOn = async (poId: string, amount: number, paidOn = localToday()) => {
  const r = await recordAdvance({ poId, amount, paidOn }, FARAH);
  if (!r.ok) throw new Error(r.error);
  return r.advance;
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  vi.mocked(usePathname).mockReturnValue("/money/payables");
  await openBooks();
});
afterEach(() => vi.useRealTimers());

describe("applying a credit (R7)", () => {
  it("DN-000001 on INV-000005 links, leaves Open credits, and Payments due shows the net", async () => {
    await acknowledge("ret-dn-1");
    await mustOk(applyCreditNow("ret-dn-1", "inv-000005", FARAH));
    const dn = (await returnRepo.get("ret-dn-1"))!;
    expect(dn.appliedTo).toBe("inv-000005");
    expect(dn.status).toBe("acknowledged");
    expect((await invoiceRepo.get("inv-000005"))!.status).toBe("approved");
    expect(await creditEventRepo.list(ALL)).toMatchObject({ total: 0 });
    expect(await journals()).toHaveLength(2);

    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<Payables />, { wrapper: AppProviders });
    const due = await screen.findByRole("table", { name: "Payments due" });
    expect(await within(due).findByText("₹4,85,100.00 less ₹1,95,300.00 credits = ₹2,89,800.00")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Open credits" }), { button: 0 });
    expect(await screen.findByText("No open credits.")).toBeInTheDocument();
  });

  it("Payments due sorts by what is left to pay, with a credit taken off", async () => {
    await acknowledge("ret-dn-1");
    await mustOk(applyCreditNow("ret-dn-1", "inv-000005", FARAH));
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<Payables />, { wrapper: AppProviders });
    const due = await screen.findByRole("table", { name: "Payments due" });
    await within(due).findByText("₹4,85,100.00 less ₹1,95,300.00 credits = ₹2,89,800.00");
    const left = () => within(due).getAllByRole("row").slice(1).map((r) => Number(within(r).getAllByRole("cell")[3].textContent!.match(/[\d,]+\.\d\d/g)!.at(-1)!.replaceAll(",", "")));
    fireEvent.click(within(due).getByRole("button", { name: "Amount" }));
    if (within(due).getByRole("columnheader", { name: "Amount" }).getAttribute("aria-sort") === "descending") fireEvent.click(within(due).getByRole("button", { name: "Amount" }));
    expect(left().length).toBeGreaterThan(1);
    expect(left()).toEqual([...left()].sort((a, b) => a - b));
  });

  it("refuses a credit larger than what is left, an applied one and an invoice of another supplier, changing nothing", async () => {
    await acknowledge("ret-dn-1");
    await invoiceRepo.createWithId("inv-small", { number: "INV-SMALL", supplierRef: "S-1", poId: IN_PO, supplierId: "sup-shree", invoiceDate: "2026-12-01", dueDate: "2027-01-01", status: "approved", lines: [{ poLineId: "po-in-000204-l1", materialId: "x", uom: "m", qty: 100, rate: 308 }], history: [] } as never);
    const r = await applyCreditNow("ret-dn-1", "inv-small", FARAH);
    expect(r).toEqual({ ok: false, error: "DN-000001 (₹1,95,300.00) is more than the ₹32,340.00 left on INV-SMALL. Apply it to a larger invoice, take it in a payment run with more invoices, or record a refund." });
    expect(await applyCreditNow("ret-dn-1", "inv-000004", FARAH)).toEqual({ ok: false, error: "DN-000001 is from Shree Textiles Surat; INV-000004 is from PackCraft Bhiwandi." });
    expect((await returnRepo.get("ret-dn-1"))!.appliedTo).toBeUndefined();
    await mustOk(applyCreditNow("ret-dn-1", "inv-000005", FARAH));
    expect(await applyCreditNow("ret-dn-1", "inv-000005", FARAH)).toEqual({ ok: false, error: "DN-000001 is already applied to INV-000005." });
  });

  it("a double click applies once", async () => {
    await acknowledge("ret-dn-1");
    const both = await Promise.all([applyCreditNow("ret-dn-1", "inv-000005", FARAH), applyCreditNow("ret-dn-1", "inv-000005", FARAH)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect((await returnRepo.get("ret-dn-1"))!.history.filter((h) => h.text.includes("applied")).length).toBe(1);
  });

  it("sourcing-type roles are refused", async () => {
    await acknowledge("ret-dn-1");
    expect(await applyCreditNow("ret-dn-1", "inv-000005", KABIR)).toEqual({ ok: false, error: "Only finance or the founder can apply a credit." });
  });

  it("a full settlement of an unposted invoice is refused and nothing changes", async () => {
    await poRepo.update(IN_PO, { status: "partly-received", paymentTerms: "100% advance" });
    const adv = await advanceOn(IN_PO, 485100, "2026-12-09");
    const r = await applyCreditNow(adv.id, "inv-000005", FARAH);
    expect(r).toEqual({ ok: false, error: "Post the invoice first (Money › Overview → Post new events): INV-000005 has no payable in the books." });
    expect((await advanceRepo.get(adv.id))!.status).toBe("open");
    expect((await invoiceRepo.get("inv-000005"))!.status).toBe("approved");
    await postNewEvents(FARAH);
    await mustOk(applyCreditNow(adv.id, "inv-000005", FARAH));
  });

  it("an advance not yet in the books is refused with its own sentence", async () => {
    await poRepo.update(IN_PO, { status: "partly-received", paymentTerms: "100% advance" });
    await postNewEvents(FARAH);
    const adv = await advanceOn(IN_PO, 485100, "2026-12-09");
    expect(await applyCreditNow(adv.id, "inv-000005", FARAH)).toEqual({ ok: false, error: `${adv.number} is not in the books yet; post new events first.` });
  });
});

describe("full settlement through the runner", () => {
  it("an INR advance on an Indian PO, applied to its invoice, leaves the supplier's SG 2000 at nil with the FX on 6900", async () => {
    await poRepo.update(IN_PO, { status: "partly-received", paymentTerms: "100% advance" });
    const adv = await advanceOn(IN_PO, 485100, "2026-12-09");
    await postNewEvents(FARAH);
    await mustOk(applyCreditNow(adv.id, "inv-000005", FARAH));
    expect((await invoiceRepo.get("inv-000005"))!.status).toBe("paid");
    const used = (await advanceRepo.get(adv.id))!;
    expect(used.status).toBe("used");
    expect(used.appliedTo).toBe("inv-000005");
    expect(await ofSource("credit-settlement")).toHaveLength(0);

    const run = await postNewEvents(FARAH);
    expect(run.exceptions.filter((e) => e.sourceType === "credit-settlement")).toEqual([]);
    const invoiceSg = convertUnits(48510000, rateOn(RATES, "INR", "SGD", "2026-11-30")!);
    const advanceSg = convertUnits(48510000, rateOn(RATES, "INR", "SGD", "2026-12-09")!);
    expect(await ap("supplier-invoice", "inv-000005")).toBe(invoiceSg);
    expect(await ap("supplier-advance", adv.id)).toBe(-advanceSg);
    const fxMinor = invoiceSg - advanceSg;
    const [settlement] = await ofSource("credit-settlement", "inv-000005");
    const lines = settlement!.lines.map((l) => [l.account, l.debit, l.credit]);
    expect(lines).toEqual(fxMinor > 0 ? [["2000", fxMinor, 0], ["4900", 0, fxMinor]] : [["6900", -fxMinor, 0], ["2000", 0, -fxMinor]]);
    const net = (await ap("supplier-invoice", "inv-000005")) + (await ap("supplier-advance", adv.id)) + (await ap("credit-settlement", "inv-000005"));
    expect(net).toBe(0);
  });

  it("each new source posts once across two runner runs", async () => {
    await poRepo.update(IN_PO, { status: "partly-received", paymentTerms: "100% advance" });
    const adv = await advanceOn(IN_PO, 485100, "2026-12-09");
    await postNewEvents(FARAH);
    await mustOk(applyCreditNow(adv.id, "inv-000005", FARAH));
    const sg = await advanceOn(SG_PO, 1000);
    await postNewEvents(FARAH);
    await mustOk(refundNow(sg.id, localToday(), FARAH));
    await postNewEvents(FARAH);
    const again = await postNewEvents(FARAH);
    expect(again.posted).toBe(0);
    expect(await ofSource("credit-settlement")).toHaveLength(1);
    expect(await ofSource("vendor-refund")).toHaveLength(1);
  });

  it("a settlement with equal book values saves, posts nothing and raises no exception", async () => {
    await poRepo.update(SG_PO, { paymentTerms: "100% advance" });
    await invoiceRepo.createWithId("inv-eur", { number: "INV-EUR", supplierRef: "E-1", poId: SG_PO, supplierId: "sup-valbiella", invoiceDate: "2026-12-09", dueDate: "2027-01-09", status: "approved", lines: [{ poLineId: "po-sg-000001-l1", materialId: "mat-mrn-charcoal", uom: "kg", qty: 300, rate: 31 }], history: [] } as never);
    const adv = await advanceOn(SG_PO, 9765);
    await postNewEvents(FARAH);
    await mustOk(applyCreditNow(adv.id, "inv-eur", FARAH));
    const run = await postNewEvents(FARAH);
    expect(run.exceptions.filter((e) => e.sourceType === "credit-settlement")).toEqual([]);
    expect(await ofSource("credit-settlement")).toHaveLength(0);
    expect((await invoiceRepo.get("inv-eur"))!.status).toBe("paid");
  });
});

describe("refund (R8)", () => {
  it("CNR-000001 refunded today posts Dr 1100 / Cr 2000 at the same amount; with a better rate the gain is on 4900", async () => {
    await credited("ret-cnr-1", 991.2);
    await postNewEvents(FARAH);
    const booked = -(await ap("debit-note", "ret-cnr-1"));
    expect(booked).toBeGreaterThan(0);
    await fxRepo.create({ from: "SGD", to: "INR", rate: 40, date: localToday(), source: "test" } as never);
    await mustOk(refundNow("ret-cnr-1", localToday(), FARAH));
    const note = (await returnRepo.get("ret-cnr-1"))!;
    expect(note.status).toBe("settled");
    expect(note.history.at(-1)!.text).toBe(`Farah Khan recorded the supplier's refund of ₹991.20 on ${localToday()}.`);
    await postNewEvents(FARAH);
    const [refund] = await ofSource("vendor-refund", "ret-cnr-1");
    const bank = refund!.lines.find((l) => l.account === "1100")!.debit;
    expect(refund!.lines.find((l) => l.account === "2000")!.credit).toBe(booked);
    expect(bank).toBeGreaterThan(booked);
    expect(refund!.lines.find((l) => l.account === "4900")!.credit).toBe(bank - booked);
  });

  it("refunds an advance, marks it refunded, and refuses a future date, an unposted credit and a second refund", async () => {
    const adv = await advanceOn(SG_PO, 1000);
    expect(await refundNow(adv.id, localToday(), FARAH)).toEqual({ ok: false, error: `Post ${adv.number} first (Money › Overview → Post new events).` });
    await postNewEvents(FARAH);
    expect(await refundNow(adv.id, "2026-12-20", FARAH)).toEqual({ ok: false, error: "The refund date cannot be after today." });
    const both = await Promise.all([refundNow(adv.id, localToday(), FARAH), refundNow(adv.id, localToday(), FARAH)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect((await advanceRepo.get(adv.id))!.status).toBe("refunded");
    await postNewEvents(FARAH);
    const [refund] = await ofSource("vendor-refund", adv.id);
    expect(refund!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["1100", 144000, 0], ["2000", 0, 144000]]);
  });

  it("a credit applied to an invoice cannot be refunded", async () => {
    await acknowledge("ret-dn-1");
    await mustOk(applyCreditNow("ret-dn-1", "inv-000005", FARAH));
    expect(await refundNow("ret-dn-1", localToday(), FARAH)).toEqual({ ok: false, error: "DN-000001 is already applied to INV-000005." });
  });
});

describe("a closed month", () => {
  it("a refund dated in a closed month is saved, comes back as the standard exception, and posts after the period reopens", async () => {
    const adv = await advanceOn(SG_PO, 1000, "2026-11-10");
    await postNewEvents(FARAH);
    await mustOk(closePeriod("co-sg-2026-08", FARAH).then((r) => (r.ok ? { ok: true as const } : r)));
    await mustOk(refundNow(adv.id, "2026-11-20", FARAH));
    expect((await advanceRepo.get(adv.id))!.status).toBe("refunded");
    const run = await postNewEvents(FARAH);
    expect(run.exceptions.find((e) => e.sourceType === "vendor-refund")).toMatchObject({ sourceId: adv.id, companyId: "co-sg", date: "2026-11-20", href: "/money/payables" });
    expect(await ofSource("vendor-refund")).toHaveLength(0);
    await mustOk(reopenPeriod("co-sg-2026-08", "late refund", SUJITH).then((r) => (r.ok ? { ok: true as const } : r)));
    await postNewEvents(FARAH);
    expect(await ofSource("vendor-refund", adv.id)).toHaveLength(1);
  });
});

describe("the screen", () => {
  it("finance sees Apply and Refund on an open credit, the auditor sees the credit without them", async () => {
    await acknowledge("ret-dn-1");
    localStorage.setItem(SESSION_KEY, "usr-farah");
    const { unmount } = render(<Payables />, { wrapper: AppProviders });
    await screen.findByRole("table", { name: "Payments due" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Open credits" }), { button: 0 });
    const table = await screen.findByRole("table", { name: "Open credits" });
    const row = (await within(table).findByText("DN-000001")).closest("tr")!;
    expect(within(row).getByText("Debit note", { selector: "td" })).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Apply to an invoice" }));
    fireEvent.click(await screen.findByLabelText(/Invoice INV-000005/));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(async () => expect((await returnRepo.get("ret-dn-1"))!.appliedTo).toBe("inv-000005"));
    unmount();
    await returnRepo.update("ret-dn-2", { status: "acknowledged" });
    localStorage.setItem(SESSION_KEY, "usr-anil");
    render(<Payables />, { wrapper: AppProviders });
    await screen.findByRole("table", { name: "Payments due" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Open credits" }), { button: 0 });
    const t = await screen.findByRole("table", { name: "Open credits" });
    await within(t).findByText("DN-000002");
    expect(within(t).queryByRole("button", { name: /apply|refund/i })).not.toBeInTheDocument();
  });
});
