import { fireEvent, render, screen } from "@testing-library/react";

import { applyCreditProblem, settlesInvoice } from "@enzi/domain/finance/vendor-credit";
import { paymentsDue, type PayableNote } from "@enzi/domain/finance/payables";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { AppProviders } from "@/src/data/providers";

import { invoiceRepo } from "../../buying/invoices/data";
import { poRepo } from "../../buying/purchase-orders/data";
import { approveRunNow, bankListNow, createRun, runRepo, toPayableInvoice } from "./data";
import { RunDetail } from "./detail";
import { MakeDialog } from "./make-dialog";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/payment-runs"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));

const FARAH = { id: "usr-farah", name: "Farah Khan", role: "finance" } as Ctx["user"];
const SUJITH = { id: "usr-sujith", name: "Sujith", role: "founder" } as Ctx["user"];
const ctx = (user: Ctx["user"]): Ctx => ({ user, at: "2026-12-22T10:00:00.000Z" });
const SENTENCE = "₹2,64,600.00 less TDS ₹5,040.00 = ₹2,59,560.00";

const withTds = async () => {
  await invoiceRepo.update("inv-000007", {
    status: "approved",
    tds: { section: "194C", pct: 2, base: 252_000, taxedBase: 252_000, amount: 5040, caughtUp: [], deductedOn: "2026-12-01", note: "194C at 2 %." },
  });
  const inv = (await invoiceRepo.get("inv-000007"))!;
  return toPayableInvoice(inv, (await poRepo.get(inv.poId))!);
};

beforeEach(() => localStorage.clear());

describe("net TDS in payables and runs", () => {
  it("owes the total less TDS, and leaves an invoice without TDS as it was", async () => {
    expect(await withTds()).toMatchObject({ grossMinor: 26_460_000, tdsMinor: 504_000, totalMinor: 25_956_000 });
    const plain = (await invoiceRepo.get("inv-000004"))!;
    const pay = toPayableInvoice(plain, (await poRepo.get(plain.poId))!);
    expect(pay).not.toHaveProperty("grossMinor");
    expect(pay).not.toHaveProperty("tdsMinor");
  });

  it("leaves an invoice whose TDS takes all of it out of the payments due", async () => {
    const invoice = await withTds();
    expect(paymentsDue([invoice], [], "2026-12-22")).toEqual([invoice]);
    expect(paymentsDue([{ ...invoice, totalMinor: 0, tdsMinor: invoice.grossMinor }], [], "2026-12-22")).toEqual([]);
  });

  it("shows the sentence in the make-run dialog", async () => {
    const due = [await withTds()];
    render(
      <AppProviders>
        <MakeDialog due={due} credits={[]} supplierName={() => "Kavya Apparels"} onClose={vi.fn()} onMade={vi.fn()} />
      </AppProviders>,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(`Invoice INV-000007 .*${SENTENCE}`) }));
    expect(screen.getByRole("button", { name: "Save as draft" })).toBeEnabled();
  });

  it("runs the net amount, shows the TDS on the run and pays the net on the bank list", async () => {
    await withTds();
    const made = await createRun({ companyId: "co-sg", currency: "INR", payDate: "2026-12-22", items: [{ supplierId: "sup-kavya", invoiceIds: ["inv-000007"], creditNoteIds: [] }] }, ctx(FARAH));
    if (!made.ok) throw new Error(made.error);
    expect((await runRepo.get(made.id))?.items[0].amountMinor).toBe(25_956_000);
    render(
      <AppProviders>
        <RunDetail id={made.id} />
      </AppProviders>,
    );
    expect(await screen.findByRole("columnheader", { name: /TDS/ })).toBeInTheDocument();
    expect(screen.getByText(`INV-000007: ${SENTENCE}`)).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "₹5,040.00" })).toBeInTheDocument();
    expect(await approveRunNow(made.id, ctx(SUJITH))).toEqual({ ok: true });
    expect(await bankListNow(made.id, ctx(FARAH))).toMatchObject({ ok: true, csv: expect.stringContaining("259560.00") });
  });

  it("is settled in full by a credit of the net amount and refuses a larger one", async () => {
    const invoice = await withTds();
    const credit: PayableNote = { id: "rtn-x", number: "DN-000099", supplierId: "sup-kavya", type: "debit-note", status: "acknowledged", raisedOn: "2026-12-20", currency: "INR", totalMinor: 25_956_000 };
    expect(applyCreditProblem(credit, invoice, [credit], [], FARAH)).toBeUndefined();
    expect(settlesInvoice(credit, invoice, [credit])).toBe(true);
    const over = { ...credit, totalMinor: 26_000_000 };
    expect(applyCreditProblem(over, invoice, [over], [], FARAH)).toContain("more than the ₹2,59,560.00 left");
  });
});
