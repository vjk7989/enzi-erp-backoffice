// E20.6 edges: TDS-net payables in the web adapter, the make-run dialog, the run detail, Payables and attention (ruling B5).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";

import PaymentRunsRoute from "@/app/(console)/money/payment-runs/page";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { formatMinor } from "@enzi/domain/finance/money";
import type { PayableInvoice } from "@enzi/domain/finance/payables";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";

import { moneyItems, type MoneyData } from "../../attention/money-items";
import type { AttentionData } from "../../attention/engine";
import { invoiceRepo } from "../../buying/invoices/data";
import { poRepo } from "../../buying/purchase-orders/data";
import { returnRepo } from "../../buying/returns/data";
import { Payables } from "../payables/page";
import { approveRunNow, bankListNow, createRun, lessTds, runRepo, toPayableInvoice, toPayableNote } from "./data";
import { RunDetail } from "./detail";
import { MakeDialog } from "./make-dialog";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/payment-runs"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));

const FARAH: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-22T10:00:00.000Z" };
const SUJITH: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: "2026-12-22T10:00:00.000Z" };
const SENTENCE = "₹2,64,600.00 less TDS ₹5,040.00 = ₹2,59,560.00";
const tdsOf = (amount: number): NonNullable<SupplierInvoice["tds"]> => ({
  section: "194C", pct: 2, base: 252_000, taxedBase: 252_000, amount, caughtUp: [], deductedOn: "2026-12-01", note: "194C at 2 %.",
});
const payableOf = async (id: string) => {
  const inv = (await invoiceRepo.get(id))!;
  return toPayableInvoice(inv, (await poRepo.get(inv.poId))!);
};
const setTds = async (id: string, amount: number | undefined, over: Partial<SupplierInvoice> = {}) => {
  await invoiceRepo.update(id, { status: "approved", ...(amount === undefined ? {} : { tds: tdsOf(amount) }), ...over });
  return payableOf(id);
};
const payable = (over: Partial<PayableInvoice>): PayableInvoice => ({
  id: "inv-x", number: "INV-X", supplierId: "sup-kavya", poId: "po-x", dueDate: "2026-12-28", status: "approved", currency: "INR", totalMinor: 0, ...over,
});
const as = (user: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, user);
  return render(ui, { wrapper: AppProviders });
};
const runOf = async (items: { supplierId: string; invoiceIds: string[]; creditNoteIds?: string[] }[]) => {
  const made = await createRun({ companyId: "co-sg", currency: "INR", payDate: "2026-12-22", items: items.map((i) => ({ creditNoteIds: [], ...i })) }, FARAH);
  if (!made.ok) throw new Error(made.error);
  return made.id;
};
const rowWith = (text: string) => screen.getAllByRole("row").find((r) => r.querySelector("td") && r.textContent?.includes(text))!;
const cellsOf = (row: HTMLElement) => [...row.querySelectorAll("td")].map((c) => c.textContent?.trim() ?? "");

beforeEach(() => {
  localStorage.clear();
  vi.mocked(usePathname).mockReturnValue("/money/payment-runs");
});

describe("toPayableInvoice with and without TDS (AC1, AC5)", () => {
  it("a TDS amount of 0 and no tds give the same payable, with no gross or tds keys", async () => {
    const none = await payableOf("inv-000007");
    const zero = await setTds("inv-000007", 0, { status: (await invoiceRepo.get("inv-000007"))!.status });
    expect(zero).toStrictEqual(none);
    expect(JSON.stringify(zero)).toBe(JSON.stringify(none));
    expect(Object.keys(zero)).not.toEqual(expect.arrayContaining(["grossMinor"]));
    expect(Object.keys(zero)).not.toContain("tdsMinor");
    expect(zero.totalMinor).toBe(26_460_000);
  });

  it("whole-rupee TDS off a bill with paise keeps the paise in the net and in the sentence", async () => {
    const p = await setTds("inv-000004", 476);
    expect(p).toMatchObject({ grossMinor: 2_378_880, tdsMinor: 47_600, totalMinor: 2_331_280 });
    expect(lessTds(p)).toBe("₹23,788.80 less TDS ₹476.00 = ₹23,312.80");
  });
});

describe("the R7 sentence at Indian grouping boundaries", () => {
  it.each([
    [9_999_999, 1, "₹99,999.99 less TDS ₹0.01 = ₹99,999.98"],
    [10_000_000, 200_000, "₹1,00,000.00 less TDS ₹2,000.00 = ₹98,000.00"],
    [10_000_100, 101, "₹1,00,001.00 less TDS ₹1.01 = ₹99,999.99"],
    [1_000_000_000, 10_000_000, "₹1,00,00,000.00 less TDS ₹1,00,000.00 = ₹99,00,000.00"],
  ])("gross %i paise less %i paise", (gross, tds, sentence) => {
    expect(lessTds(payable({ grossMinor: gross, tdsMinor: tds, totalMinor: gross - tds }))).toBe(sentence);
  });
});

describe("a payable TDS takes in full (B5)", () => {
  const fullTds = () => setTds("inv-000007", 264_600);

  it("owes 0 and is not a choice in the make-run dialog", async () => {
    expect(await fullTds()).toMatchObject({ grossMinor: 26_460_000, tdsMinor: 26_460_000, totalMinor: 0 });
    as("usr-farah", <PaymentRunsRoute />);
    fireEvent.click(await screen.findByRole("button", { name: "Make a payment run" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("checkbox", { name: /Invoice INV-000004/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole("checkbox", { name: /INV-000007/ })).not.toBeInTheDocument();
  });

  it("is not in Payables › Payments due", async () => {
    await fullTds();
    vi.mocked(usePathname).mockReturnValue("/money/payables");
    as("usr-farah", <Payables />);
    const table = await screen.findByRole("table", { name: "Payments due" });
    await within(table).findByText("INV-000004");
    expect(within(table).queryByText("INV-000007")).not.toBeInTheDocument();
  });

  it("raises no payment-overdue attention; a part-TDS overdue payable shows the net", async () => {
    const data = (payables: PayableInvoice[]) =>
      ({ pos: [], users: [{ id: "usr-farah", role: "finance", name: "Farah", status: "active" }], supplierName: () => "Kavya", payables, paymentRuns: [] }) as unknown as AttentionData & MoneyData;
    const overdue = (payables: PayableInvoice[]) => moneyItems(data(payables), "2027-01-05").filter((i) => i.kind === "payment-overdue");
    expect(overdue([await fullTds()])).toEqual([]);
    const part = await setTds("inv-000007", 5040);
    const [item, ...rest] = overdue([part]);
    expect(rest).toEqual([]);
    expect(item.detail).toBe(`INV-000007 · ${formatMinor(25_956_000, "INR")}`);
  });
});

describe("the make-run dialog (AC2, Checkbox)", () => {
  it("keeps the checkbox names: the TDS invoice reads the sentence, the plain one and the credit as before; a click toggles", async () => {
    const tds = await setTds("inv-000007", 5040);
    const plain = await payableOf("inv-000004");
    const note = { ...toPayableNote((await returnRepo.get("ret-dn-1"))!), supplierId: "sup-kavya", status: "acknowledged" as const };
    render(
      <AppProviders>
        <MakeDialog due={[tds, plain]} credits={[note]} supplierName={(id) => id} onClose={vi.fn()} onMade={vi.fn()} />
      </AppProviders>,
    );
    const t = screen.getByRole("checkbox", { name: new RegExp(`^Invoice INV-000007 · due .+ · ${SENTENCE}$`) });
    const p = screen.getByRole("checkbox", { name: new RegExp(`^Invoice INV-000004 · due .+ · ${formatMinor(plain.totalMinor, "INR")} INR$`) });
    screen.getByRole("checkbox", { name: `Credit DN-000001 · minus ${formatMinor(note.totalMinor, "INR")} INR` });
    expect(screen.queryByText(/less TDS ₹0\.00/)).not.toBeInTheDocument();
    // Still a native checkbox, so Space toggles it and Tab reaches it.
    expect(t.tagName).toBe("INPUT");
    expect(t).toHaveAttribute("type", "checkbox");
    expect(t).not.toHaveAttribute("tabindex", "-1");
    t.focus();
    expect(t).toHaveFocus();
    const save = screen.getByRole("button", { name: "Save as draft" });
    expect(save).toBeDisabled();
    fireEvent.click(t);
    expect(t).toBeChecked();
    expect(p).not.toBeChecked();
    expect(save).toBeEnabled();
    fireEvent.click(t);
    expect(t).not.toBeChecked();
    expect(save).toBeDisabled();
  });
});

describe("runs with TDS (AC2)", () => {
  it("one supplier: a TDS invoice, a plain invoice and an applied credit net on the TDS-net total; only the TDS invoice gets the sentence", async () => {
    await setTds("inv-000007", 5040);
    const plain = await setTds("inv-000006", undefined, { supplierId: "sup-kavya" });
    await returnRepo.update("ret-dn-1", { supplierId: "sup-kavya", status: "acknowledged", appliedTo: "inv-000007" });
    const noteMinor = toPayableNote((await returnRepo.get("ret-dn-1"))!).totalMinor;
    const id = await runOf([{ supplierId: "sup-kavya", invoiceIds: ["inv-000007", "inv-000006"] }]);
    expect((await runRepo.get(id))?.items[0]).toMatchObject({ creditNoteIds: ["ret-dn-1"], amountMinor: 25_956_000 + plain.totalMinor - noteMinor });
    render(<RunDetail id={id} />, { wrapper: AppProviders });
    expect(await screen.findByText(`INV-000007: ${SENTENCE}`)).toBeInTheDocument();
    expect(screen.queryByText(/^INV-000006:/)).not.toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "₹5,040.00" })).toBeInTheDocument();
  });

  it("the TDS column sums a supplier's TDS invoices and is blank for a supplier with none; the bank list pays each net", async () => {
    const seven = await setTds("inv-000007", 5040);
    const six = await setTds("inv-000006", 1001, { supplierId: "sup-kavya" });
    const pack = await payableOf("inv-000004");
    const id = await runOf([
      { supplierId: "sup-kavya", invoiceIds: ["inv-000007", "inv-000006"] },
      { supplierId: "sup-packcraft", invoiceIds: ["inv-000004"] },
    ]);
    const run = (await runRepo.get(id))!;
    expect(run.items.find((i) => i.supplierId === "sup-kavya")?.amountMinor).toBe(seven.totalMinor + six.totalMinor);
    render(<RunDetail id={id} />, { wrapper: AppProviders });
    expect(await screen.findByText(`INV-000006: ${lessTds(six)}`)).toBeInTheDocument();
    expect(screen.getByText(`INV-000007: ${SENTENCE}`)).toBeInTheDocument();
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent?.trim());
    const tdsCol = headers.indexOf("TDS");
    expect(tdsCol).toBeGreaterThan(-1);
    expect(cellsOf(rowWith("INV-000007"))[tdsCol]).toBe("₹6,041.00");
    expect(cellsOf(rowWith("INV-000004"))[tdsCol]).toBe("");
    expect(await approveRunNow(id, SUJITH)).toEqual({ ok: true });
    const list = await bankListNow(id, FARAH);
    if (!list.ok) throw new Error(list.error);
    expect(list.csv).toContain(formatMinor(seven.totalMinor + six.totalMinor, "INR"));
    expect(list.csv).toContain(formatMinor(pack.totalMinor, "INR"));
    expect(list.csv).not.toContain(formatMinor(seven.grossMinor! + six.grossMinor!, "INR"));
    await waitFor(async () => expect((await runRepo.get(id))?.status).toBe("file-generated"));
  });
});
