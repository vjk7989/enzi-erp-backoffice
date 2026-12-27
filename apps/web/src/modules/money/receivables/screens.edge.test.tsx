// E26.9 edges: the receivables screens. Figures by hand from section 4 of the epic: an invoice of 84,000 (100 tees at 800, 5%),
// 50,000 received, 10 pieces back for 8,400, so 25,600 is open; 60,000 on 25,600 and 50,000 gives 25,600 and 34,400.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { formatDate } from "@enzi/ui";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import StatementPage from "@/app/(console)/money/receivables/statement/page";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { AreaGuard } from "@/src/shell/area-guard";

import { BusinessCustomerDetail } from "../../selling/business-customers/detail";
import { issueCreditNote, issueTaxInvoice } from "../../selling/tax-invoices/data";
import { cancelReceipt, receiptRepo, saveReceipt, writeOff, type ReceiptInput } from "./data";
import { Receivables } from "./page";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";
import { CustomerStatement } from "./statement";

const nav = vi.hoisted(() => ({ path: "/money/receivables", params: new URLSearchParams(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path, useRouter: () => ({ push: nav.push, replace: vi.fn() }), useSearchParams: () => nav.params, notFound: vi.fn() }));
const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});

const AT = "2026-12-19T04:30:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const founder: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: AT };

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  nav.path = "/money/receivables";
  nav.params = new URLSearchParams();
  nav.push.mockClear();
  csv.downloads = [];
});

/** Always 84,000. The first is MH-B-2627-000001, the next -000002. */
let n = 0;
const invoice = (customerId = "bc-001", dueOn = "2027-01-18", date = "2026-12-01") =>
  issueTaxInvoice({
    series: "B", locationId: "loc-bhiwandi", date, recipient: { name: "Sample Traders", address: "1 Test Road" }, placeOfSupplyState: "MH",
    lines: [{ skuId: "sku-1", hsn: "6109", description: "Tee", qty: 100, unitPrice: 800 }], refType: "business-delivery", refId: `BO-${++n}-1`, netPrices: true, customerId, dueOn,
  });
const tenBack = (i: Awaited<ReturnType<typeof invoice>>, on: string) => issueCreditNote(i, [{ skuId: "sku-1", hsn: "6109", description: "Tee", qty: 10, unitPrice: 800 }], on);
async function receive(amountMinor: number, uses: Record<string, number> = {}, extra: Partial<ReceiptInput> = {}) {
  const r = await saveReceipt({ customerId: "bc-001", on: "2026-12-19", amountMinor, ledgerCode: "1100", allocations: Object.entries(uses).map(([invoiceId, a]) => ({ invoiceId, amountMinor: a })), ...extra }, finance);
  if (!r.ok) throw new Error(r.error);
  return r.receipt;
}
const stored = async () => (await receiptRepo.list({ pageSize: 1000 })).items;

const show = (user: string, ui: React.ReactElement) => {
  cleanup();
  localStorage.setItem(SESSION_KEY, user);
  return render(ui, { wrapper: AppProviders });
};
const tab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
const kpis = () => ["Owed", "Overdue", "Unused money"].map((l) => screen.getAllByText(l).map((e) => e.closest('[data-slot="kpi-tile"]')).find(Boolean)?.textContent?.replace(l, ""));
const detail = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent;
const box = (number: string) => screen.findByLabelText(`Amount for ${number}`);
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const cells = (table: HTMLElement) => within(table).getAllByRole("row").map((r) => [...r.querySelectorAll("th,td")].map((c) => c.textContent));

async function openForm(amount: string, customer = "Sample Traders") {
  show("usr-farah", <ReceiptForm />);
  await screen.findByRole("button", { name: "Save receipt" });
  await waitFor(async () => {
    if (!screen.queryByRole("option", { name: customer })) fireEvent.keyDown(screen.getByRole("combobox", { name: "Customer" }), { key: "Enter" });
    expect(screen.getByRole("option", { name: customer })).toBeInTheDocument();
  });
  fireEvent.click(screen.getByRole("option", { name: customer }));
  type(screen.getByLabelText("Amount (₹)"), amount);
}

/** Open 25,600 (due 18 January) and 50,000 (due 2 February), as in the example of E26.6; all money received is used. */
async function example() {
  const later = await invoice("bc-001", "2027-02-02");
  const first = await invoice("bc-001", "2027-01-18");
  await receive(9_240_000, { [first.id]: 5_840_000, [later.id]: 3_400_000 });
  return { first, later };
}

describe("record a receipt", () => {
  it("suggests 25,600 and 34,400 of 60,000, oldest due first, and saves exactly that once on a double click", async () => {
    const { first, later } = await example();
    await openForm("60000");
    expect(await box(first.number)).toHaveValue("25600");
    expect(await box(later.number)).toHaveValue("34400");
    expect(screen.queryByText(/stays as an advance/)).toBeNull();
    click("Save receipt");
    click("Save receipt");
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/money/receivables/view?id=rct-000002"));
    const rows = await stored();
    expect(rows).toHaveLength(2);
    const saved = rows.find((r) => r.number === "RCT-000002")!;
    expect(saved).toMatchObject({ customerId: "bc-001", on: "2026-12-19", amountMinor: 6_000_000, ledgerCode: "1100" });
    expect(Object.fromEntries(saved.allocations.map((a) => [a.invoiceId, a.amountMinor]))).toEqual({ [first.id]: 2_560_000, [later.id]: 3_440_000 });
  });

  it("saves the split changed by hand, not the suggestion; a cleared invoice gets nothing and the rest stays as an advance", async () => {
    const { first, later } = await example();
    await openForm("60000");
    type(await box(first.number), "10000.50");
    type(await box(later.number), "");
    expect(screen.getByText("₹49,999.50 stays as an advance.")).toBeInTheDocument();
    click("Save receipt");
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    expect((await stored()).find((r) => r.number === "RCT-000002")!.allocations).toEqual([{ invoiceId: first.id, amountMinor: 1_000_050 }]);
  });

  it("refuses a paisa over what is open, more than was received, and words, and saves nothing", async () => {
    const { first, later } = await example();
    await openForm("60000");
    for (const [a, b] of [["25600.01", "0"], ["25600", "34400.01"], ["ten", "0"], ["-5", "0"]]) {
      type(await box(first.number), a);
      type(await box(later.number), b);
      click("Save receipt");
      expect(await screen.findByRole("alert"), `${a} and ${b}`).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole("button", { name: "Save receipt" })).toBeEnabled());
    }
    expect(await stored()).toHaveLength(1);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("offers only the chosen customer's invoices; with none open the whole amount is an advance", async () => {
    await invoice("bc-001");
    await openForm("5000", "Demo Retail Bengaluru");
    expect(await screen.findByText("₹5,000.00 stays as an advance.")).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Amount for /)).toBeNull();
    click("Save receipt");
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    expect(await stored()).toMatchObject([{ customerId: "bc-002", amountMinor: 500_000, allocations: [] }]);
  });

  it("an amount far too long to be money is refused, and the form stays on the screen", async () => {
    await invoice();
    await openForm("99999999999999999999");
    click("Save receipt");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(await stored()).toEqual([]);
  });
});

describe("the page of one receipt", () => {
  it("puts part of an advance on an invoice, and the rest stays unused", async () => {
    const a = await invoice();
    await receive(6_000_000);
    show("usr-farah", <ReceiptDetail id="rct-000001" />);
    const input = await box(a.number);
    expect(input).toHaveValue("60000");
    type(input, "50000");
    expect(screen.getByText("₹10,000.00 stays as an advance.")).toBeInTheDocument();
    click("Put on invoices");
    await waitFor(() => expect(detail("Not used")).toBe("₹10,000.00"));
    expect(screen.getByRole("table", { name: "Invoices covered" })).toHaveTextContent(`${a.number}₹50,000.00`);
    await waitFor(async () => expect(await box(a.number)).toHaveValue("10000"));
    expect((await stored())[0].allocations).toEqual([{ invoiceId: a.id, amountMinor: 5_000_000 }]);
  });

  it("cancels only with a reason; it stays in the list, marked, and the invoice is open again", async () => {
    const a = await invoice();
    await receive(5_000_000, { [a.id]: 5_000_000 });
    show("usr-farah", <ReceiptDetail id="rct-000001" />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel receipt" }));
    type(await screen.findByLabelText("Reason"), "   ");
    click("Cancel the receipt");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect((await stored())[0].cancelled).toBeUndefined();
    type(screen.getByLabelText("Reason"), "Cheque bounced");
    click("Cancel the receipt");
    expect(await screen.findByText(/by Farah Khan: Cheque bounced/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel receipt" })).toBeNull();

    show("usr-farah", <Receivables />);
    await screen.findByText(a.number);
    expect(kpis()).toEqual(["₹84,000.00", "₹0.00", "₹0.00"]);
    tab("Receipts");
    const row = within(await screen.findByRole("table", { name: "Receipts" })).getByText("RCT-000001").closest("tr")!;
    expect(row).toHaveTextContent("Cancelled");
    expect(row).toHaveTextContent("₹50,000.00");
  });
});

describe("write-off", () => {
  it("the founder closes the last 25,600 with a reason; finance has no such button", async () => {
    const a = await invoice();
    await receive(5_000_000, { [a.id]: 5_000_000 });
    await tenBack(a, "2026-12-19");
    show("usr-farah", <Receivables />);
    await screen.findByText(a.number);
    expect(screen.queryByRole("button", { name: "Write off" })).toBeNull();

    show("usr-sujith", <Receivables />);
    expect((await screen.findByText(a.number)).closest("tr")).toHaveTextContent("₹84,000.00₹25,600.00");
    click("Write off");
    const dialog = await screen.findByRole("dialog", { name: `Write off ₹25,600.00 on ${a.number}?` });
    fireEvent.click(within(dialog).getByRole("button", { name: "Write off" }));
    expect(await within(dialog).findByRole("alert")).toBeInTheDocument();
    expect(await stored()).toHaveLength(1);
    type(within(dialog).getByLabelText("Reason"), "Shop closed down");
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Write off" })).toBeEnabled());
    fireEvent.click(within(dialog).getByRole("button", { name: "Write off" }));
    expect(await screen.findByText("Nothing is open.")).toBeInTheDocument();
    expect(kpis()).toEqual(["₹0.00", "₹0.00", "₹0.00"]);
    tab("Write-offs");
    const row = within(await screen.findByRole("table", { name: "Write-offs" })).getByText("RCT-000002").closest("tr")!;
    expect(row).toHaveTextContent("₹25,600.00Shop closed down");
    tab("Receipts");
    expect(within(await screen.findByRole("table", { name: "Receipts" })).queryByText("RCT-000002")).toBeNull();
  });

  it("beside an advance it is refused in the dialog, and nothing is stored", async () => {
    await invoice();
    await receive(100_000);
    show("usr-sujith", <Receivables />);
    fireEvent.click(await screen.findByRole("button", { name: "Write off" }));
    type(await screen.findByLabelText("Reason"), "Shop closed down");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Write off" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("₹1,000.00");
    expect(await stored()).toHaveLength(1);
  });

  it("only the founder can cancel one", async () => {
    const a = await invoice();
    await writeOff(a.id, "Shop closed down", founder);
    show("usr-farah", <ReceiptDetail id="rct-000001" />);
    expect(await screen.findByText("Shop closed down")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    show("usr-sujith", <ReceiptDetail id="rct-000001" />);
    expect(await screen.findByRole("button", { name: "Cancel write-off" })).toBeInTheDocument();
  });
});

describe("figures, ageing and the books", () => {
  it("due yesterday is overdue, due today is not; advances are negative under Not due, also for a customer with no invoice", async () => {
    const late = await invoice("bc-001", "2026-12-18");
    const today = await invoice("bc-001", "2026-12-19");
    await receive(1_000_000);
    await receive(500_000, {}, { customerId: "bc-002" });
    show("usr-anil", <Receivables />);
    await screen.findByText(late.number);
    expect(kpis()).toEqual(["₹1,53,000.00", "₹84,000.00", "₹15,000.00"]);
    // Account 1200 is still empty in the books: 0 against 1,53,000.
    expect(await screen.findByText("Books differ by ₹1,53,000.00")).toBeInTheDocument();
    expect(screen.queryByText("Books agree")).toBeNull();
    fireEvent.click(screen.getByText("Overdue only"));
    await waitFor(() => expect(screen.queryByText(today.number)).toBeNull());
    expect(screen.getByText(late.number)).toBeInTheDocument();
    tab("Ageing");
    expect(cells(await screen.findByRole("table", { name: "Receivables ageing in INR" }))).toEqual([
      ["Customer", "Not due", "1–30", "31–60", "61–90", "90+", "Total"],
      ["Sample Traders", "74000.00", "84000.00", "0.00", "0.00", "0.00", "158000.00"],
      ["Demo Retail Bengaluru", "-5000.00", "0.00", "0.00", "0.00", "0.00", "-5000.00"],
      ["Total", "69000.00", "84000.00", "0.00", "0.00", "0.00", "153000.00"],
    ]);
  });

  it("with nothing sold the books agree and the ageing says nothing is owed", async () => {
    show("usr-anil", <Receivables />);
    expect(await screen.findByText("Books agree")).toBeInTheDocument();
    tab("Ageing");
    expect(await screen.findByText("Nothing is owed")).toBeInTheDocument();
  });
});

describe("statement", () => {
  it("the export has the same rows and amounts as the screen, with a cancelled receipt raising again on its day", async () => {
    const a = await invoice();
    await receive(5_000_000, { [a.id]: 5_000_000 }, { on: "2026-12-10" });
    await tenBack(a, "2026-12-15");
    await cancelReceipt("rct-000001", "Cheque bounced", finance);
    await invoice("bc-002");
    show("usr-anil", <CustomerStatement customer="bc-001" />);
    await screen.findByRole("table", { name: "Statement in INR" });
    type(screen.getByLabelText("From"), "2026-12-10");
    await waitFor(() => expect(screen.getByRole("table", { name: "Statement in INR" })).not.toHaveTextContent(a.number));
    const [head, ...rows] = cells(screen.getByRole("table", { name: "Statement in INR" }));
    expect(rows.map((r) => [r[1], r[3], r[4], r[5]])).toEqual([
      ["Opening balance", "", "", "84,000.00"],
      ["Receipt", "", "50,000.00", "34,000.00"],
      ["Credit note", "", "8,400.00", "25,600.00"],
      ["Cancellation", "50,000.00", "", "75,600.00"],
      ["Closing balance", "", "", "75,600.00"],
    ]);
    click("Download CSV");
    expect(csv.downloads[0].name).toBe("statement-bc-001-INR-2026-12-10-2026-12-19.csv");
    const [csvHead, ...lines] = csv.downloads[0].text.split("\r\n").map((l) => l.split(","));
    expect(csvHead).toEqual(head);
    // The screen has commas and the file does not (a comma would have split its cells above): the same numbers, two decimals on the screen.
    const money = (v: string) => (v === "" ? "" : Number(v).toFixed(2));
    const plain = (v: string | null) => v!.replaceAll(",", "");
    expect(lines.map(([d, doc, ref, ...m]) => [formatDate(d), doc, ref, ...m.map(money)])).toEqual(rows.map(([d, doc, ref, ...m]) => [d, doc, ref, ...m.map(plain)]));
  });

  it("Print puts every row on the paper, then the first page is back", async () => {
    await invoice();
    for (let i = 1; i <= 30; i++) await receive(100, {}, { reference: `t${i}` });
    show("usr-anil", <CustomerStatement customer="bc-001" />);
    const table = await screen.findByRole("table", { name: "Statement in INR" });
    const rows = () => within(table).getAllByRole("row").length - 1;
    expect(rows()).toBe(25);
    // The browser fires both events inside window.print() and takes the page as it is after the first.
    let printed = 0;
    vi.stubGlobal("print", () => {
      window.dispatchEvent(new Event("beforeprint"));
      printed = rows();
      window.dispatchEvent(new Event("afterprint"));
    });
    act(() => click("Print"));
    vi.unstubAllGlobals();
    expect(printed).toBe(33); // opening, 1 invoice, 30 receipts, closing
    await waitFor(() => expect(rows()).toBe(25));
  });

  it("opens the customer in the link; an unknown one asks for a customer and has nothing to print", async () => {
    nav.params = new URLSearchParams("customer=bc-002");
    show("usr-anil", <StatementPage />);
    expect(await screen.findByRole("heading", { name: "Statement of Demo Retail Bengaluru" })).toBeInTheDocument();
    nav.params = new URLSearchParams("customer=nobody");
    show("usr-anil", <StatementPage />);
    expect(await screen.findByText("Choose a customer.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Print" })).toBeNull();
  });
});

describe("rights", () => {
  it("the auditor reads a receipt with an advance without buttons or boxes, and cannot record one", async () => {
    const a = await invoice();
    await receive(6_000_000, { [a.id]: 5_000_000 });
    show("usr-anil", <ReceiptDetail id="rct-000001" />);
    await waitFor(() => expect(screen.getByRole("table", { name: "Invoices covered" })).toHaveTextContent(a.number));
    expect(detail("Not used")).toBe("₹10,000.00");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    show("usr-anil", <ReceiptForm />);
    expect(await screen.findByText("Only finance or the founder can record a receipt.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save receipt" })).toBeNull();
  });

  it.each(["usr-neha", "usr-rajesh"])("%s (support, warehouse) cannot open any receivables page", (user) => {
    for (const path of ["/money/receivables", "/money/receivables/new", "/money/receivables/view", "/money/receivables/statement"]) {
      nav.path = path;
      show(user, <AreaGuard><p>the page</p></AreaGuard>);
      expect(screen.getByText("You don't have access to Money."), path).toBeInTheDocument();
      expect(screen.queryByText("the page")).toBeNull();
    }
  });

  it("the customer page shows owed, overdue and limit to support without the statement link, and only this customer's money", async () => {
    await invoice("bc-001", "2026-12-18");
    await invoice("bc-002", "2026-12-18");
    await receive(1_000_000);
    show("usr-neha", <BusinessCustomerDetail id="bc-001" />);
    const owed = await screen.findByRole("region", { name: "Money owed" });
    expect([detail("Owed now"), detail("Overdue")]).toEqual(["₹74,000.00", "₹84,000.00"]);
    expect(detail("Credit limit")).toMatch(/1,00,000/);
    expect(within(owed).queryByRole("link")).toBeNull();
    show("usr-farah", <BusinessCustomerDetail id="bc-001" />);
    expect(await screen.findByRole("link", { name: "Statement" })).toHaveAttribute("href", "/money/receivables/statement?customer=bc-001");
  });

  it("a customer who paid ahead shows a negative amount owed", async () => {
    await receive(500_000);
    show("usr-neha", <BusinessCustomerDetail id="bc-001" />);
    await screen.findByRole("region", { name: "Money owed" });
    expect(detail("Owed now")).toMatch(/^[-−]₹5,000\.00$|^₹[-−]5,000\.00$/);
    expect(detail("Overdue")).toBe("₹0.00");
  });
});
