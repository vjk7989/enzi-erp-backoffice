import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { shippable } from "@enzi/domain/warehouse/incoming";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { arrivalRepo } from "@/src/modules/warehouse/arrivals/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { createIncomingNow, departIncoming, incomingRepo, moveIncomingDate } from "./data";
import { IncomingDetail } from "./detail";
import { IncomingForm } from "./form";
import { IncomingList } from "./list";

let search = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(search) }));

const ALL = { pageSize: 500 };
const show = () => renderAs(<IncomingList />);

beforeEach(() => {
  localStorage.clear();
  search = "";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 15, 10));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("incoming shipments seed and list", () => {
  it("seeds four shipments whose quantities fit their order lines", async () => {
    const shipments = (await incomingRepo.list(ALL)).items;
    const pos = (await poRepo.list(ALL)).items;
    const arrivals = (await arrivalRepo.list(ALL)).items;
    const receipts = (await receiptRepo.list(ALL)).items;
    expect(shipments).toHaveLength(4);
    for (const s of shipments)
      for (const l of s.lines) {
        const line = pos.find((p) => p.id === l.poId)!.lines.find((x) => x.id === l.poLineId)!;
        const others = shipments.filter((o) => o.id !== s.id);
        expect(l.qty).toBeLessThanOrEqual(shippable(line, others, arrivals, receipts).max);
      }
  });

  it.each([
    ["", 4],
    ["on-the-way", 1],
    ["late", 0],
    ["at-the-gate", 1],
    ["received", 0],
  ])("chip '%s' shows %i rows, as its count says", async (group, n) => {
    search = group ? `show=${group}` : "";
    show();
    await screen.findByText(`${n} of 4 shipments, newest number first`);
    const chips = screen.getByLabelText("Show shipments");
    for (const label of ["On the way 1", "Late 0", "At the gate 1", "Received 0", "All 4"]) expect(within(chips).getByText(label)).toBeTruthy();
    expect(screen.queryAllByText(/^ISH-\d+$/)).toHaveLength(n);
  });
});

const founder = () => ({ user: { id: "usr-sujith", name: "Sujith", role: "founder" } as never, at: "2026-12-15T04:00:00.000Z" });
const planned = { departed: "2026-12-16", arrives: "2026-12-20" };
type Status = "confirmed" | "partly-received";

/** A copy of a road order within India, with nothing received. */
async function order(id: string, number: string, status: Status) {
  const base = (await poRepo.get("po-in-000213"))!;
  const lines = base.lines.map((l, i) => ({ ...l, id: `${id}-l${i + 1}`, receivedQty: 0 }));
  return poRepo.createWithId(id, { ...base, number, status, lines });
}

const twoOrders = async () => {
  const a = await order("po-a", "PO-IN-900001", "confirmed");
  const b = await order("po-b", "PO-IN-900002", "partly-received");
  const lines = [a, b].map((p) => ({ poId: p.id, poLineId: p.lines[0]!.id, qty: 10 }));
  const made = await createIncomingNow({ mode: "road", carrier: "Gati", lines, planned }, founder());
  if (!made.ok) throw new Error(made.error);
  return made.patch;
};

describe("a shipment's saves", () => {
  it("puts two orders on one shipment and moves only the confirmed one to Shipped, once", async () => {
    const s = await twoOrders();
    expect(s.lines).toHaveLength(2);
    const marked = async () => (await poRepo.get("po-a"))!.history.filter((h) => h.text === "Marked as shipped").length;
    const before = await marked(); // the copied order brings its own history
    const first = await departIncoming(s.id, "2026-12-15", founder(), "2026-12-15");
    expect(first.ok).toBe(true);
    expect(first.notMoved).toEqual(["PO-IN-900002"]);
    const again = await departIncoming(s.id, "2026-12-15", founder(), "2026-12-15");
    expect(again).toMatchObject({ ok: false, error: "The departure already has its real date." });
    expect((await poRepo.get("po-a"))!.status).toBe("shipped");
    expect(await marked()).toBe(before + 1);
    expect((await poRepo.get("po-b"))!.status).toBe("partly-received");
  });

  it("keeps the planned arrival date once goods stand at the gate", async () => {
    const s = await twoOrders();
    const arrival = (await arrivalRepo.list(ALL)).items[0]!;
    await arrivalRepo.update(arrival.id, { shipmentId: s.id });
    const r = await moveIncomingDate(s.id, "arrives", "2026-12-22", founder(), "2026-12-15");
    expect(r).toEqual({ ok: false, error: `Goods of ${s.number} have reached the gate, so its planned arrival date can no longer be moved.` });
    expect((await incomingRepo.get(s.id))!.dates.arrives.planned).toBe("2026-12-20");
  });
});

describe("shipment form and page", () => {
  it("starts from one order and saves once on a double click", async () => {
    await order("po-a", "PO-IN-900001", "confirmed");
    search = "po=po-a";
    renderAs(<IncomingForm />);
    fireEvent.change(await screen.findByLabelText("Planned departure"), { target: { value: "2026-12-16" } });
    fireEvent.change(screen.getByLabelText("Planned arrival"), { target: { value: "2026-12-20" } });
    const save = screen.getByRole("button", { name: "Save shipment" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(async () => expect((await incomingRepo.list(ALL)).items).toHaveLength(5));
    await new Promise((r) => setTimeout(r, 50));
    expect((await incomingRepo.list(ALL)).items).toHaveLength(5);
  });

  it("marks a departed shipment lost and offers its claim", async () => {
    const s = await twoOrders();
    await departIncoming(s.id, "2026-12-15", founder(), "2026-12-15");
    renderAs(<IncomingDetail id={s.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark lost" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Mark lost" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("Give a reason.");
    fireEvent.change(dialog.getByLabelText("Reason"), { target: { value: "Truck fire" } });
    fireEvent.click(dialog.getByRole("button", { name: "Mark lost" }));
    expect(await screen.findByRole("button", { name: "Raise a claim" })).toBeTruthy();
  });

  it("keeps an unsaved tick when a planned date is moved on the same page", async () => {
    const s = await twoOrders();
    renderAs(<IncomingDetail id={s.id} />);
    const tick = () => screen.getByRole("checkbox", { name: /packing list/i }) as HTMLInputElement;
    await screen.findByRole("button", { name: "Save papers" });
    fireEvent.click(tick());
    fireEvent.click(within(screen.getByRole("group", { name: "Arrival" })).getByRole("button", { name: "Move date" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("New planned date"), { target: { value: "2026-12-22" } });
    fireEvent.click(dialog.getByRole("button", { name: "Move date" }));
    await screen.findByText(/moved the planned arrival date/);
    expect(tick().checked).toBe(true);
  });
});
