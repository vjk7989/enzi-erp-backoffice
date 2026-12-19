import { toast } from "@enzi/ui";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "../purchase-orders/test-utils";
import { returnRepo } from "./data";
import { ReturnDetail } from "./return-detail";
import { ReturnList } from "./return-list";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});

let list: { unmount: () => void };
const open = async (userId?: string) => {
  list = renderAs(<ReturnList />, userId);
  fireEvent.click(await screen.findByRole("button", { name: "Record a supplier credit note" }));
  return await screen.findByRole("dialog");
};
const pick = async (d: HTMLElement, supplier: string) => {
  const sel = within(d).getByLabelText("Supplier") as HTMLSelectElement;
  const opt = within(sel).getByRole("option", { name: new RegExp(supplier) }) as HTMLOptionElement;
  fireEvent.change(sel, { target: { value: opt.value } });
};
const fill = (d: HTMLElement, ref: string, amount: string, date?: string) => {
  fireEvent.change(within(d).getByLabelText("Supplier's credit note number"), { target: { value: ref } });
  fireEvent.change(within(d).getByLabelText("Amount"), { target: { value: amount } });
  if (date) fireEvent.change(within(d).getByLabelText("Credit note date"), { target: { value: date } });
};

describe("record a supplier credit note", () => {
  it("proposes DN-000001 with amounts agree, saves, and the detail shows the credit", async () => {
    const d = await open();
    await pick(d, "Shree");
    fill(d, "ST-CN-0045", "195300");
    fireEvent.click(await within(d).findByRole("radio", { name: /DN-000001 · ₹1,95,300\.00 · raised .* · amounts agree/ }));
    fireEvent.click(within(d).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("ST-CN-0045 recorded on DN-000001."));
    const saved = await returnRepo.get("ret-dn-1");
    expect(saved?.status).toBe("acknowledged");
    expect(saved?.supplierCredit?.amount).toBe(195300);
    list.unmount();
    renderAs(<ReturnDetail id="ret-dn-1" />);
    expect(await screen.findByText(/ST-CN-0045 · .* · ₹1,95,300/)).toBeInTheDocument();
    expect(screen.getByText("Acknowledged")).toBeInTheDocument();
  });

  it("shows the refusals and saves nothing: wrong amount, blank number, future date", async () => {
    const d = await open();
    await pick(d, "Shree");
    fill(d, "ST-CN-0045", "195000");
    fireEvent.click(await within(d).findByRole("radio", { name: /DN-000001/ }));
    fireEvent.click(within(d).getByRole("button", { name: "Save" }));
    expect(await within(d).findByText("ST-CN-0045 is for ₹1,95,000.00; DN-000001 asks for ₹1,95,300.00. Record it only when the amounts agree.")).toBeInTheDocument();
    fill(d, "  ", "195300");
    fireEvent.click(within(d).getByRole("button", { name: "Save" }));
    expect(await within(d).findByText("Enter the number on the supplier's credit note.")).toBeInTheDocument();
    fill(d, "ST-CN-0045", "195300", "2099-01-01");
    fireEvent.click(within(d).getByRole("button", { name: "Save" }));
    expect(await within(d).findByText("The credit note date cannot be after today.")).toBeInTheDocument();
    expect((await returnRepo.get("ret-dn-1"))?.supplierCredit).toBeUndefined();
    expect(toast).not.toHaveBeenCalled();
  });

  it("refuses a duplicate number from the same supplier, and a double click saves once", async () => {
    await returnRepo.update("ret-cnr-2", { supplierCredit: { ref: "PC-CN-0077", date: "2026-12-01", amount: 5 } });
    const d = await open();
    await pick(d, "PackCraft");
    fill(d, "pc cn 0077", "991.20");
    fireEvent.click(await within(d).findByRole("radio", { name: /CNR-000001/ }));
    fireEvent.click(within(d).getByRole("button", { name: "Save" }));
    expect(await within(d).findByText("This supplier credit note number is already recorded.")).toBeInTheDocument();
    fill(d, "PC-CN-0078", "991.20");
    const save = within(d).getByRole("button", { name: "Save" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("PC-CN-0078 recorded on CNR-000001."));
    await new Promise((r) => setTimeout(r, 50));
    expect(vi.mocked(toast).mock.calls.filter((c) => c[0] === "PC-CN-0078 recorded on CNR-000001.")).toHaveLength(1);
    expect((await returnRepo.get("ret-cnr-1"))?.history).toHaveLength(3);
  });

  it("lists CNR-000001 for PackCraft and says so when a supplier has no open notes", async () => {
    const d = await open();
    await pick(d, "PackCraft");
    expect(await within(d).findByRole("radio", { name: /CNR-000001/ })).toBeInTheDocument();
    await pick(d, "Kavya");
    expect(await within(d).findByText("No open notes for this supplier.")).toBeInTheDocument();
  });

  it("the designer does not see the action", async () => {
    renderAs(<ReturnList />, "usr-kabir");
    await screen.findByRole("link", { name: "DN-000001" });
    expect(screen.queryByRole("button", { name: "Record a supplier credit note" })).not.toBeInTheDocument();
  });
});

describe("manual settle guard", () => {
  const text = "Settled by a payment run, by applying it to an invoice, or by a refund (Money › Payables › Open credits).";
  it("an acknowledged DN and a credited CNR show the text and no Mark as settled", async () => {
    await returnRepo.update("ret-dn-1", { status: "acknowledged" });
    const a = renderAs(<ReturnDetail id="ret-dn-1" />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as settled" })).not.toBeInTheDocument();
    a.unmount();
    await returnRepo.update("ret-cnr-1", { supplierCredit: { ref: "PC-CN-0077", date: "2026-12-19", amount: 991.2 } });
    renderAs(<ReturnDetail id="ret-cnr-1" />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as settled" })).not.toBeInTheDocument();
  });
  it("an uncredited CNR and a goods return keep Mark as settled", async () => {
    const a = renderAs(<ReturnDetail id="ret-cnr-1" />);
    expect(await screen.findByRole("button", { name: "Mark as settled" })).toBeInTheDocument();
    a.unmount();
    renderAs(<ReturnDetail id="ret-grt-1" />);
    expect(await screen.findByRole("button", { name: "Mark as settled" })).toBeInTheDocument();
  });
});
