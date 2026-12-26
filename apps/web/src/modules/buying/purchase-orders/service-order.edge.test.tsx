import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PoLine, PoStatus, PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import locations from "@/src/data/seed/locations.json";
import users from "@/src/data/seed/users.json";
import { materialRepo } from "../materials/data";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PurchaseOrderForm } from "./po-form";
import { PurchaseOrderList } from "./po-list";
import { PO_212, renderAs } from "./test-utils";

/* Edge cases for E14.2: service orders on screen (form, detail Confirm done, list). */

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  search = "";
  push.mockClear();
  vi.mocked(toast).mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const userOf = (role: string) => users.find((u) => u.role === role)!;
const SOURCING = userOf("sourcing");
const FINANCE = userOf("finance");
const BHIWANDI = locations.find((l) => l.name.startsWith("Bhiwandi"))!.id;
const ID = "po-svc-edge";
const NUMBER = "PO-IN-000298";

const designLine = (over: Partial<PoLine> = {}): PoLine => ({
  id: "sl1", materialId: "mat-svc-pack-design", qty: 3, uom: "pcs", rate: 40000, taxPct: 18, tolerancePct: 0,
  dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0, accountCode: "6410", ...over,
});
const courierLine = (over: Partial<PoLine> = {}): PoLine => ({
  id: "sl2", materialId: "mat-svc-courier", qty: 10, uom: "pcs", rate: 500, taxPct: 18, tolerancePct: 0,
  dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0, accountCode: "6420", ...over,
});
const order = (over: Partial<PurchaseOrder> = {}): Omit<PurchaseOrder, "id" | "createdAt" | "updatedAt"> => ({
  number: NUMBER, status: "sent", kind: "service", companyId: "co-in", supplierId: "sup-packcraft", deliverToId: BHIWANDI, currency: "INR", fxRate: 1,
  paymentTerms: "Net 30 days", purpose: "Packaging design", ownerId: SOURCING.id, orderDate: "2026-12-01",
  lines: [designLine(), courierLine()],
  charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], ...over,
});
const seed = (over: Partial<PurchaseOrder> = {}) => poRepo.createWithId(ID, order(over));
const stored = async () => (await poRepo.get(ID))!;

const pick = async (name: string, option: RegExp) => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const optionsOf = async (name: string) => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  return (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
};
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const serviceOrders = async () => (await poRepo.list({ pageSize: 500 })).items.filter((p) => p.kind === "service");

async function newServiceOrder(material: RegExp, qty: string, rate: string) {
  search = "kind=service";
  renderAs(<PurchaseOrderForm />, SOURCING.id);
  await pick("Supplier", /^PackCraft Bhiwandi/);
  await pick("Deliver to", /^Bhiwandi/);
  await pick("Material, line 1", material);
  fill("Quantity, line 1", qty);
  fill("Rate, line 1", rate);
  fill("Tax percent, line 1", "18");
  fill("Due date, line 1", "2026-12-30");
}

async function openDone() {
  renderAs(<PurchaseOrderDetail id={ID} />, SOURCING.id);
  fireEvent.click(await screen.findByRole("button", { name: "Confirm done" }));
  return screen.findByRole("dialog");
}
const qtyIn = (dialog: HTMLElement, i: number) => dialog.querySelector<HTMLInputElement>(`#done-qty-${i}`)!;
const setQty = (dialog: HTMLElement, i: number, value: string) => fireEvent.change(qtyIn(dialog, i), { target: { value } });
const confirmIn = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Confirm done" }));

/* ---------------- form ---------------- */

describe("edge: service order form", () => {
  it("a service with no expense account gives the R2 sentence on its line and saves nothing", async () => {
    await materialRepo.createWithId("mat-svc-edge", { kind: "service", code: "SVC-EDGE", name: "Edge retouching", uom: "pcs", needsSample: false });
    await newServiceOrder(/SVC-EDGE/, "1", "1000");
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect((await screen.findAllByText("Edge retouching has no expense account. Set one on the service first.")).length).toBeGreaterThan(0);
    expect(push).not.toHaveBeenCalled();
    expect(await serviceOrders()).toHaveLength(0);
  });

  it("Save draft also copies the account: a courier line gets 6420 and stays a draft", async () => {
    await newServiceOrder(/SVC-COURIER/, "4", "500");
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const [po] = await serviceOrders();
    expect(po).toMatchObject({ kind: "service", status: "draft" });
    expect(po!.lines[0]!.accountCode).toBe("6420");
  });

  it("approval is on the total with tax: 1 x 1,70,000 at 18% (2,00,600) waits for the founder", async () => {
    await newServiceOrder(/SVC-PACK-DESIGN/, "1", "170000");
    fireEvent.click(screen.getByRole("button", { name: "Save and send" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await serviceOrders())[0]!.status).toBe("pending-approval");
  });

  it("just under the limit with tax: 1 x 1,69,000 at 18% (1,99,420) is sent at once", async () => {
    await newServiceOrder(/SVC-PACK-DESIGN/, "1", "169000");
    fireEvent.click(screen.getByRole("button", { name: "Save and send" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await serviceOrders())[0]!.status).toBe("sent");
  });

  it("?kind=service on an existing goods order is ignored: the order's own kind wins", async () => {
    search = "kind=service";
    renderAs(<PurchaseOrderForm id={PO_212} />, SOURCING.id);
    expect(await screen.findByRole("heading", { name: "Change this order" })).toBeInTheDocument();
    const options = await optionsOf("Material, line 1");
    expect(options.length).toBeGreaterThan(3);
    expect(options.some((o) => o.startsWith("SVC-"))).toBe(false);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryAllByRole("option")).toHaveLength(0));
    await pick("Why is it changing?", /^Correcting a mistake$/);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const po = (await poRepo.get(PO_212))!;
    expect(po.kind).not.toBe("service");
    expect(po.lines.every((l) => l.accountCode === undefined)).toBe(true);
  });

  it("changing a sent service order keeps the kind and re-reads each line's account at save", async () => {
    await seed();
    await materialRepo.update("mat-svc-pack-design", { expenseAccount: "6420" });
    renderAs(<PurchaseOrderForm id={ID} />, SOURCING.id);
    expect(await screen.findByRole("heading", { name: "Change this order" })).toBeInTheDocument();
    fill("Quantity, line 1", "2");
    await pick("Why is it changing?", /^Our need changed$/);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const po = await stored();
    expect(po.kind).toBe("service");
    expect(po.lines[0]).toMatchObject({ qty: 2, accountCode: "6420" });
    expect(po.lines[1]!.accountCode).toBe("6420");
  });
});

/* ---------------- detail: Confirm done dialog ---------------- */

describe("edge: Confirm done dialog", () => {
  it("each row starts at what remains and names ordered and done so far", async () => {
    await seed({ status: "partly-received", lines: [designLine({ receivedQty: 1 }), courierLine({ receivedQty: 10 })] });
    const dialog = await openDone();
    expect(within(dialog).getByLabelText(/Ordered 3 · done so far 1/)).toHaveValue("2");
    expect(within(dialog).getByLabelText(/Ordered 10 · done so far 10/)).toHaveValue("0");
  });

  it("exact remaining on both lines gives Done, one history line naming both, and closes the dialog", async () => {
    await seed();
    const dialog = await openDone();
    confirmIn(dialog);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(`Work confirmed on ${NUMBER}.`));
    const po = await stored();
    expect(po.status).toBe("received");
    expect(po.lines.map((l) => l.receivedQty)).toEqual([3, 10]);
    expect(po.history[0]!.text).toBe("Confirmed done: 3 of 3 on line 1; 10 of 10 on line 2");
    expect(po.history[0]!.by).toBe(SOURCING.name);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("0 on line 1 and a part on line 2 confirms only line 2", async () => {
    await seed();
    const dialog = await openDone();
    setQty(dialog, 0, "0");
    setQty(dialog, 1, "4");
    confirmIn(dialog);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const po = await stored();
    expect(po.status).toBe("partly-received");
    expect(po.lines.map((l) => l.receivedQty)).toEqual([0, 4]);
    expect(po.history[0]!.text).toBe("Confirmed done: 4 of 10 on line 2");
  });

  it("over on line 2 names line 2, keeps the dialog open and saves nothing (line 1 neither)", async () => {
    await seed();
    const dialog = await openDone();
    setQty(dialog, 1, "11");
    confirmIn(dialog);
    expect(await within(dialog).findByText("Line 2: 11 done is more than the 10 ordered.")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect((await stored()).lines.map((l) => l.receivedQty)).toEqual([0, 0]);
    expect(toast).not.toHaveBeenCalled();
  });

  it("after 2 of 3 are done, 2 more is refused as 4 done (the total counts)", async () => {
    await seed({ status: "partly-received", lines: [designLine({ receivedQty: 2 }), courierLine()] });
    const dialog = await openDone();
    setQty(dialog, 0, "2");
    setQty(dialog, 1, "0");
    confirmIn(dialog);
    expect(await within(dialog).findByText("Line 1: 4 done is more than the 3 ordered.")).toBeInTheDocument();
    expect((await stored()).lines[0]!.receivedQty).toBe(2);
  });

  it("all zero or blank gives 'Enter how much was done.' and saves nothing", async () => {
    await seed();
    const dialog = await openDone();
    setQty(dialog, 0, "0");
    setQty(dialog, 1, "  ");
    confirmIn(dialog);
    expect(await within(dialog).findByText("Enter how much was done.")).toBeInTheDocument();
    expect((await stored()).status).toBe("sent");
  });

  it("a negative quantity is refused with the R4 sentence", async () => {
    await seed();
    const dialog = await openDone();
    setQty(dialog, 0, "-1");
    confirmIn(dialog);
    expect(await within(dialog).findByText("A quantity cannot be negative.")).toBeInTheDocument();
    expect((await stored()).lines.map((l) => l.receivedQty)).toEqual([0, 0]);
  });

  it("the error clears on typing, and a corrected entry then saves", async () => {
    await seed();
    const dialog = await openDone();
    setQty(dialog, 0, "4");
    confirmIn(dialog);
    await within(dialog).findByText("Line 1: 4 done is more than the 3 ordered.");
    setQty(dialog, 0, "1");
    expect(within(dialog).queryByText("Line 1: 4 done is more than the 3 ordered.")).not.toBeInTheDocument();
    setQty(dialog, 1, "0");
    confirmIn(dialog);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(`Work confirmed on ${NUMBER}.`));
    expect((await stored()).lines[0]!.receivedQty).toBe(1);
  });

  it("the note is trimmed into the history line", async () => {
    await seed();
    const dialog = await openDone();
    setQty(dialog, 1, "0");
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "   first round of artwork  " } });
    confirmIn(dialog);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect((await stored()).history[0]!.text).toBe("Confirmed done: 3 of 3 on line 1 (first round of artwork)");
  });

  it("a blank note adds no brackets", async () => {
    await seed();
    const dialog = await openDone();
    setQty(dialog, 1, "0");
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "   " } });
    confirmIn(dialog);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect((await stored()).history[0]!.text).toBe("Confirmed done: 3 of 3 on line 1");
  });

  it("Cancel closes the dialog and saves nothing", async () => {
    await seed();
    const dialog = await openDone();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await stored()).toMatchObject({ status: "sent", history: [] });
  });

  it("work confirmed in another tab meanwhile is counted: the stale default is refused", async () => {
    await seed();
    const dialog = await openDone();
    await poRepo.update(ID, { status: "partly-received", lines: [designLine({ receivedQty: 2 }), courierLine()] });
    setQty(dialog, 1, "0");
    confirmIn(dialog);
    expect(await within(dialog).findByText("Line 1: 5 done is more than the 3 ordered.")).toBeInTheDocument();
    expect((await stored()).lines[0]!.receivedQty).toBe(2);
  });
});

/* ---------------- detail: who sees what ---------------- */

describe("edge: Confirm done shows only on a sent or partly-done service order, for po.transition", () => {
  it.each<PoStatus>(["draft", "pending-approval", "received", "closed", "cancelled"])("hidden when %s", async (status) => {
    await seed({ status });
    renderAs(<PurchaseOrderDetail id={ID} />, SOURCING.id);
    expect((await screen.findAllByText(NUMBER)).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Confirm done" })).not.toBeInTheDocument();
  });

  it("shown when partly done", async () => {
    await seed({ status: "partly-received", lines: [designLine({ receivedQty: 1 }), courierLine()] });
    renderAs(<PurchaseOrderDetail id={ID} />, SOURCING.id);
    expect(await screen.findByRole("button", { name: "Confirm done" })).toBeInTheDocument();
  });

  it("finance (no po.transition) does not see it on a sent order", async () => {
    await seed();
    renderAs(<PurchaseOrderDetail id={ID} />, FINANCE.id);
    expect((await screen.findAllByText(NUMBER)).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Confirm done" })).not.toBeInTheDocument();
  });

  it("a goods order in sent never shows Confirm done", async () => {
    await seed({ kind: "goods", lines: [designLine({ materialId: "mat-jer-ember", uom: "kg", rate: 300, accountCode: undefined })] });
    renderAs(<PurchaseOrderDetail id={ID} />, SOURCING.id);
    expect(await screen.findByRole("button", { name: "Mark confirmed" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm done" })).not.toBeInTheDocument();
  });

  it("a done service order offers Close the order and its stepper reads Draft · Sent · Done · Closed", async () => {
    await seed({ status: "received", lines: [designLine({ receivedQty: 3 }), courierLine({ receivedQty: 10 })] });
    renderAs(<PurchaseOrderDetail id={ID} />, SOURCING.id);
    expect(await screen.findByRole("button", { name: "Close the order" })).toBeInTheDocument();
    const steps = [...document.querySelectorAll('[data-slot="stepper"] li')].map((li) => li.textContent ?? "");
    expect(steps).toHaveLength(4);
    ["Draft", "Sent", "Done", "Closed"].forEach((label, i) => expect(steps[i]).toContain(label));
    expect(document.querySelector('[data-slot="stepper"] li[aria-current="step"]')?.textContent).toContain("Done");
  });

  it("Duplicate of a partly-done two-line order resets done and invoiced, and keeps both accounts", async () => {
    await seed({ status: "partly-received", lines: [designLine({ receivedQty: 2, invoicedQty: 2 }), courierLine({ receivedQty: 5 })] });
    renderAs(<PurchaseOrderDetail id={ID} />, SOURCING.id);
    await screen.findByRole("button", { name: "Confirm done" });
    fireEvent.pointerDown(screen.getByRole("button", { name: "More" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const copy = (await serviceOrders()).find((p) => p.id !== ID)!;
    expect(copy).toMatchObject({ kind: "service", status: "draft" });
    expect(copy.lines.map((l) => [l.accountCode, l.receivedQty, l.invoicedQty])).toEqual([
      ["6410", 0, 0],
      ["6420", 0, 0],
    ]);
  });
});

/* ---------------- list ---------------- */

describe("edge: service order list", () => {
  it("Partly done and the Service pill only on the service row; a partly-received goods order keeps its label", async () => {
    search = "status=partly-received";
    await seed({ status: "partly-received", lines: [designLine({ receivedQty: 1 }), courierLine()] });
    renderAs(<PurchaseOrderList />, SOURCING.id);
    const row = (await screen.findByText(NUMBER)).closest("tr")!;
    expect(within(row).getByText("Service")).toBeInTheDocument();
    expect(within(row).getByText("Partly done")).toBeInTheDocument();
    const goods = (await poRepo.get(PO_212))!;
    const goodsRow = screen.getByText(goods.number).closest("tr")!;
    expect(within(goodsRow).queryByText("Service")).not.toBeInTheDocument();
    expect(within(goodsRow).getByText("Partly received")).toBeInTheDocument();
    expect(within(goodsRow).queryByText("Partly done")).not.toBeInTheDocument();
  });

  it("a sent service order reads Sent, not a service-only label", async () => {
    search = "status=sent";
    await seed();
    renderAs(<PurchaseOrderList />, SOURCING.id);
    const row = (await screen.findByText(NUMBER)).closest("tr")!;
    expect(within(row).getByText("Sent")).toBeInTheDocument();
  });
});
