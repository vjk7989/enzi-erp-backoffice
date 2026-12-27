// E33.2 edges: the seed against rules R1-R11, the chips at their limits, the rows, and who sees the list.
// The pinned day is 15 Dec 2026 unless a test says otherwise; expected values are worked out by hand from the seed and the epic.
import type { UserRole } from "@enzi/domain";
import { canReceive } from "@enzi/domain/procurement/purchase-order";
import { IncomingShipmentSchema, incomingState } from "@enzi/domain/warehouse/incoming";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import users from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { supplierRepo } from "@/src/modules/buying/suppliers/data";
import { locationRepo } from "@/src/modules/stock/locations/data";
import { arrivalRepo } from "@/src/modules/warehouse/arrivals/data";
import { AreaGuard } from "@/src/shell/area-guard";
import { recordHref } from "@/src/shell/links";
import { incomingRepo } from "./data";
import { IncomingList } from "./list";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/buying/shipments",
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const ALL = { pageSize: 500 };
const on = (month: number, day: number) => vi.setSystemTime(new Date(2026, month - 1, day, 10));
const signIn = (role: UserRole) => localStorage.setItem(SESSION_KEY, users.find((u) => u.role === role)!.id);
const show = (group = "") => {
  nav.search = group ? `show=${group}` : "";
  return render(
    <AreaGuard>
      <IncomingList />
    </AreaGuard>,
    { wrapper: AppProviders },
  );
};
const numbers = () => screen.queryAllByText(/^ISH-\d+$/).map((e) => e.textContent);
const chips = () => within(screen.getByLabelText("Show shipments")).getAllByRole("radio").map((c) => c.textContent);
const rowOf = async (number: string) => (await screen.findByText(number)).closest("tr")!;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  nav.replace.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  on(12, 15);
  signIn("founder");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the seed follows the rules", () => {
  it("each shipment matches its orders: supplier, company, currency, place, and the order can take a delivery (R1, R2)", async () => {
    const pos = (await poRepo.list(ALL)).items;
    for (const s of (await incomingRepo.list(ALL)).items) {
      expect(IncomingShipmentSchema.safeParse(s).success, s.number).toBe(true);
      for (const l of s.lines) {
        const po = pos.find((p) => p.id === l.poId)!;
        expect(canReceive(po), s.number).toBe(true);
        expect([s.supplierId, s.companyId, s.currency, s.deliverToId], s.number).toEqual([po.supplierId, po.companyId, po.currency, po.deliverToId]);
      }
    }
  });

  it("two shipments split one order exactly: 250 + 150 of the 400 kg on PO-SG-000003 (R1, R2)", async () => {
    const lines = (await incomingRepo.list(ALL)).items.flatMap((s) => s.lines);
    const total = (poId: string) => lines.filter((l) => l.poId === poId).reduce((t, l) => t + l.qty, 0);
    expect([total("po-in-000213"), total("po-sg-000003"), total("po-sg-000004")]).toEqual([500, 400, 900]);
  });

  it("landed and cleared exist only across a border, and the border follows the countries (R3)", async () => {
    const suppliers = (await supplierRepo.list(ALL)).items;
    const places = (await locationRepo.list(ALL)).items;
    for (const s of (await incomingRepo.list(ALL)).items) {
      const crosses = suppliers.find((x) => x.id === s.supplierId)!.country !== places.find((x) => x.id === s.deliverToId)!.country;
      expect(s.crossBorder, s.number).toBe(crosses);
      expect([!!s.dates.landed, !!s.dates.cleared], s.number).toEqual([crosses, crosses]);
    }
  });

  it("dates run in order, real ones after the order and the planning, and cleared never without its bill of entry (R4, R8)", async () => {
    const pos = (await poRepo.list(ALL)).items;
    for (const s of (await incomingRepo.list(ALL)).items) {
      const { departed, landed, cleared, arrives } = s.dates;
      const planned = [departed, landed, cleared, arrives].flatMap((d) => (d ? [d.planned] : []));
      expect(planned, s.number).toEqual([...planned].sort());
      const real = [departed.actual, landed?.actual, cleared?.actual].filter((d): d is string => !!d);
      expect(real, s.number).toEqual([...real].sort());
      for (const d of real) expect(d <= "2026-12-15", s.number).toBe(true);
      const created = s.history[0]!.at.slice(0, 10);
      expect(created <= (departed.actual ?? departed.planned), s.number).toBe(true);
      for (const l of s.lines) expect(pos.find((p) => p.id === l.poId)!.orderDate <= created, s.number).toBe(true);
      if (cleared?.actual) expect(s.documents.billOfEntry && s.billOfEntryNo, s.number).toBeTruthy();
    }
  });

  it("states: at the gate, on the way, planned, planned; a departed shipment's order is Shipped (R9, R10)", async () => {
    const [shipments, arrivals, receipts, pos] = [(await incomingRepo.list(ALL)).items, (await arrivalRepo.list(ALL)).items, (await receiptRepo.list(ALL)).items, (await poRepo.list(ALL)).items];
    const by = [...shipments].sort((a, b) => a.number.localeCompare(b.number));
    expect(by.map((s) => [s.number, incomingState(s, arrivals, receipts)])).toEqual([
      ["ISH-000001", "at-the-gate"],
      ["ISH-000002", "on-the-way"],
      ["ISH-000003", "planned"],
      ["ISH-000004", "planned"],
    ]);
    for (const s of by.filter((x) => x.dates.departed.actual)) for (const l of s.lines) expect(pos.find((p) => p.id === l.poId)!.status, s.number).toBe("shipped");
  });

  it("only ARR-000002 names a shipment, for the same order, carrier and transport number; its own figures stay", async () => {
    const arrivals = (await arrivalRepo.list(ALL)).items;
    expect(arrivals.filter((a) => a.shipmentId).map((a) => [a.number, a.shipmentId])).toEqual([["ARR-000002", "ish-seed-1"]]);
    const s = (await incomingRepo.get("ish-seed-1"))!;
    expect(arrivals.find((a) => a.id === "arr-seed-2")).toMatchObject({
      poId: s.lines[0]!.poId, carrier: s.carrier, lrAwbNo: s.transportNo, arrivedAt: "2026-12-10", vehicleNo: "TN39 BK 1190", billOfEntryNo: "BE-2026-4410", cartons: 10,
    });
  });
});

describe("the list", () => {
  it("shows orders, how, planned arrival, state and missing papers: 3 needed within a country, all 7 across a border (R7)", async () => {
    show();
    const expected: [string, string[]][] = [
      ["ISH-000001", ["Kavya Apparels Tiruppur", "PO-IN-000213", "Road", "At the gate", "Complete"]],
      ["ISH-000002", ["Tessitura Valbiella", "PO-SG-000003", "Sea", "On the way", "2 missing"]],
      ["ISH-000003", ["Tessitura Valbiella", "PO-SG-000003", "Air", "Planned", "7 missing"]],
      ["ISH-000004", ["Fios do Douro", "PO-SG-000004", "Sea", "Planned", "7 missing"]],
    ];
    await screen.findAllByText("PO-SG-000003");
    for (const [number, cells] of expected) {
      const row = await rowOf(number);
      for (const text of cells) expect(within(row).getByText(text), `${number} ${text}`).toBeInTheDocument();
    }
    expect(within(await rowOf("ISH-000001")).getByText("10 Dec")).toBeInTheDocument();
    expect(numbers()).toEqual(["ISH-000004", "ISH-000003", "ISH-000002", "ISH-000001"]);
  });

  it("a shipment due today is not late; the day after it is, and one that never left counts too", async () => {
    on(12, 19); // ISH-000002 is planned for the 19th
    const today = show("late");
    await screen.findByText("0 of 4 shipments, newest number first");
    expect(chips()).toContain("Late 0");
    today.unmount();
    on(12, 20);
    const next = show("late");
    await screen.findByText("1 of 4 shipments, newest number first");
    expect(numbers()).toEqual(["ISH-000002"]);
    next.unmount();
    on(12, 23); // ISH-000003 was planned for the 22nd and has not left
    show("late");
    await screen.findByText("2 of 4 shipments, newest number first");
    expect(numbers()).toEqual(["ISH-000003", "ISH-000002"]);
  });

  it("landed counts as on the way; lost and cancelled only under All and never as late", async () => {
    on(12, 31);
    const two = (await incomingRepo.get("ish-seed-2"))!;
    await incomingRepo.update("ish-seed-2", { dates: { ...two.dates, landed: { planned: "2026-12-16", actual: "2026-12-17" } } });
    await incomingRepo.update("ish-seed-3", { status: "cancelled" });
    await incomingRepo.update("ish-seed-4", { status: "lost" });
    const { unmount } = show("on-the-way");
    await screen.findByText("1 of 4 shipments, newest number first");
    expect(within(await rowOf("ISH-000002")).getByText("Landed")).toBeInTheDocument();
    expect(chips()).toEqual(["On the way 1", "Late 1", "At the gate 1", "Received 0", "All 4"]);
    unmount();
    show();
    expect(within(await rowOf("ISH-000003")).getByText("Cancelled")).toBeInTheDocument();
    expect(within(await rowOf("ISH-000004")).getByText("Lost")).toBeInTheDocument();
  });

  it("a draft receipt keeps it at the gate; posting it moves it to Received (R10)", async () => {
    const draft = (await receiptRepo.list(ALL)).items.find((r) => r.poId === "po-in-000213")!;
    await receiptRepo.update(draft.id, { arrivalId: "arr-seed-2" });
    const { unmount } = show("at-the-gate");
    await screen.findByText("1 of 4 shipments, newest number first");
    expect(chips()).toContain("Received 0");
    unmount();
    await receiptRepo.update(draft.id, { status: "posted" });
    show("received");
    await screen.findByText("1 of 4 shipments, newest number first");
    expect(numbers()).toEqual(["ISH-000001"]);
    expect(chips()).toEqual(["On the way 1", "Late 0", "At the gate 0", "Received 1", "All 4"]);
  });

  it("an unknown group in the address shows all; a chip writes its group to the address and All clears it", async () => {
    show("nonsense");
    await screen.findByText("4 of 4 shipments, newest number first");
    fireEvent.click(screen.getByRole("radio", { name: "Late 0" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/buying/shipments?show=late");
    cleanup();
    show("late");
    fireEvent.click(await screen.findByRole("radio", { name: "All 4" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/buying/shipments");
  });

  it("with no shipments at all it says so instead of an empty table", async () => {
    for (const s of (await incomingRepo.list(ALL)).items) await incomingRepo.remove(s.id);
    show();
    expect(await screen.findByText("No incoming shipments yet.")).toBeInTheDocument();
    await waitFor(() => expect(chips()).toEqual(["On the way 0", "Late 0", "At the gate 0", "Received 0", "All 0"]));
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("who sees it", () => {
  it.each(["designer", "qc", "finance", "auditor"] as UserRole[])("%s sees all four and nothing to press but the chips and the column sorting", async (role) => {
    signIn(role);
    show();
    await screen.findByText("4 of 4 shipments, newest number first");
    expect(numbers()).toHaveLength(4);
    const outside = screen.queryAllByRole("button").filter((b) => !b.closest("thead"));
    expect(outside.filter((b) => /new|plan|add|record|edit|mark|cancel|delete/i.test(b.textContent ?? ""))).toEqual([]);
    expect(screen.queryAllByRole("link", { name: /new|plan|add|record|edit/i })).toEqual([]);
  });

  it.each(["store", "support"] as UserRole[])("%s, without Buying, gets the access page", async (role) => {
    signIn(role);
    show();
    expect(await screen.findByText("You don't have access to Buying.")).toBeInTheDocument();
    expect(numbers()).toEqual([]);
  });

  it("a record link goes to the Buying route, not to the customer parcels", () => {
    expect(recordHref("incoming-shipments", "ish-seed-1")).toBe("/buying/shipments/view?id=ish-seed-1");
    expect(recordHref("shipments", "x")).toBe("/selling/shipments/view?id=x");
  });
});
