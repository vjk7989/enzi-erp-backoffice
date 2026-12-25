import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { SupplierInvoiceSchema, type InvoiceStatus, type SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildAttention, type AttentionData, type Person } from "../../attention/engine";
import type { MoneyData } from "../../attention/money-items";
import { createRun, toPayableInvoice } from "../../money/payment-runs/data";
import { loadPostingData, pendingPostings } from "../../money/posting";
import { poRepo } from "../purchase-orders/data";
import { PurchaseOrderDetail } from "../purchase-orders/po-detail";
import { renderAs } from "../purchase-orders/test-utils";
import { invoiceRegister, spendBySupplier } from "../reports/aggregate";
import { supplierRepo } from "../suppliers/data";
import { tdsAtApproval } from "../tds";
import { BillForm } from "./bill-form";
import { invoiceRepo, rejectInvoiceNow, syncPoInvoiced } from "./data";
import { InvoiceDetail } from "./invoice-detail";
import { InvoiceForm } from "./invoice-form";

// E31.6 edge cases on stored data and screens: the order's other invoices, the double click, the number, and every place money is added up.

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  search = "";
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T06:00:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const FARAH = "usr-farah"; // finance
const CTX = { user: { id: FARAH, name: "Farah Khan", role: "finance" as const }, at: "2026-12-22T06:00:00.000Z" };
const PO = "po-in-000210"; // PackCraft: 3,000 pcs received at 4.20 with 18 % tax, nothing billed in the seed
const get = async (id: string) => (await invoiceRepo.get(id))!;
const billedOn = async (poId: string) => (await poRepo.get(poId))!.lines[0]!.invoicedQty;
const all = async () => (await invoiceRepo.list({ pageSize: 10_000 })).items;
const orders = async () => (await poRepo.list({ pageSize: 10_000 })).items;

/** Stores an invoice on PO as `id`; `day` places it before or after the others. */
async function add(id: string, day: string, status: InvoiceStatus, qty: number, over: Partial<SupplierInvoice> = {}, rate = 4.2) {
  await invoiceRepo.createWithId(id, {
    number: `INV-${id}`,
    supplierRef: `REF-${id}`,
    poId: PO,
    supplierId: "sup-packcraft",
    invoiceDate: `2026-12-${day}`,
    dueDate: "2026-12-31",
    status,
    lines: [{ poLineId: "po-in-000210-l1", materialId: "mat-pkg-polymailer", uom: "pcs", qty, rate }],
    history: [{ at: CTX.at, by: "Test", text: "Recorded." }],
    ...over,
  });
  await syncPoInvoiced(PO);
}

describe("E31.6 the order after a rejection", () => {
  it("drops the billed quantity and settles the later difference; a difference that stays is not saved", async () => {
    await add("a", "02", "matched", 2000);
    await add("b", "03", "difference", 1000 + 500); // 500 more than what is left; fits once a is gone
    await add("c", "04", "difference", 3000); // still more than what is left
    expect(await billedOn(PO)).toBe(6500);
    const c = await get("c");
    expect(await rejectInvoiceNow("a", "wrong", CTX)).toBeUndefined();
    expect(await billedOn(PO)).toBe(4500);
    const b = await get("b");
    expect(b.status).toBe("matched");
    expect(b.history).toHaveLength(2);
    expect(await get("c")).toEqual(c);
  });

  it("leaves approved, paid, held, draft and rejected siblings exactly as they were", async () => {
    await add("a", "02", "matched", 3000);
    await add("ap", "03", "approved", 10);
    await add("pd", "04", "paid", 10);
    await add("hd", "05", "on-hold", 10, { heldFrom: "difference", holdReason: "query" });
    await add("dr", "06", "draft", 10);
    await add("rj", "07", "rejected", 10, { rejectReason: "old" });
    const ids = ["ap", "pd", "hd", "dr", "rj"];
    const before = await Promise.all(ids.map(get));
    expect(await rejectInvoiceNow("a", "wrong", CTX)).toBeUndefined();
    expect(await Promise.all(ids.map(get))).toEqual(before);
    expect(await billedOn(PO)).toBe(40);
  });

  it("writes a tolerance note when a difference is now within tolerance, and clears one that no longer holds", async () => {
    await add("a", "02", "matched", 1000);
    // 4.21 against 4.20: 2,500 x 0.01 plus 18 % = 29.50; billed 12,419.50, so 62.10 is allowed.
    await add("b", "03", "difference", 2500, { resolution: "old note" }, 4.21);
    // Stored as matched within tolerance, but it bills more than what is left after b.
    await add("c", "04", "matched", 1000, { resolution: "Within the invoice tolerance: old." });
    expect(await rejectInvoiceNow("a", "wrong", CTX)).toBeUndefined();
    expect(await get("b")).toMatchObject({ status: "matched", resolution: "Within the invoice tolerance: ₹29.50 of ₹62.10 allowed." });
    const c = await get("c");
    expect(c.status).toBe("difference");
    expect(c.resolution).toBeUndefined();
  });

  it("a refused or unknown rejection changes nothing", async () => {
    await add("a", "02", "approved", 2000);
    await add("b", "03", "difference", 1500);
    const before = [await all(), await orders()];
    expect(await rejectInvoiceNow("a", "wrong", CTX)).toContain("ask the supplier for a credit note");
    expect(await rejectInvoiceNow("b", " ", CTX)).toBeTruthy();
    expect(await rejectInvoiceNow("nope", "wrong", CTX)).toBeTruthy();
    expect([await all(), await orders()]).toEqual(before);
  });

  it("two rejections at once leave one history line on the invoice and one on the sibling", async () => {
    await add("a", "02", "matched", 2000);
    await add("b", "03", "difference", 1500);
    await Promise.all([rejectInvoiceNow("a", "wrong", CTX), rejectInvoiceNow("a", "wrong", CTX)]);
    expect((await get("a")).history).toHaveLength(2);
    expect(await get("b")).toMatchObject({ status: "matched" });
    expect((await get("b")).history).toHaveLength(2);
    expect(await billedOn(PO)).toBe(1500);
  });
});

describe("E31.6 on the screens", () => {
  it("a double click rejects once, and the rejected invoice offers no further action", async () => {
    await add("a", "02", "matched", 2000);
    renderAs(<InvoiceDetail id="a" />, FARAH);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    const go = await screen.findByRole("button", { name: "Reject it" });
    expect(go).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Why is it rejected?"), { target: { value: "Wrong goods" } });
    fireEvent.click(go);
    fireEvent.click(go);
    expect(await screen.findByText("Rejected: Wrong goods")).toBeInTheDocument();
    expect((await get("a")).history).toHaveLength(2);
    expect(vi.mocked(toast)).toHaveBeenCalledTimes(1);
    for (const name of [/^Reject/, /Approve/, /Hold the payment/, /Release/, /Match it/]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("the number can be recorded again on the order, starting from what is unbilled again", async () => {
    await add("a", "02", "matched", 3000, { supplierRef: "PC-777" });
    await rejectInvoiceNow("a", "wrong", CTX);
    search = `po=${PO}`;
    renderAs(<InvoiceForm />, FARAH);
    const ref = await screen.findByLabelText("Number on their invoice");
    expect(screen.getByLabelText("Quantity billed, line 1")).toHaveValue("3000");
    fireEvent.change(ref, { target: { value: "pc 777" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const again = (await all()).find((i) => i.supplierRef === "pc 777")!;
    expect(again).toMatchObject({ status: "draft", poId: PO });
    // And that second one can be rejected too.
    expect(await rejectInvoiceNow(again.id, "wrong again", CTX)).toBeUndefined();
    expect(await billedOn(PO)).toBe(0);
  });

  it("the order page shows it as rejected and nothing as invoiced", async () => {
    await add("a", "02", "matched", 3000);
    await rejectInvoiceNow("a", "wrong", CTX);
    renderAs(<PurchaseOrderDetail id={PO} />, FARAH);
    const row = (await screen.findByRole("link", { name: "REF-a" })).closest("li")!;
    expect(row).toHaveTextContent("Rejected");
    const table = screen.getAllByRole("table").find((t) => within(t).queryByRole("columnheader", { name: "Invoiced" }))!;
    const at = within(table).getAllByRole("columnheader").findIndex((h) => h.textContent === "Invoiced");
    expect(within(table).getAllByRole("row")[1]!.children[at]).toHaveTextContent(/^0 pcs$/);
  });
});

describe("E31.6 a rejected invoice is counted nowhere", () => {
  it("is not posted to the books and is refused by a payment run", async () => {
    // inv-000007 is matched in the seed; approved it would post, so its absence means the rejection.
    const posts = async () => pendingPostings({ ...(await loadPostingData()), journals: [] });
    const mentions = (p: Awaited<ReturnType<typeof posts>>) =>
      [...p.drafts.map((d) => d.source.id), ...p.exceptions.map((e) => e.sourceId)].filter((id) => id === "inv-000007");
    await invoiceRepo.update("inv-000007", { status: "approved" });
    expect(mentions(await posts()).length).toBeGreaterThan(0);
    await invoiceRepo.update("inv-000007", { status: "matched" });
    expect(await rejectInvoiceNow("inv-000007", "wrong", CTX)).toBeUndefined();
    expect(mentions(await posts())).toEqual([]);

    const supplier = (await supplierRepo.get("sup-packcraft"))!;
    expect(supplier.status).toBe("active");
    await add("a", "02", "matched", 3000);
    await rejectInvoiceNow("a", "wrong", CTX);
    const run = await createRun({ companyId: "co-sg", currency: "INR", payDate: "2026-12-22", items: [{ supplierId: "sup-packcraft", invoiceIds: ["a"], creditNoteIds: [] }] }, CTX);
    expect(run).toEqual({ ok: false, error: "Invoice INV-a is not approved." });
  });

  it("is not in the year's purchases that decide TDS", async () => {
    const note = async () => (await tdsAtApproval("invoice", "inv-000001"))!.note;
    const before = await note();
    const { id: _i, createdAt: _c, updatedAt: _u, ...shree } = await get("inv-000001");
    const extra = await invoiceRepo.create({ ...shree, number: "INV-000098", supplierRef: "ST-9", status: "approved" });
    expect(await note()).not.toBe(before);
    await invoiceRepo.update(extra.id, { status: "matched" });
    await rejectInvoiceNow(extra.id, "wrong", CTX);
    expect(await note()).toBe(before);
  });

  it("is not in Needs attention, and does not raise the amount of another invoice's item", async () => {
    await add("a", "02", "difference", 3000);
    await add("b", "03", "difference", 3500); // 500 over once a is gone
    await rejectInvoiceNow("a", "wrong", CTX);
    const farah: Person = { id: FARAH, name: "Farah Khan", role: "finance", status: "active" };
    const mine = (await all()).filter((i) => i.poId === PO);
    const po = (await poRepo.get(PO))!;
    const data = {
      pos: [po], rfqs: [], samples: [], requisitions: [], contractItems: [], users: [farah], supplierName: () => "PackCraft", materialName: () => "Mailer",
      invoices: mine, payables: mine.map((i) => ({ ...toPayableInvoice(i, po), dueDate: "2026-10-01" })),
    } as unknown as AttentionData & MoneyData;
    // The order itself may need someone; only the invoice and payment items matter here.
    const items = buildAttention(data, farah, "2026-12-22").filter((i) => i.kind === "invoice-difference" || i.kind === "payment-overdue");
    expect(items.map((i) => i.id)).toEqual(["invoice-b"]);
    expect(JSON.stringify(items)).toContain("2,100"); // 500 x 4.20
  });

  it("stays in the invoice register as a rejected row without a difference, and does not raise the next one's", async () => {
    await add("a", "02", "matched", 3000);
    await add("b", "03", "difference", 3000);
    const rows = async () => invoiceRegister((await all()).filter((i) => i.poId === PO), await orders(), { from: "2026-12-01", to: "2026-12-31", companyId: "" });
    expect((await rows()).map((r) => [r.invoice.id, r.differenceInr])).toEqual([["b", 12_600], ["a", 0]]);
    await rejectInvoiceNow("a", "wrong", CTX);
    expect((await rows()).map((r) => [r.invoice.id, r.invoice.status, r.differenceInr])).toEqual([["b", "matched", 0], ["a", "rejected", 0]]);
  });

  it("a rejected bill without an order, entered again, is one bill in Spend by supplier", async () => {
    const spend = async () => spendBySupplier(await orders()).find((r) => r.key === "sup-packcraft")!.spendInr;
    const before = await spend();
    const pick = async (id: string, option: RegExp) => {
      fireEvent.pointerDown(document.getElementById(id)!, { button: 0, ctrlKey: false, pointerType: "mouse" });
      fireEvent.click(await screen.findByRole("option", { name: option }));
    };
    const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
    const record = async () => {
      push.mockClear();
      renderAs(<BillForm />, FARAH);
      await screen.findByRole("heading", { name: "Bill without a PO" });
      await pick("bill-supplier", /^PackCraft Bhiwandi/);
      type("bill-ref", "SVC-1");
      await pick("bill-service-0", /SVC-PACK-DESIGN/);
      type("bill-rate-0", "1000");
      fireEvent.click(screen.getByRole("button", { name: "Record bill" }));
      await waitFor(() => expect(push).toHaveBeenCalled());
      cleanup();
    };
    await record();
    expect(await spend()).toBe(before + 1180); // 1,000 plus 18 %
    const first = (await all()).find((i) => i.supplierRef === "SVC-1")!;
    expect(await rejectInvoiceNow(first.id, "wrong", CTX)).toBeUndefined();
    await record();
    expect((await all()).filter((i) => i.supplierRef === "SVC-1").map((i) => i.status).sort()).toEqual(["matched", "rejected"]);
    expect(await spend()).toBe(before + 1180);
  });
});

it("a saved rejected invoice reads back with its reason; one from before E31.6 still loads", async () => {
  await rejectInvoiceNow("inv-000012", "wrong", CTX);
  expect(await get("inv-000012")).toMatchObject({ status: "rejected", rejectReason: "wrong" });
  expect(SupplierInvoiceSchema.safeParse(await get("inv-000006")).success).toBe(true);
});
