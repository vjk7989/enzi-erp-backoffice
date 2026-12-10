import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { localToday } from "@enzi/domain/dates";
import type { SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "../purchase-orders/data";
import { PurchaseOrderDetail } from "../purchase-orders/po-detail";
import { addDays } from "../purchase-orders/prefill";
import { renderAs } from "../purchase-orders/test-utils";
import { invoiceRepo } from "./data";
import { InvoiceDetail } from "./invoice-detail";
import { InvoiceForm } from "./invoice-form";
import { InvoiceList } from "./invoice-list";

const push = vi.fn();
const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  replace.mockClear();
  vi.mocked(toast).mockClear();
  search = "";
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const FARAH = "usr-farah"; // finance
const ADITI = "usr-aditi"; // sourcing
const status = async (id: string) => (await invoiceRepo.get(id))!.status;
const total = async () => (await invoiceRepo.list({ pageSize: 1000 })).total;
const DECISIONS = ["Approve for payment", "Mark as paid", "Hold the payment", "Release the hold", "Match it to the order", "Approve and accept the difference"];

type NewInvoice = Omit<SupplierInvoice, "id" | "createdAt" | "updatedAt">;
const draft = (over: Partial<NewInvoice>): NewInvoice => ({
  number: "INV-000100",
  supplierRef: "PC-2001",
  poId: "po-in-000210",
  supplierId: "sup-packcraft",
  invoiceDate: "2026-12-05",
  dueDate: "2027-01-04",
  status: "matched",
  lines: [{ poLineId: "po-in-000210-l1", materialId: "mat-pkg-polymailer", uom: "pcs", qty: 2000, rate: 4.2 }],
  history: [],
  ...over,
});

describe("Invoice list: chips and URL", () => {
  it("?status=difference shows only invoices with a difference, and the chips count them", async () => {
    search = "status=difference";
    renderAs(<InvoiceList />);
    expect(await screen.findByText("ST-2291")).toBeInTheDocument();
    expect(screen.getByText("PC-0951")).toBeInTheDocument();
    expect(screen.queryByText("SH-1187")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Difference to resolve 2$/ })).toBeChecked();
  });

  it("searching keeps the status filter in the URL, and 'All' drops it", async () => {
    search = "status=paid";
    renderAs(<InvoiceList />);
    await screen.findByText("SH-1187");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search invoices" }), { target: { value: "SH" } });
    expect(replace).toHaveBeenLastCalledWith("/buying/invoices?status=paid&q=SH");
    fireEvent.click(screen.getByRole("radio", { name: /^All/ }));
    expect(replace).toHaveBeenLastCalledWith("/buying/invoices");
  });

  it("an unknown status in the URL shows no rows rather than everything", async () => {
    search = "status=nonsense";
    renderAs(<InvoiceList />);
    expect(await screen.findByText("No invoices match. Try another group.")).toBeInTheDocument();
  });

  it("a euro invoice is listed in rupees at the order's rate (FD-7720: 1,200 m × EUR 9.40 × 90.4)", async () => {
    renderAs(<InvoiceList />);
    const row = (await screen.findByText("FD-7720")).closest("tr")!;
    expect(row).toHaveTextContent("₹10,19,712");
    expect(row).toHaveTextContent("Paid");
  });
});

describe("Invoice detail: PO-IN-000212 / ST-2291", () => {
  it("shows value ₹3,74,400 and GST ₹18,720 for the invoice as billed", async () => {
    renderAs(<InvoiceDetail id="inv-000001" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByText("₹3,74,400", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText("₹18,720", { selector: "span" })).toBeInTheDocument();
  });

  it("the match table shows 1,200 m ordered, 1,080 m received and 1,200 m billed", async () => {
    renderAs(<InvoiceDetail id="inv-000001" />);
    const table = await screen.findByRole("table");
    expect(within(table).getAllByText("1,200 m")).toHaveLength(2);
    expect(within(table).getByText("1,080 m")).toBeInTheDocument();
  });

  it("rates keep their paise: a ₹1.10 order rate is not shown as ₹1", async () => {
    renderAs(<InvoiceDetail id="inv-000006" />); // MT-4466: 12,000 care labels at ₹1.10
    const table = await screen.findByRole("table");
    expect(within(table).getAllByText(/1\.10?\b/).length).toBeGreaterThanOrEqual(2);
  });
});

describe("Invoice detail: rate lower than the order", () => {
  it("says the invoice bills less, and offers no credit note", async () => {
    await invoiceRepo.update("inv-000007", {
      status: "difference",
      lines: [{ poLineId: "po-in-000206-l1", materialId: "mat-twl-navy", uom: "m", qty: 600, rate: 400 }],
    });
    renderAs(<InvoiceDetail id="inv-000007" />, FARAH);
    expect(await screen.findByRole("heading", { level: 1, name: /bills ₹12,000 less/ })).toBeInTheDocument();
    expect(screen.getByText(/₹12,000 less than the order and the delivery come to/, { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ask for a credit note" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve and accept the difference" })).toBeInTheDocument();
  });
});

describe("Invoice detail: paid cannot go back", () => {
  for (const who of ["usr-sujith", FARAH]) {
    it(`a paid invoice offers ${who} no action at all`, async () => {
      renderAs(<InvoiceDetail id="inv-000002" />, who);
      expect(await screen.findByRole("heading", { level: 1, name: /SH-1187 from Shree Textiles Surat is paid/ })).toBeInTheDocument();
      for (const name of DECISIONS) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
      expect(await status("inv-000002")).toBe("paid");
    });
  }
});

describe("Invoice detail: on-hold release returns to the right status", () => {
  it("a difference held from its card is released back to a difference", async () => {
    renderAs(<InvoiceDetail id="inv-000001" />, FARAH);
    fireEvent.click(await screen.findByRole("button", { name: "Hold the payment" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Why is it held?"), { target: { value: "Waiting for the credit note" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hold the payment" }));
    await waitFor(async () => expect(await status("inv-000001")).toBe("on-hold"));
    expect((await invoiceRepo.get("inv-000001"))!.heldFrom).toBe("difference");
    fireEvent.click(await screen.findByRole("button", { name: "Release the hold" }));
    await waitFor(async () => expect(await status("inv-000001")).toBe("difference"));
    expect(await screen.findByRole("button", { name: "Approve and accept the difference" })).toBeInTheDocument();
    const after = (await invoiceRepo.get("inv-000001"))!;
    expect(after.heldFrom).toBeUndefined();
    expect(after.holdReason).toBeUndefined();
  });

  it("an approved invoice held and released is approved again and can be paid", async () => {
    renderAs(<InvoiceDetail id="inv-000004" />, FARAH);
    fireEvent.click(await screen.findByRole("button", { name: "Hold the payment" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Why is it held?"), { target: { value: "Bank details changed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hold the payment" }));
    await waitFor(async () => expect(await status("inv-000004")).toBe("on-hold"));
    fireEvent.click(await screen.findByRole("button", { name: "Release the hold" }));
    await waitFor(async () => expect(await status("inv-000004")).toBe("approved"));
    expect(await screen.findByRole("button", { name: "Mark as paid" })).toBeInTheDocument();
  });

  it("the seeded MK-0615 hold is released back to matched", async () => {
    renderAs(<InvoiceDetail id="inv-000011" />, "usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Release the hold" }));
    await waitFor(async () => expect(await status("inv-000011")).toBe("matched"));
  });

  it("a hold reason of only spaces cannot be submitted", async () => {
    renderAs(<InvoiceDetail id="inv-000006" />, FARAH);
    fireEvent.click(await screen.findByRole("button", { name: "Hold the payment" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Why is it held?"), { target: { value: "   " } });
    expect(within(dialog).getByRole("button", { name: "Hold the payment" })).toBeDisabled();
  });

  it("an approval note of only spaces cannot be submitted", async () => {
    renderAs(<InvoiceDetail id="inv-000001" />, FARAH);
    fireEvent.click(await screen.findByRole("button", { name: "Approve and accept the difference" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Why is the difference accepted?"), { target: { value: " \n " } });
    expect(within(dialog).getByRole("button", { name: "Approve it" })).toBeDisabled();
  });
});

describe("Invoice detail: roles", () => {
  it("sourcing sees the credit-note link on a difference but cannot approve or hold", async () => {
    renderAs(<InvoiceDetail id="inv-000001" />, ADITI);
    expect(await screen.findByRole("link", { name: "Ask for a credit note" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve and accept the difference" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Hold the payment" })).not.toBeInTheDocument();
  });

  it("sourcing cannot release a hold or pay", async () => {
    const { unmount } = renderAs(<InvoiceDetail id="inv-000011" />, ADITI);
    await screen.findByText(/On hold: Waiting for the supplier's bank details/);
    expect(screen.queryByRole("button", { name: "Release the hold" })).not.toBeInTheDocument();
    unmount();
    renderAs(<InvoiceDetail id="inv-000004" />, ADITI);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Mark as paid" })).not.toBeInTheDocument();
  });

  it("finance can match a draft", async () => {
    renderAs(<InvoiceDetail id="inv-000012" />, FARAH);
    fireEvent.click(await screen.findByRole("button", { name: "Match it to the order" }));
    await waitFor(async () => expect(await status("inv-000012")).toBe("matched"));
  });

  it("warehouse sees no decisions on a draft", async () => {
    renderAs(<InvoiceDetail id="inv-000012" />, "usr-rajesh");
    await screen.findByRole("heading", { level: 1 });
    for (const name of DECISIONS) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  });
});

describe("A second invoice on the same PO line", () => {
  it("an earlier matched invoice still reads as matching after a second invoice arrives", async () => {
    const a = await invoiceRepo.create(draft({ number: "INV-000100", supplierRef: "PC-2001" }));
    await invoiceRepo.create(
      draft({
        number: "INV-000101",
        supplierRef: "PC-2002",
        status: "difference",
        lines: [{ poLineId: "po-in-000210-l1", materialId: "mat-pkg-polymailer", uom: "pcs", qty: 1500, rate: 4.2 }],
      }),
    );
    renderAs(<InvoiceDetail id={a.id} />);
    expect(await screen.findByRole("heading", { level: 1, name: /PC-2001 .* matches the order and the delivery/ })).toBeInTheDocument();
  });

  it("the new-invoice form starts at received − already billed: 0 m on PO-IN-000212 after ST-2291", async () => {
    search = "po=po-in-000212";
    renderAs(<InvoiceForm />, FARAH);
    expect(await screen.findByLabelText("Quantity billed, line 1")).toHaveValue("0");
    expect(screen.getByText(/already billed 1,200 m/)).toBeInTheDocument();
  });

  it("an invoice with every line at zero is refused and nothing is saved", async () => {
    search = "po=po-in-000212";
    renderAs(<InvoiceForm />, FARAH);
    await screen.findByLabelText("Quantity billed, line 1");
    fireEvent.change(screen.getByLabelText("Quantity billed, line 1"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Number on their invoice"), { target: { value: "ST-2300" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("Add at least one line")).toBeInTheDocument();
    expect(await total()).toBe(12);
  });

  it("a second invoice saved through the form adds to the order's invoiced quantity", async () => {
    search = "po=po-in-000208"; // 400 m received, nothing billed
    renderAs(<InvoiceForm />, FARAH);
    expect(await screen.findByLabelText("Quantity billed, line 1")).toHaveValue("400");
    fireEvent.change(screen.getByLabelText("Number on their invoice"), { target: { value: "SH-1300" } });
    fireEvent.change(screen.getByLabelText("Quantity billed, line 1"), { target: { value: "250" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await poRepo.get("po-in-000208"))!.lines[0].invoicedQty).toBe(250);
  });

  it("the order's Invoice card shows every invoice on the order, not just the first", async () => {
    await invoiceRepo.create(
      draft({
        number: "INV-000101",
        supplierRef: "ST-2300",
        poId: "po-in-000212",
        supplierId: "sup-shree",
        status: "draft",
        lines: [{ poLineId: "po-in-000212-l1", materialId: "mat-jer-ember", uom: "m", qty: 10, rate: 312 }],
      }),
    );
    renderAs(<PurchaseOrderDetail id="po-in-000212" />);
    expect(await screen.findByRole("link", { name: "ST-2291" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ST-2300" })).toHaveAttribute("href", expect.stringMatching(/^\/buying\/invoices\/view\?id=inv-/));
  });
});

describe("New invoice from a PO: refusals and defaults", () => {
  it("refuses a cancelled order", async () => {
    search = "po=po-in-000221";
    renderAs(<InvoiceForm />, FARAH);
    expect(await screen.findByText(/PO-IN-000221/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Quantity billed, line 1")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save as draft" })).not.toBeInTheDocument();
  });

  it("refuses an unknown order", async () => {
    search = "po=po-nope";
    renderAs(<InvoiceForm />, FARAH);
    expect(await screen.findByText("We can't find that purchase order.")).toBeInTheDocument();
  });

  it("the order picker leaves out cancelled, draft and nothing-received orders", async () => {
    renderAs(<InvoiceForm />, FARAH);
    const box = await screen.findByRole("combobox", { name: "Purchase order" });
    fireEvent.pointerDown(box, { button: 0, ctrlKey: false, pointerType: "mouse" });
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
    expect(options.some((t) => t.startsWith("PO-IN-000212"))).toBe(true);
    for (const n of ["PO-IN-000221", "PO-SG-000008", "PO-IN-000219", "PO-IN-000211"]) expect(options.some((t) => t.startsWith(n))).toBe(false);
  });

  it("a duplicate number with other case and spaces is refused for the same supplier", async () => {
    search = "po=po-in-000208"; // Shree, who already sent ST-2291
    renderAs(<InvoiceForm />, FARAH);
    fireEvent.change(await screen.findByLabelText("Number on their invoice"), { target: { value: "  st-2291 " } });
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("This supplier invoice number is already recorded.")).toBeInTheDocument();
    expect(await total()).toBe(12);
  });

  it("the same number from a different supplier is accepted", async () => {
    search = "po=po-in-000210"; // PackCraft
    renderAs(<InvoiceForm />, FARAH);
    fireEvent.change(await screen.findByLabelText("Number on their invoice"), { target: { value: "ST-2291" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await total()).toBe(13);
  });

  it("an invoice number of only spaces is refused", async () => {
    search = "po=po-in-000210";
    renderAs(<InvoiceForm />, FARAH);
    fireEvent.change(await screen.findByLabelText("Number on their invoice"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Match it to the order" }));
    expect(await screen.findByText("Enter the number on the supplier's invoice")).toBeInTheDocument();
    expect(await total()).toBe(12);
  });

  it("dates default to local today and today + the order's Net days", async () => {
    search = "po=po-in-000208"; // Net 45 days
    renderAs(<InvoiceForm />, FARAH);
    expect(await screen.findByLabelText("Invoice date")).toHaveValue(localToday());
    expect(screen.getByLabelText("Due date")).toHaveValue(addDays(localToday(), 45));
  });

  it("a lower rate is matched as a difference and the preview says less", async () => {
    search = "po=po-in-000210";
    renderAs(<InvoiceForm />, FARAH);
    fireEvent.change(await screen.findByLabelText("Number on their invoice"), { target: { value: "PC-1100" } });
    fireEvent.change(screen.getByLabelText("Rate billed, line 1"), { target: { value: "4" } });
    expect(screen.getByText(/This is ₹600 less than we owe\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Match it to the order" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await invoiceRepo.list({ pageSize: 100 })).items.find((i) => i.supplierRef === "PC-1100")!;
    expect(made.status).toBe("difference");
  });

  it("warehouse cannot record an invoice", async () => {
    renderAs(<InvoiceForm />, "usr-rajesh");
    expect(await screen.findByText(/Only sourcing, finance or the founder can record an invoice/)).toBeInTheDocument();
  });
});

describe("Currency other than INR", () => {
  it("a euro order is billed in euros: billing 320 m against 300 m received is EUR 620 more", async () => {
    search = "po=po-sg-000001";
    renderAs(<InvoiceForm />, FARAH);
    expect(await screen.findByLabelText("Quantity billed, line 1")).toHaveValue("300");
    expect(screen.getByLabelText("Rate billed, line 1")).toHaveValue("31");
    fireEvent.change(screen.getByLabelText("Quantity billed, line 1"), { target: { value: "320" } });
    expect(screen.getByText("This is EUR 620 more than we owe.")).toBeInTheDocument();
  });

  it("a euro invoice detail shows its value in euros with the rupee figure", async () => {
    renderAs(<InvoiceDetail id="inv-000009" />);
    await screen.findByRole("heading", { level: 1, name: /FD-7720 .* is paid/ });
    expect(screen.getByText(/EUR 11,280/)).toBeInTheDocument();
    expect(screen.getByText(/₹10,19,712/)).toBeInTheDocument();
  });
});
