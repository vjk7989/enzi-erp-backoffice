import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { materialRepo } from "../materials/data";
import { sampleRepo } from "../samples/data";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PO_212, renderAs } from "./test-utils";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

// These screens load several repositories; give a cold first render room under a busy runner.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  // Only Date is faked: "today" is 10 Dec 2026 for isLate, timers stay real for react-query.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const heading = () => screen.findByRole("heading", { level: 1 });
const currentStep = () => screen.queryAllByRole("listitem").find((li) => li.getAttribute("aria-current") === "step");
const openMore = () => fireEvent.pointerDown(screen.getByRole("button", { name: "More" }), { button: 0, ctrlKey: false, pointerType: "mouse" });

describe("PO detail: design figures for PO-IN-000212", () => {
  it("the Value row is the goods value ex-tax, ₹3,74,400 (1,200 m × ₹312)", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    await heading();
    const value = screen.getByText("Value", { selector: "dt" }).nextElementSibling!;
    expect(value).toHaveTextContent("₹3,74,400");
  });

  it("the difference cell reads −120 m · ₹37,440 and is highlighted; other cells are not", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    await heading();
    const table = screen.getByRole("table");
    const cell = within(table).getByText("−120 m · ₹37,440").closest("td")!;
    expect(cell.className).toMatch(/bg-highlight/);
    const ordered = within(table).getAllByText("1,200 m", { selector: "td" })[0];
    expect(ordered.className).not.toMatch(/bg-highlight/);
  });

  it("the short card works out the credit note: ₹37,440 plus ₹1,872 tax, ₹39,312 in all, decide by 18:00 today", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    expect(await screen.findByText(/A credit note would be ₹37,440 plus ₹1,872 tax, ₹39,312 in all\./)).toBeInTheDocument();
    expect(screen.getByText(/Decide by 18:00 today/)).toBeInTheDocument();
    expect(screen.getByText("Short by", { selector: "dt" })).toBeInTheDocument();
  });

  it("a line with nothing received shows a dash in Difference, not highlighted", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000216" />);
    await heading();
    const cell = within(screen.getByRole("table")).getByText("—", { selector: "td" });
    expect(cell.className).not.toMatch(/bg-highlight/);
  });
});

describe("PO detail: Stepper current step", () => {
  it.each([
    ["po-in-000219", "Draft"],
    ["po-in-000218", "Sent"],
    ["po-in-000216", "Confirmed"],
    ["po-in-000214", "In production"],
    ["po-in-000211", "Shipped"],
    [PO_212, "Partly received"],
    ["po-in-000204", "Received"],
    ["po-in-000201", "Closed"],
  ])("%s marks %s as the current step", async (id, label) => {
    renderAs(<PurchaseOrderDetail id={id} />);
    await heading();
    expect(currentStep()).toHaveTextContent(label);
  });

  it("a cancelled order has no current step and says why", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000221" />);
    await heading();
    expect(currentStep()).toBeUndefined();
    expect(screen.getByText(/This order was cancelled/)).toBeInTheDocument();
  });
});

describe("PO detail: actions shown per status (founder)", () => {
  const btn = (name: string | RegExp) => screen.queryByRole("button", { name });
  const link = (name: string) => screen.queryByRole("link", { name });

  it("draft: send, change, cancel the order; no remainder", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000219" />);
    await heading();
    expect(btn(/^Send to Shree Textiles Surat/)).toBeInTheDocument();
    expect(link("Change this order")).toBeInTheDocument();
    expect(btn("Cancel the order")).toBeInTheDocument();
    expect(btn("Cancel the remainder")).not.toBeInTheDocument();
  });

  it("sent: mark confirmed and cancel", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000218" />);
    await heading();
    expect(btn("Mark confirmed")).toBeInTheDocument();
    expect(btn("Cancel the order")).toBeInTheDocument();
  });

  it("confirmed: mark in production and cancel", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000216" />);
    await heading();
    expect(btn("Mark in production")).toBeInTheDocument();
    expect(btn("Cancel the order")).toBeInTheDocument();
  });

  it("in production: mark shipped; cancelling is no longer offered", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000214" />);
    await heading();
    expect(btn("Mark shipped")).toBeInTheDocument();
    expect(btn("Cancel the order")).not.toBeInTheDocument();
  });

  it("shipped: record a delivery; no cancel", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000211" />);
    await heading();
    expect(link("Record a delivery")).toHaveAttribute("href", "/buying/receipts/new?po=po-in-000211");
    expect(btn("Cancel the order")).not.toBeInTheDocument();
    expect(btn("Cancel the remainder")).not.toBeInTheDocument();
  });

  it("partly received: cancel the remainder, never cancel the order", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    await heading();
    expect(btn("Cancel the remainder")).toBeInTheDocument();
    expect(btn("Cancel the order")).not.toBeInTheDocument();
  });

  it("received: close the order; no change, no cancel", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000204" />);
    await heading();
    expect(btn("Close the order")).toBeInTheDocument();
    expect(link("Change this order")).not.toBeInTheDocument();
    expect(btn("Cancel the order")).not.toBeInTheDocument();
    expect(btn("Cancel the remainder")).not.toBeInTheDocument();
  });

  it.each(["po-in-000201", "po-in-000221"])("%s (closed / cancelled): no moves at all", async (id) => {
    renderAs(<PurchaseOrderDetail id={id} />);
    await heading();
    for (const name of [/^Send to/, "Mark confirmed", "Mark in production", "Mark shipped", "Close the order", "Cancel the order", "Cancel the remainder"])
      expect(btn(name)).not.toBeInTheDocument();
    expect(link("Change this order")).not.toBeInTheDocument();
    expect(link("Record a delivery")).not.toBeInTheDocument();
  });
});

describe("PO detail: roles", () => {
  it.each([["usr-meera"], ["usr-kabir"], ["usr-farah"]])("%s (not a raiser) sees no moves on a sent order", async (user) => {
    renderAs(<PurchaseOrderDetail id="po-in-000218" />, user);
    await heading();
    expect(screen.queryByRole("button", { name: "Mark confirmed" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel the order" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Change this order" })).not.toBeInTheDocument();
  });

  it("warehouse can record a delivery on a shipped order but cannot change or cancel it", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000211" />, "usr-rajesh");
    await heading();
    expect(screen.getByRole("link", { name: "Record a delivery" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Change this order" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel the order" })).not.toBeInTheDocument();
  });

  it("warehouse sees the short card without the founder's credit-note or accept buttons", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />, "usr-rajesh");
    await screen.findByText("120 m did not arrive");
    expect(screen.queryByRole("button", { name: "Ask for a credit note" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept the short delivery" })).not.toBeInTheDocument();
  });

  it("sourcing can move a sent order", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000218" />, "usr-aditi");
    fireEvent.click(await screen.findByRole("button", { name: "Mark confirmed" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Marked as confirmed by Kavya Apparels Tiruppur."));
    const after = (await poRepo.get("po-in-000218"))!;
    expect(after.status).toBe("confirmed");
    expect(after.history[0]).toMatchObject({ by: "Aditi Rao", text: "Confirmed by the supplier" });
  });
});

describe("PO detail: confirm dialogs", () => {
  it("delete draft: Keep it leaves the draft; confirming deletes it, toasts and returns to the list", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000219" />);
    await heading();
    openMore();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete draft" }));
    let dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Delete this draft?");
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(await poRepo.get("po-in-000219")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();

    openMore();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete draft" }));
    dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete the draft" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Draft deleted."));
    expect(await poRepo.get("po-in-000219")).toBeFalsy();
    expect(push).toHaveBeenCalledWith("/buying/purchase-orders");
  });

  it("Delete draft is not offered once the order is sent", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000218" />);
    await heading();
    openMore();
    await screen.findByRole("menuitem", { name: "Duplicate" });
    expect(screen.queryByRole("menuitem", { name: "Delete draft" })).not.toBeInTheDocument();
  });

  it("cancel the order: Keep the order changes nothing; a reason then cancels with a toast and history", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000218" />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel the order" }));
    let dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep the order" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const kept = (await poRepo.get("po-in-000218"))!;
    expect(kept.status).toBe("sent");
    expect(kept.cancellation).toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: "Cancel the order" }));
    dialog = await screen.findByRole("dialog");
    fireEvent.pointerDown(within(dialog).getByRole("combobox", { name: "Reason" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: "Price changed" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the order" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Order cancelled."));
    const after = (await poRepo.get("po-in-000218"))!;
    expect(after.status).toBe("cancelled");
    expect(after.history[0].text).toBe("Cancelled the order: Price changed");
  });

  it("cancel the remainder closes a partly-received order and keeps what arrived", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel the remainder" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.pointerDown(within(dialog).getByRole("combobox", { name: "Reason" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: "Supplier can't deliver" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the remainder" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The rest of the order is cancelled."));
    const after = (await poRepo.get(PO_212))!;
    expect(after.status).toBe("closed");
    expect(after.lines[0].receivedQty).toBe(1080);
    expect(after.lines[0].cancelledQty).toBe(120);
    expect(after.history[0].text).toBe("Cancelled the rest of the order: Supplier can't deliver");
  });
});

describe("PO detail: decision card for late and over", () => {
  it("due yesterday with nothing in: a late card and a Late pill", async () => {
    const po = (await poRepo.get("po-in-000216"))!;
    await poRepo.update(po.id, { lines: po.lines.map((l) => ({ ...l, dueDate: "2026-12-09" })) });
    renderAs(<PurchaseOrderDetail id="po-in-000216" />);
    expect(await screen.findByRole("heading", { name: "Shree Textiles Surat is late with this order" })).toBeInTheDocument();
    expect(screen.getByText("Late")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change the dates" })).toHaveAttribute("href", "/buying/purchase-orders/edit?id=po-in-000216");
  });

  it("due today is not late: no card, no Late pill", async () => {
    const po = (await poRepo.get("po-in-000216"))!;
    await poRepo.update(po.id, { lines: po.lines.map((l) => ({ ...l, dueDate: "2026-12-10" })) });
    renderAs(<PurchaseOrderDetail id="po-in-000216" />);
    await heading();
    expect(screen.queryByText(/is late with this order/)).not.toBeInTheDocument();
    expect(screen.queryByText("Late")).not.toBeInTheDocument();
  });

  it("over-delivered within tolerance: an over card offering to close", async () => {
    const po = (await poRepo.get("po-in-000204"))!;
    await poRepo.update(po.id, { lines: po.lines.map((l) => ({ ...l, receivedQty: 1560 })) });
    renderAs(<PurchaseOrderDetail id="po-in-000204" />);
    expect(await screen.findByRole("heading", { name: "60 m more than ordered arrived" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Close the order" }).length).toBeGreaterThan(0);
    const cell = within(screen.getByRole("table")).getByText(/^60 m · /).closest("td")!;
    expect(cell.className).toMatch(/bg-highlight/);
  });

  it("an on-time order with nothing in has no card", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000216" />);
    await heading();
    expect(screen.queryByText(/did not arrive|more than ordered|is late/)).not.toBeInTheDocument();
  });
});

describe("PO detail: sample gate", () => {
  it("refuses Mark confirmed while a material needs a sample and none is approved", async () => {
    await materialRepo.update("mat-jer-ember", { needsSample: true });
    await sampleRepo.update("smp-004", { status: "rejected" }); // the only approved sample is for this material
    renderAs(<PurchaseOrderDetail id="po-in-000218" />); // sent, Single jersey in Ember
    fireEvent.click(await screen.findByRole("button", { name: "Mark confirmed" }, { timeout: 5000 }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(vi.mocked(toast).mock.calls[0][0]).toMatch(/needs an approved sample/);
    expect((await poRepo.get("po-in-000218"))!.status).toBe("sent");
  });

  it("confirms once the samples module has an approved sample for the material", async () => {
    await materialRepo.update("mat-jer-ember", { needsSample: true });
    renderAs(<PurchaseOrderDetail id="po-in-000218" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark confirmed" }, { timeout: 5000 }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/Marked as confirmed/)));
    expect((await poRepo.get("po-in-000218"))!.status).toBe("confirmed");
  });
});

describe("PO detail: notes (E38.13)", () => {
  const notesRow = () => screen.queryByText("Notes", { selector: "dt" });

  it("keeps every line break, a blank line too, and shows markup as plain text", async () => {
    const notes = "Pack flat.\n\n<b>No hangers</b>\nCall before 18:00.";
    await poRepo.update(PO_212, { notes });
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    await heading();
    const value = notesRow()!.nextElementSibling!;
    expect(value.textContent).toBe(notes);
    expect(value.querySelector(".whitespace-pre-line")).not.toBeNull();
    expect(value.querySelector("b")).toBeNull();
  });

  it.each([
    ["empty", ""],
    ["only spaces", "   "],
    ["only line breaks", "\n \n"],
  ])("has no Notes row when the note is %s", async (_name, notes) => {
    await poRepo.update(PO_212, { notes });
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    await heading();
    expect(notesRow()).toBeNull();
  });
});
