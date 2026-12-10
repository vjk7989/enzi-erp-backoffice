import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InvoiceDetail } from "../invoices/invoice-detail";
import { invoiceRepo } from "../invoices/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";

/* SB2.3: attachment edit permission follows the record's edit permission (receipt.post / invoice.match). */

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });
beforeEach(() => localStorage.clear());

const FILE = { id: "a1", name: "grn-photo.png", sizeBytes: 2048, type: "image/png", dataUrl: "data:image/png;base64,QQ==", addedBy: "Rajesh", addedAt: "2026-12-01T00:00:00Z" };

describe("edge: receipt attachments", () => {
  it.each([["usr-rajesh"], ["usr-aditi"], ["usr-sujith"]])("%s may add and remove", async (user) => {
    await receiptRepo.update("rcp-000001", { attachments: [FILE] });
    renderAs(<ReceiptDetail id="rcp-000001" />, user);
    const block = await screen.findByLabelText("Attachments");
    expect(within(block).getByLabelText("Add a file")).toBeInTheDocument();
    fireEvent.click(within(block).getByRole("button", { name: "Remove grn-photo.png" }));
    await waitFor(async () => expect((await receiptRepo.get("rcp-000001"))!.attachments).toEqual([]));
  });

  it.each([["usr-farah"], ["usr-kabir"], ["usr-meera"], ["usr-anil"]])("%s sees the list read-only", async (user) => {
    await receiptRepo.update("rcp-000001", { attachments: [FILE] });
    renderAs(<ReceiptDetail id="rcp-000001" />, user);
    const block = await screen.findByLabelText("Attachments");
    expect(within(block).getByText("grn-photo.png")).toBeInTheDocument();
    expect(within(block).getByRole("link", { name: "View" })).toBeInTheDocument();
    expect(within(block).queryByLabelText("Add a file")).toBeNull();
    expect(within(block).queryByRole("button", { name: /Remove/ })).toBeNull();
  });

  it("a seed receipt without attachments shows the empty line; adding one keeps the receipt posted", async () => {
    renderAs(<ReceiptDetail id="rcp-000001" />, "usr-rajesh");
    const block = await screen.findByLabelText("Attachments");
    expect(block).toHaveTextContent("No files attached.");
    fireEvent.change(within(block).getByLabelText("Add a file"), { target: { files: [new File(["x"], "dn.txt", { type: "text/plain" })] } });
    await waitFor(async () => expect((await receiptRepo.get("rcp-000001"))!.attachments).toHaveLength(1));
    const r = (await receiptRepo.get("rcp-000001"))!;
    expect(r.status).toBe("posted");
    expect(r.attachments![0]).not.toHaveProperty("dataUrl");
  });
});

describe("edge: invoice attachments", () => {
  it.each([["usr-farah"], ["usr-aditi"], ["usr-sujith"]])("%s may add", async (user) => {
    renderAs(<InvoiceDetail id="inv-000002" />, user);
    expect(await screen.findByLabelText("Add a file")).toBeInTheDocument();
  });

  it.each([["usr-rajesh"], ["usr-kabir"], ["usr-anil"]])("%s sees the list read-only, even with a file on it", async (user) => {
    await invoiceRepo.update("inv-000002", { attachments: [{ ...FILE, name: "invoice.pdf", type: "application/pdf", dataUrl: undefined }] });
    renderAs(<InvoiceDetail id="inv-000002" />, user);
    const block = await screen.findByLabelText("Attachments");
    expect(within(block).getByText("invoice.pdf")).toBeInTheDocument();
    expect(within(block).queryByRole("link", { name: "View" })).toBeNull();
    expect(within(block).queryByRole("button", { name: /Remove/ })).toBeNull();
  });
});
