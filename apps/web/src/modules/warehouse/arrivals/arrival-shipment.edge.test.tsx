// E33.4 edges: arrival and receipt from a shipment (docs/bmad/epics/e33-incoming-shipments.md, R2, R7, R10, R13).
// The order used, by hand: 1,000 m of Ember jersey at 312 from Shree Textiles to Kavya, both in India; the jersey is kept in kilos, 4.6 m each.
import { claimTotals } from "@enzi/domain/procurement/receipt";
import { incomingState, onTheWay } from "@enzi/domain/warehouse/incoming";
import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ReceiptDetail } from "@/src/modules/buying/receipts/receipt-detail";
import { ReceiptForm } from "@/src/modules/buying/receipts/receipt-form";
import { createIncomingNow, incomingRepo, setIncomingPapers } from "@/src/modules/buying/shipments/data";
import { IncomingDetail } from "@/src/modules/buying/shipments/detail";
import { ReceiveGoods } from "@/src/modules/handheld/receive-goods/receive-goods";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { ArrivalDetail } from "./arrival-detail";
import { ArrivalForm } from "./arrival-form";
import { arrivalRepo } from "./data";

const nav = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/warehouse/arrivals",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const ALL = { pageSize: 100_000 };
const [WAREHOUSE, FINANCE] = ["usr-rajesh", "usr-farah"];
const founder = { user: { id: "usr-sujith", name: "Sujith", role: "founder" } as never, at: "2026-12-15T04:30:00.000Z" };

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  nav.search = "";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 15, 10));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** An order of the jersey: its lines are `${id}-l1`, `${id}-l2` and so on. */
async function order(id: string, number: string, lines: object[] = [{}]) {
  const base = (await poRepo.get("po-in-000212"))!;
  await poRepo.createWithId(id, {
    ...base,
    number,
    status: "confirmed",
    lines: lines.map((l, i) => ({ ...base.lines[0]!, id: `${id}-l${i + 1}`, qty: 1000, receivedQty: 0, invoicedQty: 0, ...l })),
  });
}
async function ship(lines: [poId: string, qty: number][]) {
  const r = await createIncomingNow(
    { mode: "road", carrier: "Gati", transportNo: "G-1", lines: lines.map(([poId, qty]) => ({ poId, poLineId: `${poId}-l1`, qty })), planned: { departed: "2026-12-16", arrives: "2026-12-20" } },
    founder,
  );
  if (!r.ok) throw new Error(r.error);
  return r.patch;
}
/** A truck at the gate; without a shipment when `shipmentId` is left out. */
async function truck(poId: string, number: string, shipmentId?: string) {
  const { id: _i, createdAt: _c, updatedAt: _u, shipmentId: _s, ...seed } = (await arrivalRepo.get("arr-seed-2"))!;
  return arrivalRepo.create({ ...seed, number, poId, ...(shipmentId ? { shipmentId, crossBorder: false } : {}) });
}

const arrivals = async () => (await arrivalRepo.list(ALL)).items;
const receipts = async () => (await receiptRepo.list(ALL)).items;
const receiptOf = async (arrivalId: string) => (await receipts()).find((r) => r.arrivalId === arrivalId)!;
const stateOf = async (id: string) => incomingState((await incomingRepo.get(id))!, await arrivals(), await receipts());
const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const GOT = "Quantity received, line 1";
const SENT = "Shipped per dispatch note, line 1";

async function openReceipt(poId: string, arrivalId: string) {
  cleanup();
  nav.search = `po=${poId}&arrival=${arrivalId}`;
  renderAs(<ReceiptForm />, WAREHOUSE);
  await screen.findByRole("heading", { name: /^Record what arrived from (?!the supplier)/ });
}
async function post(arrivalId: string) {
  press("Post this receipt");
  await waitFor(async () => expect((await receiptOf(arrivalId))?.status).toBe("posted"), { timeout: 5000 });
  return receiptOf(arrivalId);
}
async function shipmentPage(id: string, user?: string) {
  cleanup();
  renderAs(<IncomingDetail id={id} />, user);
  await screen.findByRole("heading", { level: 1, name: /^ISH-/ });
}
const arrivalLinks = () => screen.queryAllByRole("link", { name: /^Record arrival for/ }).map((l) => l.textContent);

describe("1,000 ordered, 400 shipped, 390 received (AC 1, AC 3)", () => {
  it("10 m short; 390 m on the order, 84.783 kg in stock; both statuses follow; the claim is 10 x 312", async () => {
    await order("po-x", "PO-IN-900001");
    const s = await ship([["po-x", 400]]);
    const a = await truck("po-x", "ARR-000010", s.id);
    expect(await stateOf(s.id)).toBe("at-the-gate");
    await openReceipt("po-x", a.id);
    type(GOT, "390");
    const rc = await post(a.id);

    expect(rc.lines).toMatchObject([{ uom: "m", qty: 390, shippedQty: 400, damagedQty: 0, stock: { qty: 84.783, uom: "kg" } }]);
    expect(claimTotals(rc)).toEqual({ short: 10, damaged: 0 });
    const moves = (await ledgerRepo.list(ALL)).items.filter((m) => m.refId === rc.id);
    expect(moves.reduce((t, m) => t + m.qty, 0)).toBeCloseTo(84.783, 6);
    const po = (await poRepo.get("po-x"))!;
    expect(po.status).toBe("partly-received");
    expect(po.lines[0]!.receivedQty).toBe(390);
    expect(await stateOf(s.id)).toBe("received");

    await shipmentPage(s.id);
    const cells = within(screen.getByRole("link", { name: "PO-IN-900001" }).closest("tr")!).getAllByRole("cell").map((c) => c.textContent);
    expect(cells.slice(2)).toEqual(["400 m", "390 m", "0 m"]);

    cleanup();
    renderAs(<ReceiptDetail id={rc.id} />, FINANCE);
    fireEvent.click(await screen.findByRole("button", { name: "Raise a claim" }));
    expect(within(screen.getByRole("dialog")).getByLabelText("Value claimed (INR)")).toHaveValue(3120);
  });

  it("counted in kilos the shipped 400 m stay exact: 84 kg are 386.4 m, so 13.6 m short", async () => {
    await order("po-x", "PO-IN-900001");
    const s = await ship([["po-x", 400]]);
    const a = await truck("po-x", "ARR-000010", s.id);
    await openReceipt("po-x", a.id);
    fireEvent.click(await screen.findByLabelText("Counted in, line 1"));
    fireEvent.click(await screen.findByRole("option", { name: "kg" }));
    type(GOT, "84");
    const rc = await post(a.id);
    expect(rc.lines).toMatchObject([{ uom: "m", qty: 386.4, shippedQty: 400, stock: { qty: 84, uom: "kg" } }]);
    expect(claimTotals(rc).short).toBe(13.6);
  });
});

describe("more than one truck or order", () => {
  it("two trucks: the second starts at the 200 left, not 400, and only its own 5 are short (AC 4)", async () => {
    await order("po-x", "PO-IN-900001");
    const s = await ship([["po-x", 400]]);
    const [a, b] = [await truck("po-x", "ARR-000010", s.id), await truck("po-x", "ARR-000011", s.id)];
    await openReceipt("po-x", a.id);
    type(GOT, "200");
    type(SENT, "200");
    expect(claimTotals(await post(a.id)).short).toBe(0);
    expect(await stateOf(s.id)).toBe("at-the-gate");

    await openReceipt("po-x", b.id);
    expect(field(GOT)).toHaveValue("200");
    expect(field(SENT)).toHaveValue("200");
    type(GOT, "195");
    expect(claimTotals(await post(b.id)).short).toBe(5);
    expect((await poRepo.get("po-x"))!.lines[0]!.receivedQty).toBe(395);
    expect(await stateOf(s.id)).toBe("received");
  });

  it("two orders: each button and each receipt takes only its own quantity; received after the second", async () => {
    await order("po-x", "PO-IN-900001");
    await order("po-y", "PO-IN-900002", [{ qty: 60 }]);
    const s = await ship([["po-x", 400], ["po-y", 60]]);
    await shipmentPage(s.id, WAREHOUSE);
    expect(arrivalLinks().sort()).toEqual(["Record arrival for PO-IN-900001", "Record arrival for PO-IN-900002"]);

    const a = await truck("po-x", "ARR-000010", s.id);
    await openReceipt("po-x", a.id);
    expect(field(GOT)).toHaveValue("400");
    await post(a.id);
    expect(await stateOf(s.id)).not.toBe("received");
    await shipmentPage(s.id, WAREHOUSE);
    expect(arrivalLinks()).toEqual(["Record arrival for PO-IN-900002"]);

    const b = await truck("po-y", "ARR-000011", s.id);
    await openReceipt("po-y", b.id);
    expect(field(SENT)).toHaveValue("60");
    await post(b.id);
    expect(await stateOf(s.id)).toBe("received");
    expect((await poRepo.get("po-x"))!.status).toBe("partly-received");
    expect((await poRepo.get("po-y"))!.status).toBe("received");
    await shipmentPage(s.id, WAREHOUSE);
    expect(arrivalLinks()).toEqual([]);
  });

  it("two forms saved at once, each clicked twice: two arrivals with two numbers", async () => {
    await order("po-x", "PO-IN-900001");
    const s = await ship([["po-x", 400]]);
    nav.search = `shipment=${s.id}&po=po-x`;
    const forms = [renderAs(<ArrivalForm />, WAREHOUSE), renderAs(<ArrivalForm />, WAREHOUSE)].map((v) => v.container);
    // By id inside each form: both forms carry the same labels and ids.
    const input = (f: HTMLElement, id: string) => f.querySelector<HTMLInputElement>(`#${id}`)!;
    await waitFor(() => forms.forEach((f) => expect(input(f, "arr-vehicle")).not.toBeNull()));
    for (const f of forms) {
      fireEvent.change(input(f, "arr-vehicle"), { target: { value: "MH12 AB 1" } });
      fireEvent.change(input(f, "arr-cartons"), { target: { value: "5" } });
    }
    const buttons = forms.map((f) => within(f).getByRole("button", { name: "Record arrival" }));
    for (const b of [...buttons, ...buttons]) fireEvent.click(b);
    const mine = async () => (await arrivals()).filter((a) => a.shipmentId === s.id);
    await waitFor(async () => expect(await mine()).toHaveLength(2));
    for (const b of buttons) await waitFor(() => expect(b).toBeEnabled());
    expect((await mine()).map((a) => a.number).sort()).toEqual(["ARR-000004", "ARR-000005"]);
  });
});

describe("the way through the screens", () => {
  it("shipment page, arrival, Receive goods without a reload: the receipt still starts at 400", async () => {
    await order("po-x", "PO-IN-900001");
    const s = await ship([["po-x", 400]]);
    let go: (ui: React.ReactElement, search?: string) => void = () => undefined;
    // One app around all pages, so what a page has read stays in memory for the next one.
    function App() {
      const [ui, setUi] = useState(<IncomingDetail id={s.id} />);
      go = (next, search = "") => {
        nav.search = search;
        setUi(next);
      };
      return ui;
    }
    renderAs(<App />, WAREHOUSE);
    const record = await screen.findByRole("link", { name: "Record arrival for PO-IN-900001" });
    const query = (link: HTMLElement) => link.getAttribute("href")!.split("?")[1]!;
    go(<ArrivalForm />, query(record));
    await screen.findByLabelText("Vehicle number");
    type("Vehicle number", "MH12 AB 1");
    type("Cartons", "5");
    press("Record arrival");
    await waitFor(async () => expect((await arrivals()).some((a) => a.shipmentId === s.id)).toBe(true));
    await waitFor(() => expect(screen.getByRole("button", { name: "Record arrival" })).toBeEnabled());
    go(<ArrivalDetail id={(await arrivals()).find((a) => a.shipmentId === s.id)!.id} />);
    const receive = await screen.findByRole("link", { name: "Receive goods" });
    go(<ReceiptForm />, query(receive));
    await screen.findByText(/^Quantities start at what the shipment still has on the way/);
    expect(field(GOT)).toHaveValue("400");
    expect(field(SENT)).toHaveValue("400");
  });

  it("across a border the papers, their number and the carrier are carried over and saved with the arrival (R7)", async () => {
    const seed = (await incomingRepo.get("ish-seed-2"))!;
    const saved = await setIncomingPapers(seed.id, { ...seed.documents, billOfEntry: true }, "BE-77", "MAEU-204417", founder);
    expect(saved.ok).toBe(true);
    nav.search = "shipment=ish-seed-2&po=po-sg-000003";
    renderAs(<ArrivalForm />, WAREHOUSE);
    expect(await screen.findByLabelText("Bill of entry number (optional)")).toHaveValue("BE-77");
    type("Vehicle number", "MH12 AB 1");
    type("Cartons", "5");
    fireEvent.click(screen.getByLabelText("Inspection certificate"));
    press("Record arrival");
    await waitFor(async () => expect((await arrivals()).find((a) => a.shipmentId === "ish-seed-2")).toBeDefined());
    const a = (await arrivals()).find((x) => x.shipmentId === "ish-seed-2")!;
    expect(a).toMatchObject({ poId: "po-sg-000003", crossBorder: true, carrier: "Maersk", lrAwbNo: "MAEU-204417", billOfEntryNo: "BE-77" });
    expect(Object.values(a.documents)).toEqual(Array(7).fill(true));
  });

  it.each([
    ["an order that is not on the shipment", "shipment=ish-seed-1&po=po-sg-000003"],
    ["a shipment that does not exist", "shipment=ish-gone&po=po-in-000213"],
  ])("%s: an empty form with all seven papers", async (_, search) => {
    nav.search = search;
    renderAs(<ArrivalForm />, WAREHOUSE);
    expect(await screen.findByLabelText("Carrier")).toHaveValue("");
    const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual(Array(7).fill(false));
  });

  it("the arrival button is for those who may post a delivery: warehouse and sourcing, not finance or the auditor", async () => {
    for (const [user, links] of [[WAREHOUSE, 1], ["usr-aditi", 1], [FINANCE, 0], ["usr-anil", 0]] as const) {
      await shipmentPage("ish-seed-2", user);
      expect(arrivalLinks(), user).toHaveLength(links);
    }
  });
});

describe("what does not change the shipment", () => {
  it("a truck without a shipment starts at everything still owed and leaves the 400 on the way (AC 2)", async () => {
    await order("po-x", "PO-IN-900001");
    const s = await ship([["po-x", 400]]);
    const a = await truck("po-x", "ARR-000010");
    await openReceipt("po-x", a.id);
    expect(field(GOT)).toHaveValue("1000");
    expect(field(SENT)).toHaveValue("1000");
    type(GOT, "390");
    expect(claimTotals(await post(a.id)).short).toBe(610);
    expect(await stateOf(s.id)).toBe("planned");
    expect(onTheWay(s, "po-x-l1", await arrivals(), await receipts())).toBe(400);
  });

  it("a cancelled receipt: a draft of 390 moves nothing, and once deleted the next one starts at 400 again", async () => {
    await order("po-x", "PO-IN-900001");
    const s = await ship([["po-x", 400]]);
    const a = await truck("po-x", "ARR-000010", s.id);
    await openReceipt("po-x", a.id);
    type(GOT, "390");
    press(/draft/i);
    await waitFor(async () => expect((await receiptOf(a.id))?.status).toBe("draft"));
    expect(await stateOf(s.id)).toBe("at-the-gate");
    expect((await poRepo.get("po-x"))!).toMatchObject({ status: "confirmed", lines: [{ receivedQty: 0 }] });
    const draft = await receiptOf(a.id);
    cleanup();
    renderAs(<ReceiptDetail id={draft.id} />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Delete draft" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete the draft" }));
    await waitFor(async () => expect(await receiptRepo.get(draft.id)).toBeFalsy());
    await openReceipt("po-x", a.id);
    expect(field(GOT)).toHaveValue("400");
  });

  it("a line that is not on the shipment stays at zero with no shortage; all lines at zero is refused", async () => {
    await order("po-x", "PO-IN-900001", [{}, { qty: 50 }]);
    const s = await ship([["po-x", 400]]);
    const a = await truck("po-x", "ARR-000010", s.id);
    const count = (await receipts()).length;
    await openReceipt("po-x", a.id);
    expect(field("Shipped per dispatch note, line 2")).toHaveValue("0");
    type(GOT, "0");
    press("Post this receipt");
    expect(await screen.findByText("Enter a quantity on at least one line.")).toBeInTheDocument();
    expect(await receipts()).toHaveLength(count);
    type(GOT, "400");
    const rc = await post(a.id);
    expect(claimTotals(rc)).toEqual({ short: 0, damaged: 0 });
    expect((await poRepo.get("po-x"))!.lines.map((l) => l.receivedQty)).toEqual([400, 0]);
  });
});

describe("handheld", () => {
  const open = async (number: string) => {
    cleanup();
    renderAs(<ReceiveGoods />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(number) }));
    await screen.findByRole("textbox", { name: /^Scan/ });
  };
  const good = (n: number, line = 0) => {
    for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name: /^One more .* good$/ })[line]!);
  };
  const texts = () => screen.getAllByText(/^expected /).map((e) => e.textContent);

  it("another truck was received while counting: Finish measures against what is left now; a line not on the shipment expects 0", async () => {
    await order("po-x", "PO-IN-900001", [{}, { qty: 50 }]);
    const s = await ship([["po-x", 5]]);
    const [a, b] = [await truck("po-x", "ARR-000010", s.id), await truck("po-x", "ARR-000011", s.id)];
    await open("ARR-000011");
    expect(texts()).toEqual(["expected 5 · good 0 · damaged 0 · 5 short", "expected 0 · good 0 · damaged 0"]);
    good(1);
    const seed = (await receipts()).find((r) => r.status === "posted")!;
    await receiptRepo.create({
      ...seed, number: "GRN-900001", poId: "po-x", arrivalId: a.id,
      lines: [{ poLineId: "po-x-l1", materialId: "mat-jer-ember", uom: "m", qty: 3, shippedQty: 3, damagedQty: 0, qc: "awaiting-inspection" }],
    });
    press("Finish");
    expect(await screen.findByRole("status")).toHaveTextContent("Received short: finance can raise a claim");
    const rc = await receiptOf(b.id);
    expect(rc.lines.map((l) => [l.qty, l.shippedQty])).toEqual([[1, 2], [0, 0]]);
    expect(claimTotals(rc).short).toBe(1);
  });

  it("goods shipped within the tolerance can all be counted: 3 shipped where 1 is still owed is not short (R2)", async () => {
    await order("po-x", "PO-IN-900001", [{ qty: 40, receivedQty: 39 }]); // 5% of 40: 42 at most, so 3 may still be shipped
    const s = await ship([["po-x", 3]]);
    const a = await truck("po-x", "ARR-000010", s.id);
    await open("ARR-000010");
    expect(texts()[0]).toMatch(/^expected 3 /);
    good(3);
    expect(texts()).toEqual(["expected 3 · good 3 · damaged 0"]);
    press("Finish");
    expect(await screen.findByRole("status")).toHaveTextContent(/^Received$/);
    expect(claimTotals(await receiptOf(a.id)).short).toBe(0);
  });
});
