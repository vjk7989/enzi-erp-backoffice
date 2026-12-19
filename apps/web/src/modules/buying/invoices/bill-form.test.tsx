import { fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import fx from "@/src/data/seed/fx.json";
import { grniRows } from "../../money/payables/grni";
import { loadPostingData, pendingPostings } from "../../money/posting";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { BillForm } from "./bill-form";
import { invoiceRepo } from "./data";
import { InvoiceList } from "./invoice-list";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const SOURCING = "usr-aditi";
const pick = async (id: string, option: RegExp) => {
  fireEvent.pointerDown(document.getElementById(id)!, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
async function fill(rate: string, ref = "PC/2627/0412") {
  renderAs(<BillForm />, SOURCING);
  await screen.findByRole("heading", { name: "Bill without a PO" });
  await pick("bill-supplier", /^PackCraft Bhiwandi/);
  type("bill-ref", ref);
  await pick("bill-service-0", /SVC-PACK-DESIGN/);
  type("bill-rate-0", rate);
}
const record = () => fireEvent.click(screen.getByRole("button", { name: "Record bill" }));
const alertText = async () => (await screen.findAllByRole("alert")).map((a) => a.textContent).join(" ");

describe("Bill without a PO", () => {
  it("records the PackCraft bill as a service record and a matched invoice, then opens the invoice", async () => {
    await fill("60000");
    expect(document.getElementById("bill-tax-0")).toHaveValue("18");
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const po = (await poRepo.list({ pageSize: 500 })).items.find((p) => p.history[0]?.text.startsWith("Recorded from bill"))!;
    expect(po).toMatchObject({ kind: "service", status: "received", purpose: "Bill PC/2627/0412", supplierId: "sup-packcraft", deliverToId: "loc-hq" });
    expect(po.lines[0]).toMatchObject({ receivedQty: 1, invoicedQty: 1, accountCode: "6410" });
    const inv = (await invoiceRepo.list({ pageSize: 500 })).items.find((i) => i.supplierRef === "PC/2627/0412")!;
    expect(inv).toMatchObject({ status: "matched", poId: po.id });
    expect(inv.history[0]!.text).toMatch(/recorded the bill PC\/2627\/0412 without a purchase order\.$/);
    expect(vi.mocked(toast)).toHaveBeenCalledWith(`Bill ${inv.number} recorded. Its service record is ${po.number}.`);
    expect(push).toHaveBeenCalledWith(`/buying/invoices/view?id=${inv.id}`);
  });

  it("shows the totals before saving", async () => {
    await fill("60000");
    expect(screen.getByText("Total").nextElementSibling).toHaveTextContent("₹70,800");
  });

  it("refuses a bill that needs approval and saves nothing", async () => {
    const before = (await poRepo.list({ pageSize: 500 })).total;
    await fill("169500");
    record();
    expect(await alertText()).toContain("This bill comes to ₹2,00,010 with GST, which needs approval (founder). Raise a service order and send it for approval instead.");
    expect((await poRepo.list({ pageSize: 500 })).total).toBe(before);
    expect(push).not.toHaveBeenCalled();
  });

  it("allows 1,69,400", async () => {
    await fill("169400");
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("refuses the same ref twice, in any case", async () => {
    await fill("60000");
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const total = (await poRepo.list({ pageSize: 500 })).total;
    type("bill-ref", "pc/2627/0412");
    record();
    expect(await alertText()).toContain("This supplier invoice number is already recorded.");
    expect((await poRepo.list({ pageSize: 500 })).total).toBe(total);
  });

  it("refuses a zero rate", async () => {
    await fill("0");
    record();
    expect(await alertText()).toContain("Enter a rate above zero.");
  });

  it("a missing service gets its own sentence", async () => {
    renderAs(<BillForm />, SOURCING);
    await screen.findByRole("heading", { name: "Bill without a PO" });
    await pick("bill-supplier", /^PackCraft Bhiwandi/);
    type("bill-ref", "X-1");
    type("bill-rate-0", "100");
    record();
    expect(await alertText()).toContain("Choose a service.");
  });

  it("only offers services in the picker", async () => {
    renderAs(<BillForm />, SOURCING);
    await screen.findByRole("heading", { name: "Bill without a PO" });
    fireEvent.pointerDown(document.getElementById("bill-service-0")!, { button: 0, ctrlKey: false, pointerType: "mouse" });
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
    expect(options).toHaveLength(3);
  });

  it("the designer cannot open the form", async () => {
    renderAs(<BillForm />, "usr-kabir");
    expect(await screen.findByText("Only sourcing, finance or the founder can record a bill.")).toBeInTheDocument();
  });

  it("finance approves it and the runner posts Dr 6410 / Dr 1400 / Cr 2500, plus the SG tail", async () => {
    await fill("60000");
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const inv = (await invoiceRepo.list({ pageSize: 500 })).items.find((i) => i.supplierRef === "PC/2627/0412")!;
    await invoiceRepo.update(inv.id, { status: "approved" });
    const pending = pendingPostings(await loadPostingData());
    const drafts = pending.drafts.filter((d) => d.source.id === inv.id);
    expect(pending.exceptions.filter((e) => e.sourceId === inv.id)).toEqual([]);
    const main = drafts.find((d) => d.companyId === "co-in")!;
    expect(main.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["6410", 6000000, 0], ["1400", 1080000, 0], ["2500", 0, 7080000]]);
    expect(drafts.find((d) => d.companyId === "co-sg")!.lines.map((l) => l.account)).toEqual(["1250", "2000"]);
  });

  it("the service record stays out of the GRNI list", async () => {
    await fill("60000");
    record();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const pos = (await poRepo.list({ pageSize: 500 })).items;
    const done = { ...pos.find((p) => p.kind === "service")!, lines: [{ ...pos.find((p) => p.kind === "service")!.lines[0]!, invoicedQty: 0 }] } as PurchaseOrder;
    expect(grniRows([done], fx as never, "2026-12-10")).toEqual([]);
    expect(grniRows([{ ...done, kind: undefined }], fx as never, "2026-12-10")).toHaveLength(1);
  });
});

describe("Supplier invoices list", () => {
  it("shows Bill without a PO to sourcing, not to the designer", async () => {
    renderAs(<InvoiceList />, SOURCING);
    expect(await screen.findByRole("link", { name: "Bill without a PO" })).toHaveAttribute("href", "/buying/invoices/bill");
  });
  it("hides it from the designer", async () => {
    renderAs(<InvoiceList />, "usr-kabir");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Bill without a PO" })).not.toBeInTheDocument();
  });
});
