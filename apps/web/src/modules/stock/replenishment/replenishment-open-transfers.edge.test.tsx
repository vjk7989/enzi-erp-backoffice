// E31.4 edge cases on the screen: open transfers lower the list, and Create checks fresh stock and transfers.
import { balances, type NewMovement } from "@enzi/domain/stock/ledger";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../ledger/data";
import { transferRepo } from "../transfers/data";
import { Replenishment } from "./replenishment";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => resetAll());

// Seed: the warehouse has 6 of Ember XS and only Jubilee is low (0 ready, minimum 1, maximum 4).
const XS = "Pace Tee · Ember · XS";
const XS_ID = "sku-pace-tee-ember-xs";
// Seed: the warehouse has 11 of Ember L; Khan is offered 7 and Indiranagar 4.
const L = "Pace Tee · Ember · L";
const KHAN = "Delhi Khan Market store";
const INDIRA = "Bengaluru Indiranagar store";
const JUBILEE = "Hyderabad Jubilee Hills store";
const CHANGED = "Stock or transfers changed. Check the list again.";

const open = async (sku: string) => {
  const view = renderAs(<Replenishment />, "usr-rajesh");
  fireEvent.change(await screen.findByRole("searchbox", { name: "Search the table" }), { target: { value: sku } });
  return view;
};
const box = (sku: string, store: string) => screen.getByRole("checkbox", { name: `Select ${sku} for ${store}` });
const noBox = (sku: string, store: string) => expect(screen.queryByRole("checkbox", { name: `Select ${sku} for ${store}` })).not.toBeInTheDocument();
const cells = (sku: string, store: string) => within(box(sku, store).closest("tr")!).getAllByRole("cell"); // 3 Need, 4 Warehouse has, 6 Why
const create = () => fireEvent.click(screen.getByRole("button", { name: "Create transfers" }));
const all = async () => (await transferRepo.list({ pageSize: 10_000 })).items;
const ask = (skuId: string, qty: number, toLocationId: string, number = "TR-000900") =>
  transferRepo.create({ number, fromLocationId: "loc-bhiwandi", toLocationId, ownerId: "co-in", lines: [{ skuId, qty }], status: "requested", requestedBy: "usr-x", requestedAt: "2026-12-11T00:00:00.000Z", history: [] });

describe("E31.4 replenishment screen", () => {
  it("an open request lowers the need, the Warehouse has column and the quantity limit, and is named in Why", async () => {
    await ask(XS_ID, 3, "loc-store-jubilee");
    await open(XS);
    const c = cells(XS, JUBILEE);
    expect([c[3].textContent, c[4].textContent]).toEqual(["1", "3"]);
    expect(c[6]).toHaveTextContent("0 ready and 3 already asked for, minimum 1, maximum 4.");
    const qty = () => screen.getByRole("spinbutton", { name: `Quantity for ${XS} at ${JUBILEE}` });
    expect(qty()).toHaveAttribute("max", "3");
    fireEvent.click(box(XS, JUBILEE));
    fireEvent.change(qty(), { target: { value: "4" } });
    create();
    expect(await screen.findByText(/send between 1 and 3 pieces/)).toBeInTheDocument();
  });

  it("after Create the row goes at once, stays away after a reload, and the other store sees only what is left", async () => {
    const view = await open(L);
    fireEvent.click(box(L, KHAN));
    create();
    await screen.findByRole("status");
    await waitFor(() => noBox(L, KHAN));
    expect(cells(L, INDIRA)[4]).toHaveTextContent(/^4$/);
    view.unmount();
    await open(L);
    noBox(L, KHAN);
    expect(cells(L, INDIRA)[4]).toHaveTextContent(/^4$/);
  });

  it("a request made after the list was drawn stops Create, the list refreshes, and a second Create sends the new quantity", async () => {
    await open(XS);
    fireEvent.click(box(XS, JUBILEE));
    await ask(XS_ID, 1, "loc-store-jubilee");
    const before = (await all()).length;
    create();
    expect(await screen.findByText(CHANGED)).toBeInTheDocument();
    expect(await all()).toHaveLength(before);
    await waitFor(() => expect(cells(XS, JUBILEE)[3]).toHaveTextContent(/^3$/));
    create();
    await screen.findByRole("status");
    expect((await all()).slice(before).map((t) => [t.number, t.lines])).toEqual([["TR-000901", [{ skuId: XS_ID, qty: 3 }]]]);
    expect(screen.queryByText(CHANGED)).not.toBeInTheDocument();
  });

  it.each([
    ["the warehouse lost pieces but can still send the need", "loc-bhiwandi", -1],
    ["the store is no longer below its minimum", "loc-store-jubilee", 1],
  ])("stock changed after the list was drawn stops Create: %s", async (_name, locationId, qty) => {
    await open(XS);
    fireEvent.click(box(XS, JUBILEE));
    const move: NewMovement = { skuId: XS_ID, locationId, state: "ready", ownerId: "co-in", qty, kind: "adjustment", reason: "count", at: "2026-12-11T00:00:00.000Z", by: "Edge" };
    const bin = balances((await ledgerRepo.list({ pageSize: 100_000 })).items, { skuId: XS_ID, locationId, state: "ready", ownerId: "co-in" }).find((b) => b.qty > 0)?.binId;
    await ledgerRepo.append([{ ...move, ...(bin ? { binId: bin } : {}) }]);
    const before = (await all()).length;
    create();
    expect(await screen.findByText(CHANGED)).toBeInTheDocument();
    expect(await all()).toHaveLength(before);
  });

  it("a change to a line that was not chosen does not stop Create", async () => {
    await open(XS);
    fireEvent.click(box(XS, JUBILEE));
    await ask("sku-pace-tee-ember-l", 2, "loc-store-khan");
    const before = (await all()).length;
    create();
    await screen.findByRole("status");
    expect((await all()).slice(before).map((t) => t.lines)).toEqual([[{ skuId: XS_ID, qty: 4 }]]);
  });
});
