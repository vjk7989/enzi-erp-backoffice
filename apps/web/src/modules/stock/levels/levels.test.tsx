import { StockLevelSchema, storeSales4w, suggestions } from "@enzi/domain/stock/levels";
import { MovementSchema } from "@enzi/domain/stock/ledger";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import levelSeed from "@/src/data/seed/stock/levels.json";
import movementSeed from "@/src/data/seed/stock/movements.json";
import transferMovements from "@/src/data/seed/stock/transfer-movements.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { transferRepo } from "../transfers/data";
import { sizeGrid, styleColours, levelMin, lowFlag } from "../overview/views";
import { ledgerRepo } from "../ledger/data";
import { levelRepo } from "./data";
import { LevelsList } from "./levels-list";
import { Replenishment } from "../replenishment/replenishment";
import seedStyles from "@/src/data/seed/stock/styles.json";
import type { Style } from "@enzi/domain/product/style";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };

beforeEach(() => resetAll());

describe("levels seed", () => {
  it("is valid, unique per SKU and store, and covers the four stores", () => {
    const rows = levelSeed.map((l) => StockLevelSchema.parse({ ...l, ...stamp }));
    expect(new Set(rows.map((l) => `${l.skuId}|${l.locationId}`)).size).toBe(rows.length);
    expect(new Set(rows.map((l) => l.locationId)).size).toBe(4);
  });
  it("shows below-min cases including Hyderabad out", async () => {
    const ledger = [...movementSeed, ...transferMovements].map((m) => MovementSchema.parse({ ...m, ...stamp }));
    const { onHand } = await import("@enzi/domain/stock/ledger");
    const out = levelSeed.filter((l) => l.locationId === "loc-store-jubilee" && onHand(ledger, { skuId: l.skuId, locationId: l.locationId, state: "ready" }) === 0);
    expect(out.length).toBeGreaterThan(0);
  });
});

describe("running low", () => {
  const styles = seedStyles as unknown as Style[];
  const row = styleColours(styles)[0];
  const sku = row.skus[1].id;
  it("levelMin is the minimum at the places shown, undefined without a level", () => {
    const lv = [{ id: "l", skuId: sku, locationId: "loc-a", min: 3, max: 9, ...stamp }];
    expect(levelMin(lv, sku, ["loc-a", "loc-w"])).toBe(3);
    expect(levelMin(lv, sku, ["loc-w"])).toBeUndefined();
  });
  it("with a level: below min is low, at min is ok, 0 is out; without: RUNNING_LOW still applies (15 is low, 16 ok)", () => {
    expect([lowFlag(0, 3), lowFlag(2, 3), lowFlag(3, 3)]).toEqual(["out", "low", "ok"]);
    expect([lowFlag(15, undefined), lowFlag(16, undefined)]).toEqual(["low", "ok"]);
  });
  it("sizeGrid flags against the level, and against RUNNING_LOW when none is given", () => {
    const rows = [{ skuId: sku, locationId: "loc-a", state: "ready" as const, ownerId: "co-in", qty: 3, negative: false }];
    const lv = [{ id: "l", skuId: sku, locationId: "loc-a", min: 3, max: 9, ...stamp }];
    expect(sizeGrid(rows, row, ["loc-a"], lv)[1].flag).toBe("ok");
    expect(sizeGrid(rows, row, ["loc-a"])[1].flag).toBe("low");
  });
});

describe("LevelsList", () => {
  it("lets head office edit min and max, refusing bad values", async () => {
    renderAs(<LevelsList />); // founder
    const input = await screen.findByRole("spinbutton", { name: /Minimum for Pace Tee · Ember · XS at Mumbai Bandra store/ });
    fireEvent.change(input, { target: { value: "9" } }); // above max 4
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The maximum cannot be below the minimum.")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("spinbutton", { name: /Minimum for Pace Tee · Ember · XS at Mumbai Bandra store/ }), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await levelRepo.get("lvl-bandra-pace-tee-ember-xs"))?.min).toBe(2));
  });
  it("is read-only for a store manager", async () => {
    renderAs(<LevelsList />, "usr-priya");
    expect((await screen.findAllByText("Below min")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(screen.getByText(/can view the levels but not change them/)).toBeInTheDocument();
  });
  it("filters by store", async () => {
    renderAs(<LevelsList />);
    fireEvent.click(await screen.findByRole("radio", { name: "Hyderabad Jubilee Hills store" }));
    await waitFor(() => expect(screen.getByText(/of 272 levels/)).toBeInTheDocument());
    expect(screen.queryByRole("cell", { name: "Mumbai Bandra store" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("cell", { name: "Hyderabad Jubilee Hills store" }).length).toBeGreaterThan(0);
  });
});

describe("Replenishment", () => {
  it("creates one requested transfer per store from the chosen lines", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    const pick = async (store: string, nth = 0) => {
      const box = (await screen.findAllByRole("checkbox", { name: new RegExp(`for ${store}$`) })).filter((b) => !(b as HTMLInputElement).disabled)[nth];
      fireEvent.click(box);
    };
    await pick("Mumbai Bandra store");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the table" }), { target: { value: "Delhi" } });
    await pick("Delhi Khan Market store");
    const before = (await transferRepo.list({ pageSize: 1000 })).items.length;
    fireEvent.click(screen.getByRole("button", { name: "Create transfers" }));
    await waitFor(async () => expect((await transferRepo.list({ pageSize: 1000 })).items.length).toBe(before + 2));
    const made = (await transferRepo.list({ pageSize: 1000 })).items.slice(before);
    expect(made.map((t) => t.status)).toEqual(["requested", "requested"]);
    expect(new Set(made.map((t) => t.toLocationId)).size).toBe(2);
    expect(made.map((t) => t.lines.length).sort()).toEqual([1, 1]);
    expect(made.every((t) => t.lines.every((l) => l.qty > 0))).toBe(true);
    expect(made.every((t) => t.fromLocationId === "loc-bhiwandi")).toBe(true);
    const status = await screen.findByRole("status");
    expect(within(status).getAllByRole("link")).toHaveLength(2);
  });
  it("a double click on Create transfers makes one set of transfers", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    fireEvent.click((await screen.findAllByRole("checkbox")).find((b) => !(b as HTMLInputElement).disabled)!);
    const before = (await transferRepo.list({ pageSize: 1000 })).items.length;
    const btn = screen.getByRole("button", { name: "Create transfers" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await screen.findByRole("status");
    expect((await transferRepo.list({ pageSize: 1000 })).items).toHaveLength(before + 1);
  });
  it("refuses a quantity above what the warehouse can send", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    fireEvent.click((await screen.findAllByRole("checkbox")).find((b) => !(b as HTMLInputElement).disabled)!);
    fireEvent.change(screen.getAllByRole("spinbutton")[0], { target: { value: "9999" } });
    fireEvent.click(screen.getByRole("button", { name: "Create transfers" }));
    expect(await screen.findByText(/send between 1 and/)).toBeInTheDocument();
  });
  it("stops when transfers changed after the list was drawn", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    fireEvent.click((await screen.findAllByRole("checkbox")).find((b) => !(b as HTMLInputElement).disabled)!);
    fireEvent.click(screen.getByRole("button", { name: "Create transfers" }));
    await screen.findByRole("status");
    const made = (await transferRepo.list({ pageSize: 1000 })).items.at(-1)!;
    fireEvent.click(screen.getAllByRole("checkbox").find((b) => !(b as HTMLInputElement).disabled)!);
    // Someone else asks for the same pieces while this list is open.
    const before = (await transferRepo.list({ pageSize: 1000 })).items;
    const rows = suggestions(
      (await levelRepo.list({ pageSize: 10_000 })).items,
      (await ledgerRepo.list({ pageSize: 100_000 })).items,
      storeSales4w((await ledgerRepo.list({ pageSize: 100_000 })).items, "2026-12-11"),
      made.fromLocationId,
      made.ownerId,
      before,
    );
    const { id, createdAt, updatedAt, ...copy } = made;
    for (const r of rows.filter((x) => x.qty > 0)) await transferRepo.create({ ...copy, toLocationId: r.locationId, lines: [{ skuId: r.skuId, qty: r.qty }] });
    const count = (await transferRepo.list({ pageSize: 1000 })).items.length;
    fireEvent.click(screen.getByRole("button", { name: "Create transfers" }));
    expect(await screen.findByText("Stock or transfers changed. Check the list again.")).toBeInTheDocument();
    expect((await transferRepo.list({ pageSize: 1000 })).items).toHaveLength(count);
  });
  it("is read-only for an auditor", async () => {
    renderAs(<Replenishment />, "usr-anil");
    expect(await screen.findByText(/can view this but not ask for stock/)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create transfers" })).not.toBeInTheDocument();
  });
});

describe("Replenishment ranking from the ledger", () => {
  const SKU = "sku-shift-hoodie-ember-xxl";
  const rank = async () => {
    const [levels, moves] = await Promise.all([levelRepo.list({ pageSize: 10_000 }), ledgerRepo.list({ pageSize: 10_000 })]);
    const out = suggestions(levels.items, moves.items, storeSales4w(moves.items, "2026-12-11"), "loc-bhiwandi", "co-in").filter((s) => s.skuId === SKU);
    return Object.fromEntries(out.map((s) => [s.locationId, s.qty]));
  };
  it("serves the store with the most till sales first, and a new sale moves another store up at once", async () => {
    expect(await rank()).toEqual({ "loc-store-bandra": 2, "loc-store-khan": 0, "loc-store-indira": 0, "loc-store-jubilee": 0 });
    const place = { skuId: SKU, locationId: "loc-store-khan", state: "ready" as const, ownerId: "co-in", at: "2026-12-11T12:00:00.000Z", by: "Test" };
    await ledgerRepo.append([
      { ...place, qty: 40, kind: "opening" },
      { ...place, qty: -40, kind: "sale", refType: "pos-sale", refId: "T-1" },
    ]);
    expect(await rank()).toEqual({ "loc-store-bandra": 0, "loc-store-khan": 2, "loc-store-indira": 0, "loc-store-jubilee": 0 });
  });
});
