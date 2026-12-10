import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PO_212, renderAs } from "./test-utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const pick = async (label: string) => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name: "Reason" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: label }));
};
const openCancel = async (name: string) => {
  fireEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("dialog");
};

describe("cancel with a reason", () => {
  it("before any receipt: a reason is required, Other needs a note, then the whole order is cancelled", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000218" />);
    const dialog = await openCancel("Cancel the order");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the order" }));
    expect(await within(dialog).findByText("Choose a reason")).toBeInTheDocument();
    expect((await poRepo.get("po-in-000218"))!.status).toBe("sent");

    await pick("Other");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the order" }));
    expect(await within(dialog).findByText("Add a note when the reason is Other")).toBeInTheDocument();
    expect((await poRepo.get("po-in-000218"))!.status).toBe("sent");

    fireEvent.change(within(dialog).getByLabelText(/^Note/), { target: { value: "Style dropped" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the order" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Order cancelled."));
    const after = (await poRepo.get("po-in-000218"))!;
    expect(after.status).toBe("cancelled");
    expect(after.cancellation).toMatchObject({ reason: "other", note: "Style dropped" });
    expect(after.history[0].text).toBe("Cancelled the order: Other (Style dropped)");
    expect(after.lines.every((l) => !l.cancelledQty)).toBe(true);
  });

  it("after a partial receipt: the rest is cancelled per line, the order closes and the page shows it", async () => {
    const before = (await poRepo.get(PO_212))!;
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    const dialog = await openCancel("Cancel the remainder");
    await pick("Supplier can't deliver");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the remainder" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The rest of the order is cancelled."));
    const after = (await poRepo.get(PO_212))!;
    expect(after.status).toBe("closed");
    expect(after.lines.map((l) => l.cancelledQty)).toEqual(before.lines.map((l) => l.qty - l.receivedQty));
    expect(after.lines[0].receivedQty).toBe(before.lines[0].receivedQty);
    expect(after.cancellation?.reason).toBe("supplier-cannot-deliver");
    expect(await screen.findByRole("columnheader", { name: "Cancelled" })).toBeInTheDocument();
    expect(screen.getByLabelText("Cancellation")).toHaveTextContent("Supplier can't deliver");
  });

  it("a pending-approval order can be cancelled with the same dialog", async () => {
    renderAs(<PurchaseOrderDetail id="po-sg-000009" />);
    const dialog = await openCancel("Cancel the order");
    await pick("Duplicate");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the order" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Order cancelled."));
    expect((await poRepo.get("po-sg-000009"))!.status).toBe("cancelled");
  });
});

describe("line discount on the detail page", () => {
  it("shows the discount and the net amount", async () => {
    const po = (await poRepo.get(PO_212))!;
    await poRepo.update(po.id, { lines: po.lines.map((l) => ({ ...l, discountPct: 10 })) });
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    expect(await screen.findByRole("columnheader", { name: "Discount" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Net amount" })).toBeInTheDocument();
    expect(screen.getAllByText("10%").length).toBeGreaterThan(0);
  });
});
