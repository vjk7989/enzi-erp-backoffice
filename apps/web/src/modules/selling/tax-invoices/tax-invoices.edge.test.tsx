// S3.2.6 edge cases: register chips and URL params, CSV, view and print.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatDate } from "@enzi/ui";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { issueCreditNote, issueTaxInvoice, type InvoiceSource } from "./data";
import { TaxInvoiceList } from "./tax-invoice-list";
import { TaxInvoicePrint } from "./tax-invoice-print";
import { TaxInvoiceView } from "./tax-invoice-view";

const push = vi.fn();
const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(search),
}));
const csv = vi.hoisted(() => ({ calls: [] as [string, string][] }));
vi.mock("@/src/modules/buying/reports/csv", async (orig) => ({
  ...(await orig<typeof import("@/src/modules/buying/reports/csv")>()),
  downloadCsv: (name: string, text: string) => csv.calls.push([name, text]),
}));

const base: InvoiceSource = {
  series: "W",
  locationId: "loc-bhiwandi",
  date: "2026-12-11",
  recipient: { name: "Asha Rao", address: "12 MG Road, Pune" },
  placeOfSupplyState: "MH",
  lines: [{ skuId: "sku-1", hsn: "6109", description: "Pace Tee M", qty: 1, unitPrice: 999 }],
  refType: "sales-order",
  refId: "o1",
};
const khan = { ...base, series: "KM", locationId: "loc-store-khan", placeOfSupplyState: "DL", refType: "till-sale", refId: "t1" } as const;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:tax-invoices", "[]"); // S3.3.5 seeds till invoices; these tests start from an empty register
  localStorage.setItem("enzi:v1:credit-notes", "[]"); // S3.4.1 seeds a credit note; the same
  push.mockClear();
  replace.mockClear();
  csv.calls = [];
  search = "";
});

const exportBtn = () => screen.getByRole("button", { name: /Export CSV/ });

describe("register: chips and params", () => {
  it("an empty register: the empty state and Export disabled", async () => {
    renderAs(<TaxInvoiceList />);
    expect(await screen.findByText("No tax invoices yet.")).toBeInTheDocument();
    expect(exportBtn()).toBeDisabled();
  });

  it("shows Web, one chip per store and Credit notes", async () => {
    await issueTaxInvoice(base);
    renderAs(<TaxInvoiceList />);
    for (const name of ["Web", "Mumbai Bandra store", "Delhi Khan Market store", "Bengaluru Indiranagar store", "Hyderabad Jubilee Hills store", "Credit notes"]) {
      expect(await screen.findByRole("radio", { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole("radio", { name: "Bhiwandi warehouse" })).toBeNull();
  });

  it("shows all nine columns", async () => {
    await issueTaxInvoice(base);
    renderAs(<TaxInvoiceList />);
    await screen.findByText("MH-W-2627-000001");
    for (const h of ["Number", "Date", "Customer", "Place of supply", "Taxable", "CGST", "SGST", "IGST", "Total"]) {
      expect(screen.getByRole("columnheader", { name: new RegExp(`^${h}`) })).toBeInTheDocument();
    }
  });

  it("a store chip shows only that store's till invoices, not web ones", async () => {
    await issueTaxInvoice(base);
    await issueTaxInvoice(khan);
    search = "chip=loc-store-khan";
    renderAs(<TaxInvoiceList />);
    expect(await screen.findByText("DL-KM-2627-00001")).toBeInTheDocument();
    expect(screen.queryByText("MH-W-2627-000001")).toBeNull();
  });

  it("a store chip shows only its own store: Bandra's BD invoice is not under Khan Market", async () => {
    await issueTaxInvoice({ ...base, series: "BD", locationId: "loc-store-bandra", refType: "till-sale", refId: "b1" });
    search = "chip=loc-store-khan";
    const v = renderAs(<TaxInvoiceList />);
    expect(await screen.findByText(/Nothing matches/)).toBeInTheDocument();
    v.unmount();
    search = "chip=loc-store-bandra";
    renderAs(<TaxInvoiceList />);
    expect(await screen.findByText("MH-BD-2627-00001")).toBeInTheDocument();
  });

  it("clicking a store chip writes ?chip=, clicking Web clears it", async () => {
    await issueTaxInvoice(base);
    search = "chip=loc-store-khan&reg=07AAEZD1234A1Z6";
    renderAs(<TaxInvoiceList />);
    fireEvent.click(await screen.findByRole("radio", { name: "Web" }));
    expect(replace).toHaveBeenLastCalledWith("/selling/tax-invoices?reg=07AAEZD1234A1Z6");
    fireEvent.click(await screen.findByRole("radio", { name: "Bengaluru Indiranagar store" }));
    expect(replace).toHaveBeenLastCalledWith(expect.stringMatching(/chip=loc-store-indira/));
  });

  it.each(["nope", "loc-bhiwandi", "loc-hq", "web%20"])("an unknown ?chip=%s shows 'Nothing matches', no crash, Export disabled", async (chip) => {
    await issueTaxInvoice(base);
    search = `chip=${chip}`;
    renderAs(<TaxInvoiceList />);
    expect(await screen.findByText(/Nothing matches/)).toBeInTheDocument();
    expect(exportBtn()).toBeDisabled();
  });

  it.each(["nope", "27aaezd1234a1z5", "99ZZZZZ9999Z1Z9"])("an unknown ?reg=%s shows 'Nothing matches'", async (reg) => {
    await issueTaxInvoice(base);
    search = `reg=${reg}`;
    renderAs(<TaxInvoiceList />);
    expect(await screen.findByText(/Nothing matches/)).toBeInTheDocument();
    expect(screen.queryByText("MH-W-2627-000001")).toBeNull();
  });

  it("?reg= filters the credit notes chip too", async () => {
    const mh = await issueTaxInvoice(base);
    const dl = await issueTaxInvoice(khan);
    await issueCreditNote(mh, base.lines, "2026-12-12");
    await issueCreditNote(dl, base.lines, "2026-12-12");
    search = "chip=credit-notes&reg=07AAEZD1234A1Z6";
    renderAs(<TaxInvoiceList />);
    expect(await screen.findByText("DL-CN-2627-00001")).toBeInTheDocument();
    expect(screen.queryByText("MH-CN-2627-00001")).toBeNull();
  });

  it("newest number first within a series", async () => {
    await issueTaxInvoice(base);
    await issueTaxInvoice({ ...base, refId: "o2" });
    await issueTaxInvoice({ ...base, refId: "o3", date: "2027-04-01" });
    renderAs(<TaxInvoiceList />);
    await screen.findByText("MH-W-2627-000001");
    const nums = screen.getAllByText(/^MH-W-/).map((e) => e.textContent);
    expect(nums).toEqual(["MH-W-2728-000001", "MH-W-2627-000002", "MH-W-2627-000001"]);
  });

  it("clicking a credit-note row opens the credit-note view", async () => {
    const inv = await issueTaxInvoice(base);
    const cn = await issueCreditNote(inv, base.lines, "2026-12-12");
    search = "chip=credit-notes";
    renderAs(<TaxInvoiceList />);
    fireEvent.click((await screen.findByText("MH-CN-2627-00001")).closest("tr")!);
    expect(push).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`/selling/credit-notes/view\\?id=${cn.id}$`)));
  });
});

describe("register: CSV", () => {
  const names = ["=HYPERLINK(\"http://x\",\"y\")", "+91 98200 00000", "-Bad", "@SUM(A1)", "Rao, Asha", "Plain Name"];

  it("formula-like customer names are made plain text; commas and quotes are quoted", async () => {
    for (const [i, name] of names.entries()) await issueTaxInvoice({ ...base, refId: `n${i}`, recipient: { name, address: "x" } });
    renderAs(<TaxInvoiceList />);
    await screen.findByText("MH-W-2627-000001");
    fireEvent.click(exportBtn());
    expect(csv.calls).toHaveLength(1);
    const [file, text] = csv.calls[0]!;
    expect(file).toBe("tax-invoices.csv");
    const lines = text.split("\r\n");
    expect(lines[0]).toBe("Number,Date,Customer,Place of supply,Taxable,CGST,SGST,IGST,Total");
    expect(lines).toHaveLength(names.length + 1);
    expect(text).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(text).toContain(",'+91 98200 00000,");
    expect(text).toContain(",'-Bad,");
    expect(text).toContain(",'@SUM(A1),");
    expect(text).toContain(`,"Rao, Asha",`);
    for (const l of lines.slice(1)) expect(l).not.toMatch(/,[=+\-@][^,]*/);
  });

  it("money is written plain (no ₹, no thousands separator) and the place of supply names the code", async () => {
    await issueTaxInvoice({ ...base, lines: [{ ...base.lines[0]!, unitPrice: 1999 }] });
    renderAs(<TaxInvoiceList />);
    await screen.findByText("MH-W-2627-000001");
    fireEvent.click(exportBtn());
    const row = csv.calls[0]![1].split("\r\n")[1]!;
    expect(row).toBe("MH-W-2627-000001,2026-12-11,Asha Rao,Maharashtra (27),1903.81,47.59,47.6,0,1999");
  });

  it("exports only the rows shown, named credit-notes.csv on that chip", async () => {
    const inv = await issueTaxInvoice(base);
    await issueCreditNote(inv, base.lines, "2026-12-12");
    search = "chip=credit-notes";
    renderAs(<TaxInvoiceList />);
    await screen.findByText("MH-CN-2627-00001");
    fireEvent.click(exportBtn());
    const [file, text] = csv.calls[0]!;
    expect(file).toBe("credit-notes.csv");
    expect(text).toContain("MH-CN-2627-00001");
    expect(text).not.toContain("MH-W-2627-000001,");
  });
});

describe("view and print", () => {
  it("print shows money with two decimals, ₹0.00 for no IGST, and the CGST/SGST split", async () => {
    const inv = await issueTaxInvoice(base);
    renderAs(<TaxInvoicePrint id={inv.id} />);
    await screen.findByText("MH-W-2627-000001");
    expect(screen.getAllByText("₹951.43").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹23.78").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹23.79").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹0.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹999.00").length).toBeGreaterThan(0);
    expect(screen.getByText("Reverse charge: No")).toBeInTheDocument();
    expect(screen.getByText(/demo – adviser confirms/)).toBeInTheDocument();
    expect(screen.getByText("Authorised signatory")).toBeInTheDocument();
  });

  it("print shows the issuing GSTIN and address of another state's registration", async () => {
    const inv = await issueTaxInvoice(khan);
    renderAs(<TaxInvoicePrint id={inv.id} />);
    await screen.findByText("DL-KM-2627-00001");
    expect(screen.getByText("07AAEZD1234A1Z6")).toBeInTheDocument();
    expect(screen.getByText("Khan Market, New Delhi, Delhi")).toBeInTheDocument();
    expect(screen.getByText("Delhi (07)")).toBeInTheDocument();
  });

  it("print shows the customer's GSTIN for a B2B invoice", async () => {
    const inv = await issueTaxInvoice({ ...base, recipient: { name: "Acme", address: "Pune", gstin: "27ABCDE1234F1Z5" } });
    renderAs(<TaxInvoicePrint id={inv.id} />);
    expect(await screen.findByText("27ABCDE1234F1Z5")).toBeInTheDocument();
  });

  it.each(["nope", "", " "])("print for unknown id %j says it cannot find it, with a way back", async (id) => {
    renderAs(<TaxInvoicePrint id={id} />);
    expect(await screen.findByText("We can't find that tax invoice.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to tax invoices" })).toHaveAttribute("href", "/selling/tax-invoices");
  });

  it("a credit note prints with the Rule 53 fields: title, its number and date, the original number and date", async () => {
    const inv = await issueTaxInvoice({ ...khan, placeOfSupplyState: "KA" });
    const cn = await issueCreditNote(inv, base.lines, "2026-12-12");
    renderAs(<TaxInvoicePrint id={cn.id} credit />);
    expect(await screen.findByText("DL-CN-2627-00001")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Credit note (demo – adviser confirms)");
    expect(screen.queryByText(/^Tax invoice/)).toBeNull();
    expect(screen.getByText(/Against invoice/)).toHaveTextContent(`Against invoice DL-KM-2627-00001 dated ${formatDate("2026-12-11")}`);
    expect(screen.getByText(`Date ${formatDate("2026-12-12")}`)).toBeInTheDocument();
    for (const t of ["07AAEZD1234A1Z6", "Karnataka (29)", "Reverse charge: No", "Authorised signatory", "Asha Rao"]) expect(screen.getAllByText(new RegExp(t.replace(/[()]/g, "\\$&"))).length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹47.57").length).toBeGreaterThan(0); // IGST
    expect(screen.getByRole("link", { name: "Back to the credit note" })).toHaveAttribute("href", expect.stringContaining(`/selling/credit-notes/view?id=${cn.id}`));
  });

  it("a credit-note id on the invoice print (and an invoice id on the credit-note print) is not found", async () => {
    const inv = await issueTaxInvoice(base);
    const cn = await issueCreditNote(inv, base.lines, "2026-12-12");
    const v = renderAs(<TaxInvoicePrint id={cn.id} />);
    expect(await screen.findByText("We can't find that tax invoice.")).toBeInTheDocument();
    v.unmount();
    renderAs(<TaxInvoicePrint id={inv.id} credit />);
    expect(await screen.findByText("We can't find that credit note.")).toBeInTheDocument();
  });

  it("both views link Print to their own print page", async () => {
    const inv = await issueTaxInvoice(base);
    const cn = await issueCreditNote(inv, base.lines, "2026-12-12");
    const v = renderAs(<TaxInvoiceView id={cn.id} credit />);
    await screen.findByText("MH-CN-2627-00001");
    expect(screen.getByRole("link", { name: "Print" })).toHaveAttribute("href", expect.stringContaining(`/selling/credit-notes/print?id=${cn.id}`));
    expect(screen.getByText(/Corrects invoice/)).toHaveTextContent("MH-W-2627-000001");
    v.unmount();
    renderAs(<TaxInvoiceView id={inv.id} />);
    await screen.findByText("MH-W-2627-000001");
    expect(screen.getByRole("link", { name: "Print" })).toHaveAttribute("href", expect.stringContaining(`/selling/tax-invoices/print?id=${inv.id}`));
  });

  it("an invoice id opened as a credit note (and the other way round) is not found", async () => {
    const inv = await issueTaxInvoice(base);
    const cn = await issueCreditNote(inv, base.lines, "2026-12-12");
    const v = renderAs(<TaxInvoiceView id={inv.id} credit />);
    expect(await screen.findByText("We can't find that credit note.")).toBeInTheDocument();
    v.unmount();
    renderAs(<TaxInvoiceView id={cn.id} />);
    expect(await screen.findByText("We can't find that tax invoice.")).toBeInTheDocument();
  });

  it("the view totals block matches the lines for a multi-line IGST invoice", async () => {
    const inv = await issueTaxInvoice({
      ...khan,
      placeOfSupplyState: "KA",
      lines: [base.lines[0]!, { skuId: "s2", hsn: "4202", description: "Bag", qty: 2, unitPrice: 1180 }],
    });
    renderAs(<TaxInvoiceView id={inv.id} />);
    await screen.findByText("DL-KM-2627-00001");
    const dl = screen.getByText("IGST", { selector: "dt" }).nextElementSibling!;
    expect(dl).toHaveTextContent("₹407.57");
    await waitFor(() => expect(within(screen.getByText("Total", { selector: "dt" }).parentElement!).getByText("₹3,359.00")).toBeInTheDocument());
  });
});
