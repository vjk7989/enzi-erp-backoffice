import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { transferRepo } from "../../stock/transfers/data";
import { transferDocRepo } from "./data";
import { TransferDocPage } from "./transfer-doc";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const WAREHOUSE = "usr-rajesh";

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

describe("R9 page states", () => {
  it("TR-000004 stays inside one GSTIN", async () => {
    renderAs(<TransferDocPage id="tr-seed-4" />, WAREHOUSE);
    expect(await screen.findByText(/share GSTIN 27AAEZD1234A1Z5, so this transfer needs no tax document\.$/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make tax invoice" })).not.toBeInTheDocument();
  });

  it("a requested TR-000006 asks for the pick first", async () => {
    renderAs(<TransferDocPage id="tr-seed-6" />, WAREHOUSE);
    expect(await screen.findByText("Pick TR-000006 first. The tax invoice uses the picked pieces.")).toBeInTheDocument();
  });

  it("a dispatched TR-000003 with no invoice says it was sent before invoices were made", async () => {
    renderAs(<TransferDocPage id="tr-seed-3" />, WAREHOUSE);
    expect(await screen.findByText("No tax invoice was made for TR-000003. It was sent before tax invoices were made here.")).toBeInTheDocument();
  });

  it("a cancelled transfer with an invoice shows the void banner", async () => {
    await pick("tr-seed-5");
    renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Make tax invoice" }));
    await screen.findByText("ST27-000001", { selector: "p" });
    await transferRepo.update("tr-seed-5", { status: "cancelled" });
    renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    expect(await screen.findByText("TR-000005 was cancelled, so ST27-000001 is void.")).toBeInTheDocument();
  });

  it("a store user gets AccessDenied", async () => {
    renderAs(<TransferDocPage id="tr-seed-5" />, "usr-priya");
    expect(await screen.findByText(/You don't have access to Warehouse/)).toBeInTheDocument();
  });
});

describe("making the invoice", () => {
  it("shows a preview, makes ST27-000001 and shows the parties, place of supply, total and the print button", async () => {
    await pick("tr-seed-5");
    renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    expect(await screen.findByText("Preview: the tax invoice is not made yet.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Make tax invoice" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("ST27-000001 is made."));
    expect((await transferDocRepo.list({ pageSize: 10 })).items).toHaveLength(1);
    expect(await screen.findByText("Tax invoice (stock transfer between own GSTINs)")).toBeInTheDocument();
    expect(screen.getAllByText("27AAEZD1234A1Z5").length).toBeGreaterThan(0);
    expect(screen.getAllByText("07AAEZD1234A1Z6").length).toBeGreaterThan(0);
    expect(screen.getByText("Place of supply: Delhi (07)")).toBeInTheDocument();
    expect(screen.getAllByText("₹23,814").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Print or save as PDF" })).toBeInTheDocument();
    expect(screen.queryByText("Preview: the tax invoice is not made yet.")).not.toBeInTheDocument();
  });
});

describe("the e-way bill card", () => {
  it("is optional up to ₹50,000, saves and cleans what is typed, and refuses a bad vehicle number", async () => {
    await pick("tr-seed-5");
    renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Make tax invoice" }));
    const card = within(await screen.findByLabelText("E-way bill"));
    expect(card.getByText("Optional: ₹50,000 or less.")).toBeInTheDocument();
    fireEvent.change(card.getByLabelText("Vehicle number"), { target: { value: "bad" } });
    fireEvent.click(card.getByRole("button", { name: "Save e-way bill" }));
    expect(await card.findByText("Enter the vehicle number like MH04AB1234.")).toBeInTheDocument();
    fireEvent.change(card.getByLabelText("Vehicle number"), { target: { value: "mh 04-ab 1234" } });
    fireEvent.click(card.getByRole("button", { name: "Save e-way bill" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("E-way bill saved."));
    expect((await transferDocRepo.list({ pageSize: 10 })).items[0]!.ewb.vehicleNo).toBe("MH04AB1234");
    expect(card.getByLabelText("Vehicle number")).toHaveValue("MH04AB1234");
  });

  it("is needed before dispatch over ₹50,000", async () => {
    await pick("tr-seed-6", [{ skuId: "sku-flex-jogger-charcoal-s", qty: 50 }]);
    renderAs(<TransferDocPage id="tr-seed-6" />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Make tax invoice" }));
    expect(await screen.findByText("Needed before dispatch: over ₹50,000.")).toBeInTheDocument();
    expect(screen.getAllByText("₹58,800").length).toBeGreaterThan(0);
  });

  it("is read-only for qc, and for everyone after dispatch", async () => {
    await pick("tr-seed-5");
    const { unmount } = renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Make tax invoice" }));
    await screen.findByLabelText("E-way bill");
    unmount();
    const qc = renderAs(<TransferDocPage id="tr-seed-5" />, "usr-meera");
    const card = within(await screen.findByLabelText("E-way bill"));
    expect(card.getByLabelText("Vehicle number")).toBeDisabled();
    expect(card.queryByRole("button", { name: "Save e-way bill" })).not.toBeInTheDocument();
    qc.unmount();
    await transferRepo.update("tr-seed-5", { status: "dispatched" });
    renderAs(<TransferDocPage id="tr-seed-5" />, WAREHOUSE);
    const after = within(await screen.findByLabelText("E-way bill"));
    expect(after.getByLabelText("Vehicle number")).toBeDisabled();
    expect(after.queryByRole("button", { name: "Save e-way bill" })).not.toBeInTheDocument();
  });
});
