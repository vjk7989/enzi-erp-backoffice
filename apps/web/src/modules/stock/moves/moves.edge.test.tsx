import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import locations from "@/src/data/seed/locations.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../ledger/data";
import { MoveForm } from "./move-form";
import { MovesList, postedMoves } from "./moves-list";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});

const BH = "loc-bhiwandi";
const BA = "loc-store-bandra";
const SKU = "sku-flex-jogger-charcoal-m";
const ledger = async () => (await ledgerRepo.list({ pageSize: 100000 })).items;
const open = async (label: string) => fireEvent.keyDown(await screen.findByRole("combobox", { name: label }), { key: "Enter" });
const pick = async (label: string, option: RegExp | string) => {
  await open(label);
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const AT = "2026-12-01T09:00:00.000Z";

/** Gives the Bandra store two bins and puts 2 ready + 3 held pieces in bin BACK-01. */
const bandraWithBins = async () => {
  const locs = locations.map((l) => (l.id === BA ? { ...l, bins: [{ code: "BACK-01", zone: "BACK" }, { code: "FLOOR-01", zone: "FLOOR" }] } : l));
  localStorage.setItem("enzi:v2:locations", JSON.stringify(locs.map((l) => ({ ...l, createdAt: AT, updatedAt: AT }))));
  await ledgerRepo.append([
    { at: AT, skuId: SKU, locationId: BA, binId: "BACK-01", state: "ready", ownerId: "co-in", qty: 2, kind: "opening", by: "Seed", refId: "op-e" },
    { at: AT, skuId: SKU, locationId: BA, binId: "BACK-01", state: "held", ownerId: "co-in", qty: 3, kind: "opening", by: "Seed", refId: "op-e" },
  ]);
};

describe("MoveForm edges", () => {
  it("the To bin offers only the chosen place's bins, never a bin of another place", async () => {
    await bandraWithBins();
    renderAs(<MoveForm />, "usr-rajesh");
    await pick("Place", "Bhiwandi warehouse");
    await open("To bin");
    const offered = (await screen.findAllByRole("option")).map((o) => o.textContent);
    const own = locations.find((l) => l.id === BH)!.bins!.map((b) => b.code);
    expect(offered).toEqual(own);
    expect(offered).not.toContain("BACK-01");
  });

  it("a move that empties a bin shows 'N before, 0 after' and leaves the bin with nothing", async () => {
    renderAs(<MoveForm />, "usr-rajesh");
    await pick("Place", "Bhiwandi warehouse");
    await pick("From bin", "A-01-01");
    await pick("To bin", "A-01-04");
    await pick("Stock in the from bin", /Flex Jogger · Charcoal · M/);
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "12" } });
    expect(await screen.findByText(/A-01-01: 12 before, 0 after · A-01-04: 0 before, 12 after/)).toBeInTheDocument();
    const total = onHand(await ledger(), { skuId: SKU, locationId: BH });
    fireEvent.click(screen.getByRole("button", { name: "Move the stock" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/moves"));
    const mv = await ledger();
    expect(onHand(mv, { skuId: SKU, locationId: BH, binId: "A-01-01" })).toBe(0);
    expect(onHand(mv, { skuId: SKU, locationId: BH, binId: "A-01-04", state: "ready" })).toBe(12);
    expect(onHand(mv, { skuId: SKU, locationId: BH })).toBe(total);
  });

  it("a store user sees only their own place in the form", async () => {
    await bandraWithBins();
    renderAs(<MoveForm />, "usr-priya");
    await open("Place");
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Mumbai Bandra store"]);
  });

  it("a store user is not offered held stock to move, only the ready pieces", async () => {
    await bandraWithBins();
    renderAs(<MoveForm />, "usr-priya");
    await pick("Place", "Mumbai Bandra store");
    await pick("From bin", "BACK-01");
    await open("Stock in the from bin");
    const offered = (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
    expect(offered).toHaveLength(1);
    expect(offered[0]).toMatch(/ready \(2\)/);
    expect(offered.some((o) => /held/.test(o))).toBe(false);
  });

  it("the warehouse is offered held stock in the same kind of bin", async () => {
    await bandraWithBins();
    renderAs(<MoveForm />, "usr-rajesh");
    await pick("Place", "Mumbai Bandra store");
    await pick("From bin", "BACK-01");
    await open("Stock in the from bin");
    const offered = (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
    expect(offered.some((o) => /held \(3\)/.test(o))).toBe(true);
  });

  it("submitting with no bins chosen writes nothing and says so", async () => {
    renderAs(<MoveForm />, "usr-rajesh");
    await pick("Place", "Bhiwandi warehouse");
    const before = (await ledger()).length;
    fireEvent.click(screen.getByRole("button", { name: "Move the stock" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose both bins.");
    expect((await ledger()).length).toBe(before);
  });

  it("the auditor and designer get the read-only state", async () => {
    const a = renderAs(<MoveForm />, "usr-anil");
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    a.unmount();
    renderAs(<MoveForm />, "usr-kabir");
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
  });
});

describe("MovesList edges", () => {
  it("lists each seeded move once, from and to bins paired by refId, newest first", async () => {
    const rows = postedMoves(await ledger());
    expect(rows.every((r) => r.fromBin !== r.toBin)).toBe(true);
    expect([...rows].sort((a, b) => b.at.localeCompare(a.at))).toEqual(rows);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });

  it("transfer movements are not listed as moves", async () => {
    const mv = await ledger();
    const keys = new Set(postedMoves(mv).map((r) => r.key));
    for (const m of mv.filter((x) => x.refType === "transfer")) expect(keys.has(m.id)).toBe(false);
  });

  it("an empty ledger shows the empty text", async () => {
    localStorage.setItem("enzi:v1:stock-movements", "[]");
    renderAs(<MovesList />, "usr-rajesh");
    expect(await screen.findByText("No stock has been moved between bins yet.")).toBeInTheDocument();
  });

  it("the auditor and designer get no New move button", async () => {
    for (const u of ["usr-anil", "usr-kabir"]) {
      const r = renderAs(<MovesList />, u);
      await screen.findByRole("heading", { level: 1, name: "Moves within a place" });
      expect(screen.queryByRole("link", { name: "New move" }), u).not.toBeInTheDocument();
      r.unmount();
    }
  });

  it("a store user sees only moves at their own place", async () => {
    renderAs(<MovesList />, "usr-priya");
    await screen.findByRole("heading", { level: 1, name: "Moves within a place" });
    // every seeded move is at the Bhiwandi warehouse, so Priya (Bandra) sees none of them
    expect(await screen.findByText("No stock has been moved between bins yet.")).toBeInTheDocument();
  });
});
