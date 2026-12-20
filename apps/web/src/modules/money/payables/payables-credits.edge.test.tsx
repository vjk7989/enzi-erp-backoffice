// E13.6 edge tests: apply, settle and refund save records only; the runner posts credit-settlement and vendor-refund (ruling 3a, ADR-183).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { localToday } from "@enzi/domain/dates";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { invoiceRepo } from "../../buying/invoices/data";
import { poRepo } from "../../buying/purchase-orders/data";
import { returnRepo } from "../../buying/returns/data";
import { advanceRepo, recordAdvance } from "../advances/data";
import { journalRepo } from "../data";
import { postOpening } from "../opening/data";
import { closePeriod, reopenPeriod } from "../periods/data";
import { postNewEvents, sourceHref } from "../posting";
import { applyCreditNow, creditEventRepo, refundNow } from "./credits";
import { Payables } from "./page";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/payables"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));

const AT = "2026-12-19T04:30:00.000Z";
const FIN: Ctx = { user: { id: "usr-farah", name: "Finance User", role: "finance" }, at: AT };
const BOSS: Ctx = { user: { id: "usr-sujith", name: "Founder User", role: "founder" }, at: AT };
const ALL = { pageSize: 10_000 };
const IN_PO = "po-in-000204"; // INV-000005 ₹4,85,100.00, invoice date 2026-11-30
const SG_PO = "po-sg-000001"; // EUR
const NOV_SG = "co-sg-2026-08";

const journals = async () => (await journalRepo.list(ALL)).items;
const ofSource = async (type: string, id?: string) => (await journals()).filter((j) => j.source !== "manual" && j.source.type === type && (id === undefined || j.source.id === id));
/** Net credit on SG 2000 from one source. */
const ap = async (type: string, id: string) =>
  (await ofSource(type, id)).filter((j) => j.companyId === "co-sg").flatMap((j) => j.lines).filter((l) => l.account === "2000").reduce((s, l) => s + l.credit - l.debit, 0);
const mustOk = async (p: Promise<{ ok: boolean; error?: string }>) => {
  const r = await p;
  if (!r.ok) throw new Error(r.error);
};
const openBooks = async () => {
  for (const companyId of ["co-in", "co-sg"]) {
    const r = await postOpening(companyId, [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], FIN);
    if (!r.ok) throw new Error(r.error);
  }
};
const advanceOn = async (poId: string, amount: number, paidOn = localToday()) => {
  const r = await recordAdvance({ poId, amount, paidOn }, FIN);
  if (!r.ok) throw new Error(r.error);
  return r.advance;
};
const advancePo = () => poRepo.update(IN_PO, { status: "partly-received", paymentTerms: "100% advance" });
const acknowledge = (id: string) => returnRepo.update(id, { status: "acknowledged" });
const tomorrow = () => new Date(Date.parse(`${localToday()}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const eurInvoice = () =>
  invoiceRepo.createWithId("inv-eur", { number: "INV-EUR", supplierRef: "E-1", poId: SG_PO, supplierId: "sup-valbiella", invoiceDate: "2026-12-09", dueDate: "2027-01-09", status: "approved", lines: [{ poLineId: "po-sg-000001-l1", materialId: "mat-mrn-charcoal", uom: "kg", qty: 300, rate: 31 }], history: [] } as never);
const openCredits = async (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  render(<Payables />, { wrapper: AppProviders });
  await screen.findByRole("table", { name: "Payments due" });
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Open credits" }), { button: 0 });
  return screen.findByRole("table", { name: "Open credits" });
};
const rowOf = async (table: HTMLElement, text: string) => (await within(table).findByText(text)).closest("tr")!;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  vi.mocked(usePathname).mockReturnValue("/money/payables");
  await openBooks();
});
afterEach(() => vi.useRealTimers());

describe("ruling 2: an INR advance on an Indian PO settles in the SG book", () => {
  it("pins the numbers: invoice S$7,774.04, advance S$7,824.19, loss S$50.15 on 6900, SG 2000 net nil; a paid invoice takes no more credit", async () => {
    await advancePo();
    const adv = await advanceOn(IN_PO, 485100, "2026-12-09");
    await postNewEvents(FIN);
    await mustOk(applyCreditNow(adv.id, "inv-000005", FIN));
    await postNewEvents(FIN);
    expect(await ap("supplier-invoice", "inv-000005")).toBe(777404); // ₹4,85,100.00 / 62.4 (1 Nov rate)
    expect(await ap("supplier-advance", adv.id)).toBe(-782419); // ₹4,85,100.00 / 62 (8 Dec rate)
    const settle = await ofSource("credit-settlement", "inv-000005");
    expect(settle).toHaveLength(1);
    expect(settle[0]!.companyId).toBe("co-sg");
    expect(settle[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["6900", 5015, 0], ["2000", 0, 5015]]);
    expect((await ofSource("credit-settlement")).every((j) => j.companyId === "co-sg")).toBe(true);
    const net = (await ap("supplier-invoice", "inv-000005")) + (await ap("supplier-advance", adv.id)) + (await ap("credit-settlement", "inv-000005"));
    expect(net).toBe(0);
    await acknowledge("ret-dn-1");
    expect(await applyCreditNow("ret-dn-1", "inv-000005", FIN)).toEqual({ ok: false, error: "INV-000005 is paid; only an approved invoice takes a credit." });
  });
});

describe("R7 applying more than one credit", () => {
  it("two partial credits: Payments due shows the sum, and nothing is posted or queued for the runner", async () => {
    await advancePo();
    await acknowledge("ret-dn-1");
    const adv = await advanceOn(IN_PO, 1000, "2026-12-09");
    await mustOk(applyCreditNow("ret-dn-1", "inv-000005", FIN));
    await mustOk(applyCreditNow(adv.id, "inv-000005", FIN));
    expect((await advanceRepo.get(adv.id))!).toMatchObject({ status: "open", appliedTo: "inv-000005" });
    expect((await creditEventRepo.list(ALL)).total).toBe(0);
    expect(await ofSource("credit-settlement")).toHaveLength(0);
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<Payables />, { wrapper: AppProviders });
    const due = await screen.findByRole("table", { name: "Payments due" });
    expect(await within(due).findByText("₹4,85,100.00 less ₹1,96,300.00 credits = ₹2,88,800.00")).toBeInTheDocument();
  });

  it("a debit note plus an advance that together cover the invoice settle it: paid, settled, used, one event with both credits, SG 2000 nil after the run", async () => {
    await advancePo();
    await acknowledge("ret-dn-1");
    const adv = await advanceOn(IN_PO, 289800, "2026-12-09");
    await postNewEvents(FIN);
    await mustOk(applyCreditNow("ret-dn-1", "inv-000005", FIN));
    expect((await invoiceRepo.get("inv-000005"))!.status).toBe("approved");
    await mustOk(applyCreditNow(adv.id, "inv-000005", FIN));
    expect((await invoiceRepo.get("inv-000005"))!.status).toBe("paid");
    expect((await returnRepo.get("ret-dn-1"))!.status).toBe("settled");
    expect((await advanceRepo.get(adv.id))!.status).toBe("used");
    const events = (await creditEventRepo.list(ALL)).items;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ id: "settle-inv-000005", kind: "settlement", subjectId: "inv-000005", date: localToday() });
    expect([...events[0]!.creditIds].sort()).toEqual(["ret-dn-1", adv.id].sort());
    expect(await ofSource("credit-settlement")).toHaveLength(0);
    const run = await postNewEvents(FIN);
    expect(run.exceptions.filter((e) => e.sourceType === "credit-settlement")).toEqual([]);
    const net = (await ap("supplier-invoice", "inv-000005")) + (await ap("debit-note", "ret-dn-1")) + (await ap("supplier-advance", adv.id)) + (await ap("credit-settlement", "inv-000005"));
    expect(net).toBe(0);
  });

  it("all or nothing: a settling apply with an earlier credit not in the books changes no record", async () => {
    await advancePo();
    const adv = await advanceOn(IN_PO, 289800, "2026-12-09");
    await postNewEvents(FIN); // the invoice and the advance post; DN-000001 is still raised, so it does not
    await acknowledge("ret-dn-1");
    await mustOk(applyCreditNow("ret-dn-1", "inv-000005", FIN));
    const before = (await returnRepo.get("ret-dn-1"))!;
    expect(await applyCreditNow(adv.id, "inv-000005", FIN)).toEqual({
      ok: false,
      error: "Post the debit note first (Money › Overview → Post new events): DN-000001 has no entry in the books.",
    });
    expect((await invoiceRepo.get("inv-000005"))!.status).toBe("approved");
    expect(await returnRepo.get("ret-dn-1")).toEqual(before);
    const a = (await advanceRepo.get(adv.id))!;
    expect(a.status).toBe("open");
    expect(a.appliedTo).toBeUndefined();
    expect((await creditEventRepo.list(ALL)).total).toBe(0);
  });
});

describe("concurrency", () => {
  it("an apply and a refund of the same credit at once: only the first acts", async () => {
    await eurInvoice();
    const adv = await advanceOn(SG_PO, 1000);
    await postNewEvents(FIN);
    const [applied, refunded] = await Promise.all([applyCreditNow(adv.id, "inv-eur", FIN), refundNow(adv.id, localToday(), FIN)]);
    expect(applied).toEqual({ ok: true });
    expect(refunded).toEqual({ ok: false, error: `${adv.number} is already applied to INV-EUR.` });
    expect((await advanceRepo.get(adv.id))!).toMatchObject({ status: "open", appliedTo: "inv-eur" });
    expect((await creditEventRepo.list(ALL)).total).toBe(0);
  });
});

describe("runner sources (ruling 3a)", () => {
  it("two refunds post once each under distinct source keys, and a second run posts nothing", async () => {
    const a1 = await advanceOn(SG_PO, 1000);
    const a2 = await advanceOn(SG_PO, 500);
    await postNewEvents(FIN);
    await mustOk(refundNow(a1.id, localToday(), FIN));
    await mustOk(refundNow(a2.id, localToday(), FIN));
    expect((await creditEventRepo.list(ALL)).items.map((e) => e.id).sort()).toEqual([`refund-${a1.id}`, `refund-${a2.id}`].sort());
    expect(await ofSource("vendor-refund")).toHaveLength(0);
    await postNewEvents(FIN);
    const again = await postNewEvents(FIN);
    expect(again.posted).toBe(0);
    const refunds = await ofSource("vendor-refund");
    expect(refunds).toHaveLength(2);
    expect(refunds.map((j) => (j.source === "manual" ? "" : j.source.key)).sort()).toEqual([`vendor-refund:${a1.id}`, `vendor-refund:${a2.id}`].sort());
    expect(refunds.every((j) => j.companyId === "co-sg")).toBe(true);
  });

  it("a credit-note refund dated in a closed month is saved, is the standard exception, and posts after the month reopens", async () => {
    await returnRepo.update("ret-cnr-1", { supplierCredit: { ref: "SC-9", date: "2026-11-15", amount: 991.2 } });
    await postNewEvents(FIN);
    const closed = await closePeriod(NOV_SG, FIN);
    if (!closed.ok) throw new Error(closed.error);
    await mustOk(refundNow("ret-cnr-1", "2026-11-20", FIN));
    expect((await returnRepo.get("ret-cnr-1"))!.status).toBe("settled");
    const run = await postNewEvents(FIN);
    expect(run.exceptions.find((e) => e.sourceType === "vendor-refund")).toMatchObject({ sourceId: "ret-cnr-1", companyId: "co-sg", date: "2026-11-20", href: "/money/payables" });
    expect(await ofSource("vendor-refund")).toHaveLength(0);
    const reopened = await reopenPeriod(NOV_SG, "late refund", BOSS);
    if (!reopened.ok) throw new Error(reopened.error);
    await postNewEvents(FIN);
    const posted = await ofSource("vendor-refund", "ret-cnr-1");
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ companyId: "co-sg", date: "2026-11-20" });
  });

  it("both new sources link to Money › Payables", () => {
    expect(sourceHref("credit-settlement", "inv-000005")).toBe("/money/payables");
    expect(sourceHref("vendor-refund", "ret-cnr-1")).toBe("/money/payables");
  });
});

describe("the Payables screen", () => {
  it("the founder gets both actions; Apply offers only this supplier's invoices in this currency and stays disabled until one is chosen", async () => {
    await acknowledge("ret-dn-1");
    await acknowledge("ret-dn-2");
    const table = await openCredits("usr-sujith");
    const row = await rowOf(table, "DN-000001");
    expect(within(row).getByRole("button", { name: "Record a refund" })).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Apply to an invoice" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByRole("radio")).toHaveLength(1);
    expect(within(dialog).getByLabelText(/Invoice INV-000005/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Apply" })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Not yet" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.click(within(await rowOf(table, "DN-000002")).getByRole("button", { name: "Apply to an invoice" }));
    const none = await screen.findByRole("dialog");
    expect(within(none).getByText("No invoice of this supplier is due in EUR.")).toBeInTheDocument();
    expect(within(none).getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("the refund dialog refuses a future date, then an unposted credit, and saving after posting writes no journal until the runner", async () => {
    await acknowledge("ret-dn-1");
    const table = await openCredits("usr-farah");
    fireEvent.click(within(await rowOf(table, "DN-000001")).getByRole("button", { name: "Record a refund" }));
    const dialog = await screen.findByRole("dialog");
    const date = within(dialog).getByLabelText("Refund date");
    expect(date).toHaveValue(localToday());
    fireEvent.change(date, { target: { value: tomorrow() } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Record refund" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The refund date cannot be after today.");
    fireEvent.change(date, { target: { value: localToday() } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Record refund" }));
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("Post DN-000001 first (Money › Overview → Post new events)."));
    expect((await returnRepo.get("ret-dn-1"))!.status).toBe("acknowledged");
    expect((await creditEventRepo.list(ALL)).total).toBe(0);

    await postNewEvents(FIN);
    fireEvent.click(within(dialog).getByRole("button", { name: "Record refund" }));
    await waitFor(async () => expect((await returnRepo.get("ret-dn-1"))!.status).toBe("settled"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await ofSource("vendor-refund")).toHaveLength(0);
    await postNewEvents(FIN);
    expect(await ofSource("vendor-refund", "ret-dn-1")).toHaveLength(1);
  });

  it("the auditor sees the credit and its kind but no action column", async () => {
    await acknowledge("ret-dn-1");
    const table = await openCredits("usr-anil");
    const row = await rowOf(table, "DN-000001");
    expect(within(row).getByText("Debit note", { selector: "td" })).toBeInTheDocument();
    expect(within(table).queryByRole("columnheader", { name: "Actions" })).not.toBeInTheDocument();
    expect(within(table).queryAllByRole("button", { name: /apply|refund/i })).toHaveLength(0);
  });
});
