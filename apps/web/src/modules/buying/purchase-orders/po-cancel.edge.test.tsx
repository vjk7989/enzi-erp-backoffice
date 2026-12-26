import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import seed from "@/src/data/seed/buying/purchase-orders.json";
import { PurchaseOrderSchema, receivedPct } from "@enzi/domain/procurement/purchase-order";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PurchaseOrderForm } from "./po-form";
import { PO_212, renderAs } from "./test-utils";

/* Edge cases for SB2.3 on the PO page and form: the cancel dialog, discount columns and field, duplicate, attachments. */

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const heading = () => screen.findByRole("heading", { level: 1 });
const pick = async (label: string, name = "Reason") => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: label }));
};
const openCancel = async (name: string) => {
  fireEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("dialog");
};

describe("edge: which orders offer a cancel button", () => {
  it.each([
    ["po-in-000214", "in-production"],
    ["po-in-000211", "shipped"],
    ["po-in-000204", "received"],
    ["po-in-000201", "closed"],
    ["po-in-000221", "cancelled"],
  ])("%s (%s): no cancel button for the founder", async (id) => {
    renderAs(<PurchaseOrderDetail id={id} />);
    await heading();
    expect(screen.queryByRole("button", { name: "Cancel the order" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel the remainder" })).toBeNull();
  });

  it.each([["po-in-000218"], ["po-in-000216"], ["po-sg-000009"]])("%s: the founder gets Cancel the order", async (id) => {
    renderAs(<PurchaseOrderDetail id={id} />);
    expect(await screen.findByRole("button", { name: "Cancel the order" })).toBeInTheDocument();
  });

  it.each([["usr-kabir"], ["usr-farah"], ["usr-rajesh"], ["usr-anil"]])("%s gets no cancel button on a sent or part-received order", async (user) => {
    const first = renderAs(<PurchaseOrderDetail id="po-in-000218" />, user);
    await heading();
    expect(screen.queryByRole("button", { name: "Cancel the order" })).toBeNull();
    first.unmount();
    renderAs(<PurchaseOrderDetail id={PO_212} />, user);
    await heading();
    expect(screen.queryByRole("button", { name: "Cancel the remainder" })).toBeNull();
  });
});

describe("edge: the cancel dialog", () => {
  it("is a dialog with the five reasons", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000218" />);
    await openCancel("Cancel the order");
    fireEvent.pointerDown(await screen.findByRole("combobox", { name: "Reason" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Supplier can't deliver", "Price changed", "Order placed by mistake", "Duplicate", "Other"]);
  });

  it("Escape after picking a reason saves nothing; reopening starts blank", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000218" />);
    const dialog = await openCancel("Cancel the order");
    await pick("Duplicate");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await poRepo.get("po-in-000218"))!.status).toBe("sent");
    const again = await openCancel("Cancel the order");
    expect(within(again).getByRole("combobox", { name: "Reason" })).toHaveTextContent("Pick one");
  });

  it("Other with a blank note is refused; a reason other than Other needs no note", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000218" />);
    const dialog = await openCancel("Cancel the order");
    await pick("Other");
    expect(within(dialog).getByLabelText(/^Note \(required\)/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/^Note/), { target: { value: "   " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the order" }));
    expect(await within(dialog).findByText("Add a note when the reason is Other")).toBeInTheDocument();
    expect((await poRepo.get("po-in-000218"))!.status).toBe("sent");

    await pick("Duplicate");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the order" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Order cancelled."));
    const after = (await poRepo.get("po-in-000218"))!;
    expect(after.history[0].text).toBe("Cancelled the order: Duplicate");
    expect(after.cancellation).not.toHaveProperty("note");
  });

  it("after cancelling, the cancel button goes, the card shows reason, note and who, and the record parses", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000218" />);
    const dialog = await openCancel("Cancel the order");
    await pick("Price changed");
    fireEvent.change(within(dialog).getByLabelText(/^Note/), { target: { value: "  Mill raised 8% " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the order" }));
    const card = await screen.findByLabelText("Cancellation");
    expect(card).toHaveTextContent("Price changed");
    expect(card).toHaveTextContent("Mill raised 8%");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel the order" })).toBeNull());
    const after = (await poRepo.get("po-in-000218"))!;
    expect(after.history[0].text).toBe("Cancelled the order: Price changed (Mill raised 8%)");
    expect(PurchaseOrderSchema.safeParse(after).success).toBe(true);
  });

  it("the remainder on a two-line order: each line's pending is cancelled, the received stays, the column shows it", async () => {
    // po-in-000209: 6,000 / 3,000 received and 3,000 / 0 received
    renderAs(<PurchaseOrderDetail id="po-in-000209" />);
    const dialog = await openCancel("Cancel the remainder");
    await pick("Supplier can't deliver");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the remainder" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The rest of the order is cancelled."));
    const after = (await poRepo.get("po-in-000209"))!;
    expect(after.status).toBe("closed");
    expect(after.lines.map((l) => [l.receivedQty, l.cancelledQty])).toEqual([[3000, 3000], [0, 3000]]);
    expect(after.history[0].text).toBe("Cancelled the rest of the order: Supplier can't deliver");
    expect(await screen.findByRole("columnheader", { name: "Cancelled" })).toBeInTheDocument();
  });

  it("PO-IN-000212 after Cancel the remainder: closed, the difference reads — with no highlight, 100% received in the list", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    const table0 = await screen.findByRole("table");
    expect(within(table0).getByText("−120 m · ₹37,440").closest("td")!.className).toMatch(/bg-highlight/);
    const dialog = await openCancel("Cancel the remainder");
    await pick("Supplier can't deliver");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the remainder" }));
    await screen.findByRole("columnheader", { name: "Cancelled" });
    const after = (await poRepo.get(PO_212))!;
    expect(after.status).toBe("closed");
    expect(receivedPct(after)).toBe(100);
    const table = screen.getByRole("table");
    await waitFor(() => expect(within(table).queryByText(/−120 m/)).toBeNull());
    const row = within(table).getAllByRole("row")[1];
    const cells = within(row).getAllByRole("cell");
    expect(cells.at(-1)).toHaveTextContent("—");
    expect(cells.some((c) => /bg-highlight/.test(c.className))).toBe(false);
    expect(screen.queryByText(/A credit note would be/)).toBeNull();
  });

  it("an uncancelled order shows no Cancelled column and no cancellation card", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    await heading();
    expect(screen.queryByRole("columnheader", { name: "Cancelled" })).toBeNull();
    expect(screen.queryByLabelText("Cancellation")).toBeNull();
  });
});

describe("edge: discount on the detail page", () => {
  it("no discount anywhere: no Discount or Net amount column (old seed)", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    await heading();
    expect(screen.queryByRole("columnheader", { name: "Discount" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Net amount" })).toBeNull();
  });

  it("a 0% discount on every line shows no discount columns", async () => {
    const po = (await poRepo.get(PO_212))!;
    await poRepo.update(po.id, { lines: po.lines.map((l) => ({ ...l, discountPct: 0 })) });
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    await heading();
    expect(screen.queryByRole("columnheader", { name: "Discount" })).toBeNull();
  });

  it("only one of two lines discounted: the columns show, the other line reads —", async () => {
    const po = (await poRepo.get("po-in-000209"))!;
    await poRepo.update(po.id, { lines: po.lines.map((l, i) => (i === 0 ? { ...l, discountPct: 33.33 } : l)) });
    renderAs(<PurchaseOrderDetail id="po-in-000209" />);
    expect(await screen.findByRole("columnheader", { name: "Discount" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "33.33%" })).toBeInTheDocument();
    // 6,000 × ₹6.5 × 0.6667 = ₹26,001.30 (shown in whole rupees); 3,000 × ₹4.8 = ₹14,400
    expect(screen.getByRole("table")).toHaveTextContent("₹26,001");
    expect(screen.getByRole("table")).toHaveTextContent("₹14,400");
  });

  it("the Value row and the credit note use the discounted rate (10% off ₹312: 120 m short = ₹33,696 + ₹1,684.80 tax)", async () => {
    const po = (await poRepo.get(PO_212))!;
    await poRepo.update(po.id, { lines: po.lines.map((l) => ({ ...l, discountPct: 10 })) });
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    expect(await screen.findByText(/A credit note would be ₹33,696 plus ₹1,68[45](\.8\d?)? tax, ₹35,38[01](\.8\d?)? in all\./)).toBeInTheDocument();
    expect(screen.getByText("Value", { selector: "dt" }).nextElementSibling!).toHaveTextContent("₹3,36,960");
  });
});

describe("edge: discount on the form", () => {
  it("the discount field is locked like price: sourcing on a sent order cannot edit it, the founder can", async () => {
    const first = renderAs(<PurchaseOrderForm id="po-in-000218" />, "usr-aditi");
    expect(await screen.findByLabelText("Discount percent, line 1")).toBeDisabled();
    expect(screen.getByLabelText("Rate, line 1")).toBeDisabled();
    first.unmount();
    renderAs(<PurchaseOrderForm id="po-in-000218" />);
    expect(await screen.findByLabelText("Discount percent, line 1")).toBeEnabled();
  });

  it("sourcing may set a discount on a draft", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />, "usr-aditi");
    expect(await screen.findByLabelText("Discount percent, line 1")).toBeEnabled();
  });

  it.each([["0.005"], ["-5"], ["100.5"]])("discount %s is refused and nothing is saved", async (value) => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />);
    fireEvent.change(await screen.findByLabelText("Discount percent, line 1"), { target: { value } });
    expect(document.body).not.toHaveTextContent("NaN");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("A few fields need another look before this can be saved."));
    expect((await poRepo.get("po-in-000219"))!.lines[0]).not.toHaveProperty("discountPct");
    expect(push).not.toHaveBeenCalled();
  });

  it("a blank discount saves no field; 100 saves and the line is worth nothing", async () => {
    const first = renderAs(<PurchaseOrderForm id="po-in-000219" />);
    fireEvent.change(await screen.findByLabelText("Quantity, line 1"), { target: { value: "701" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await poRepo.get("po-in-000219"))!.lines[0]).not.toHaveProperty("discountPct");
    first.unmount();
    push.mockClear();
    renderAs(<PurchaseOrderForm id="po-in-000219" />);
    fireEvent.change(await screen.findByLabelText("Discount percent, line 1"), { target: { value: "100" } });
    expect(screen.getByText("Lines", { selector: "dt" }).nextElementSibling!).toHaveTextContent("₹0");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await poRepo.get("po-in-000219"))!.lines[0].discountPct).toBe(100);
  });

  it("the founder's discount on a sent order is logged as an amendment and bumps the revision", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000218" />);
    fireEvent.change(await screen.findByLabelText("Discount percent, line 1"), { target: { value: "12.5" } });
    await pick("New price agreed", "Why is it changing?");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const saved = (await poRepo.get("po-in-000218"))!;
    expect(saved.lines[0].discountPct).toBe(12.5);
    expect(saved.revision).toBe(1);
    expect(saved.amendments?.map((a) => [a.field, a.from, a.to])).toEqual([["Line 1 discount %", "0", "12.5"]]);
    expect(saved.status).toBe("sent");
  });

  it("editing an order keeps a line's cancelled quantity", async () => {
    const po = (await poRepo.get("po-in-000218"))!;
    await poRepo.update(po.id, { lines: po.lines.map((l) => ({ ...l, cancelledQty: 100 })) });
    renderAs(<PurchaseOrderForm id="po-in-000218" />);
    fireEvent.change(await screen.findByLabelText("Due date, line 1"), { target: { value: "2026-12-31" } });
    await pick("Date moved", "Why is it changing?");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await poRepo.get("po-in-000218"))!.lines[0].cancelledQty).toBe(100);
  });
});

describe("edge: duplicate after a cancellation", () => {
  it("the copy of a remainder-cancelled order has no cancelled quantity, receipts or cancellation", async () => {
    const po = (await poRepo.get(PO_212))!;
    await poRepo.update(po.id, {
      status: "closed",
      lines: po.lines.map((l) => ({ ...l, cancelledQty: 120, discountPct: 5 })),
      cancellation: { reason: "duplicate", by: "Sujith", at: "2026-12-09T10:00:00.000Z" },
    });
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    await heading();
    fireEvent.pointerDown(screen.getByRole("button", { name: "More" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    await waitFor(async () => expect((await poRepo.list({ pageSize: 500 })).items.length).toBe(seed.length + 1));
    const copy = (await poRepo.list({ pageSize: 500 })).items.find((p) => !seed.some((s) => s.id === p.id))!;
    expect(copy.lines[0]).not.toHaveProperty("cancelledQty");
    expect(copy.lines[0]).toMatchObject({ receivedQty: 0, invoicedQty: 0, discountPct: 5 });
    expect(copy.cancellation).toBeUndefined();
    expect(copy.status).toBe("draft");
  });
});

describe("edge: attachments on the PO page", () => {
  it("an old seed order shows an empty list", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    const block = await screen.findByLabelText("Attachments");
    expect(block).toHaveTextContent("No files attached.");
  });

  it.each([["usr-kabir"], ["usr-farah"], ["usr-anil"], ["usr-rajesh"]])("%s sees the list read-only: no add, no remove", async (user) => {
    const po = (await poRepo.get(PO_212))!;
    await poRepo.update(po.id, { attachments: [{ id: "a1", name: "pi.pdf", sizeBytes: 2048, type: "application/pdf", addedBy: "Aditi", addedAt: "2026-12-01T00:00:00Z" }] });
    renderAs(<PurchaseOrderDetail id={PO_212} />, user);
    const block = await screen.findByLabelText("Attachments");
    expect(within(block).getByText("pi.pdf")).toBeInTheDocument();
    expect(within(block).queryByLabelText("Add a file")).toBeNull();
    expect(within(block).queryByRole("button", { name: /Remove/ })).toBeNull();
  });

  it("sourcing removes one of two files with the same name; the other stays", async () => {
    const po = (await poRepo.get(PO_212))!;
    const a = { name: "pi.pdf", sizeBytes: 10, type: "application/pdf", addedBy: "Aditi", addedAt: "2026-12-01T00:00:00Z" };
    await poRepo.update(po.id, { attachments: [{ id: "a1", ...a }, { id: "a2", ...a, sizeBytes: 2048 }] });
    renderAs(<PurchaseOrderDetail id={PO_212} />, "usr-aditi");
    const block = await screen.findByLabelText("Attachments");
    fireEvent.click(within(block).getAllByRole("button", { name: "Remove pi.pdf" })[0]);
    await waitFor(async () => expect((await poRepo.get(PO_212))!.attachments?.map((x) => x.id)).toEqual(["a2"]));
  });

  it("adding a file saves it on the order with who added it", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />, "usr-aditi");
    const block = await screen.findByLabelText("Attachments");
    fireEvent.change(within(block).getByLabelText("Add a file"), { target: { files: [new File(["%PDF"], "pi.pdf", { type: "application/pdf" })] } });
    await waitFor(async () => expect((await poRepo.get(PO_212))!.attachments).toHaveLength(1));
    const [att] = (await poRepo.get(PO_212))!.attachments!;
    expect(att).toMatchObject({ name: "pi.pdf", sizeBytes: 4, type: "application/pdf" });
    expect(att.dataUrl).toMatch(/^data:application\/pdf/);
    expect(att.addedBy).toMatch(/Aditi/);
    // The order itself is untouched.
    expect((await poRepo.get(PO_212))!.status).toBe("partly-received");
  });
});
