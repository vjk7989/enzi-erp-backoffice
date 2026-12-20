import { screen, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import type { Actor } from "@enzi/domain/procurement/requisition";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { transferRepo } from "../../stock/transfers/data";
import { makeTransferDoc, transferDocRepo } from "./data";
import { TransferDocPage } from "./transfer-doc";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const WAREHOUSE = "usr-rajesh";
const FOUNDER = "usr-sujith";
const warehouse: Actor = { id: WAREHOUSE, name: "Warehouse user", role: "warehouse" };

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-20T10:00:00+05:30"));
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

async function pick(id: string, lines?: { skuId: string; qty: number }[]) {
  const t = (await transferRepo.get(id))!;
  await transferRepo.update(id, { status: "picked", lines: (lines ?? t.lines).map((x) => ({ skuId: x.skuId, qty: x.qty, pickedQty: x.qty })) });
}
/** Picks and makes the doc in the store, outside the page. */
async function made(id: string) {
  await pick(id);
  const r = await makeTransferDoc(id, warehouse);
  if (!r.ok) throw new Error(r.error);
  return r.doc;
}

describe("the e-way bill line at the ₹50,000 limit (R7)", () => {
  it("₹50,000.00 is optional", async () => {
    const doc = await made("tr-seed-5");
    await transferDocRepo.update(doc.id, { total: 50000 });
    renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    const card = within(await screen.findByLabelText("E-way bill"));
    expect(card.getByText("Optional: ₹50,000 or less.")).toBeInTheDocument();
  });

  it("₹50,000.01 is needed before dispatch", async () => {
    const doc = await made("tr-seed-5");
    await transferDocRepo.update(doc.id, { total: 50000.01 });
    renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    const card = within(await screen.findByLabelText("E-way bill"));
    expect(card.getByText("Needed before dispatch: over ₹50,000.")).toBeInTheDocument();
    expect(screen.getByText("₹50,000.01")).toBeInTheDocument();
  });
});

describe("print and navigation (§4.1)", () => {
  it("the bar and the e-way bill card are hidden in print; the invoice is not", async () => {
    await made("tr-seed-5");
    renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    const card = await screen.findByLabelText("E-way bill");
    expect(card).toHaveClass("print:hidden");
    const print = screen.getByRole("button", { name: "Print or save as PDF" });
    expect(print.parentElement).toHaveClass("print:hidden");
    const title = screen.getByText("Tax invoice (stock transfer between own GSTINs)");
    expect(title.closest(".print\\:hidden")).toBeNull();
  });

  it("the bar links back to the transfer", async () => {
    await made("tr-seed-5");
    renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    const back = await screen.findByRole("link", { name: "Back to TR-000005" });
    expect(back).toHaveAttribute("href", "/stock/transfers/view?id=tr-seed-5");
  });

  it("before the doc is made: a preview, no print button, and a back link", async () => {
    await pick("tr-seed-5");
    renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    expect(await screen.findByText("Preview: the tax invoice is not made yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Print or save as PDF" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to TR-000005" })).toBeInTheDocument();
  });
});

describe("place of supply (R2)", () => {
  it("TR-000006 to Indiranagar is Karnataka (29)", async () => {
    await made("tr-seed-6");
    renderAs(<TransferDocPage id="tr-seed-6" />, WAREHOUSE);
    expect(await screen.findByText("Place of supply: Karnataka (29)")).toBeInTheDocument();
  });

  it("TR-000007 to Jubilee Hills is Telangana (36)", async () => {
    await made("tr-seed-7");
    renderAs(<TransferDocPage id="tr-seed-7" />, WAREHOUSE);
    expect(await screen.findByText("Place of supply: Telangana (36)")).toBeInTheDocument();
  });
});

describe("access and read-only", () => {
  it("a store user gets AccessDenied even when a doc exists, and sees no invoice", async () => {
    await made("tr-seed-5");
    renderAs(<TransferDocPage id="tr-seed-5" />, "usr-priya");
    expect(await screen.findByText(/You don't have access to Warehouse/)).toBeInTheDocument();
    expect(screen.queryByText("Tax invoice (stock transfer between own GSTINs)")).not.toBeInTheDocument();
  });

  it("the card is read-only for the founder once the transfer is dispatched", async () => {
    await made("tr-seed-5");
    await transferRepo.update("tr-seed-5", { status: "dispatched" });
    renderAs(<TransferDocPage id="tr-seed-5" />, FOUNDER);
    const card = within(await screen.findByLabelText("E-way bill"));
    for (const label of ["Vehicle number", "Transporter", "Distance (km)", "E-way bill number"]) expect(card.getByLabelText(label)).toBeDisabled();
    expect(card.queryByRole("button", { name: "Save e-way bill" })).not.toBeInTheDocument();
  });

  it("a qc user sees the preview of a picked transfer but no Make tax invoice", async () => {
    await pick("tr-seed-5");
    renderAs(<TransferDocPage id="tr-seed-5" />, "usr-meera");
    expect(await screen.findByText("Preview: the tax invoice is not made yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make tax invoice" })).not.toBeInTheDocument();
  });
});

describe("other page states", () => {
  it("a cancelled transfer with no doc says so", async () => {
    await transferRepo.update("tr-seed-5", { status: "cancelled" });
    renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    expect(await screen.findByText("TR-000005 was cancelled, so there is no tax invoice.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make tax invoice" })).not.toBeInTheDocument();
  });

  it("an unknown id says the transfer cannot be found", async () => {
    renderAs(<TransferDocPage id="nope" />, WAREHOUSE);
    expect(await screen.findByText("We can't find that transfer.")).toBeInTheDocument();
  });
});
