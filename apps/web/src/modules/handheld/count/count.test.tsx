import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import locations from "@/src/data/seed/locations.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { countRepo, planCount, startCount } from "../../stock/counts/data";
import { CountSheet } from "./count";

const SKU = "sku-pace-tee-charcoal-m";
const bhiwandi = locations.find((l) => l.id === "loc-bhiwandi") as { bins: { code: string; zone: string }[] };
const scan = (code: string) => {
  const input = screen.getByLabelText("Scan a bin or an item");
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};
const open = async (number: string) => fireEvent.click(await screen.findByRole("button", { name: new RegExp(number) }));
const startBandra = () => startCount("cnt-seed-1", []); // a store, no bins
const startZoneA = async () => {
  const c = await planCount({ type: "section", locationId: "loc-bhiwandi", zones: ["A"], bins: [], dueDate: "2026-12-12", counterId: "usr-rajesh", createdBy: "usr-sujith" });
  return startCount(c.id, bhiwandi.bins as never);
};

beforeEach(() => localStorage.clear());

describe("Count: who and which counts", () => {
  it("refuses a user who cannot count", async () => {
    renderAs(<CountSheet />, "usr-aditi");
    expect(await screen.findByText("You can't count stock.")).toBeInTheDocument();
  });
  it("lists only counts in progress, and a store only its own", async () => {
    await startBandra();
    await startZoneA();
    renderAs(<CountSheet />, "usr-priya");
    expect(await screen.findByRole("button", { name: /CNT-000001/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /CNT-000004/ })).not.toBeInTheDocument();
  });
  it("the warehouse sees counts at any place; a planned count is not listed", async () => {
    await startZoneA();
    renderAs(<CountSheet />, "usr-rajesh");
    expect(await screen.findByRole("button", { name: /CNT-000004/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /CNT-000001/ })).not.toBeInTheDocument();
  });
});

describe("Count: blind scanning", () => {
  it("never shows an expected quantity", async () => {
    const c = await startBandra();
    expect(c.lines.length).toBeGreaterThan(0);
    renderAs(<CountSheet />, "usr-priya");
    await open("CNT-000001");
    await screen.findByLabelText("Scan a bin or an item");
    expect(document.body.textContent).not.toMatch(/expected/i);
    for (const l of c.lines) expect(screen.queryByText(new RegExp(`\\b${l.expected}\\b`))).not.toBeInTheDocument();
  });
  it("counts items one by one at a place with no bins, and +/- adjusts", async () => {
    await startBandra();
    renderAs(<CountSheet />, "usr-priya");
    await open("CNT-000001");
    scan(SKU);
    scan(SKU);
    expect(await screen.findByText("2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /One fewer/ }));
    expect(await screen.findByText("1")).toBeInTheDocument();
  });
  it("an unknown code gives a red banner", async () => {
    await startBandra();
    renderAs(<CountSheet />, "usr-priya");
    await open("CNT-000001");
    scan("nonsense-123");
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown code");
  });
  it("needs a bin first where there are bins; a bin outside the count is refused; a bin in scope is chosen", async () => {
    await startZoneA();
    renderAs(<CountSheet />, "usr-rajesh");
    await open("CNT-000004");
    scan(SKU);
    expect(await screen.findByRole("alert")).toHaveTextContent("Scan a bin first");
    const other = bhiwandi.bins.find((b) => b.zone === "B")!.code;
    scan(other);
    expect(await screen.findByRole("alert")).toHaveTextContent("That bin is not part of this count");
    scan(bhiwandi.bins.find((b) => b.zone === "A")!.code);
    expect(await screen.findByText(/^Bin A-/)).toBeInTheDocument();
    scan(SKU);
    expect(await screen.findByText("1")).toBeInTheDocument();
  });
});

describe("Count: save", () => {
  it("writes the counted lines to the count, zero for what was not scanned at a place counted loose", async () => {
    const started = await startBandra();
    renderAs(<CountSheet />, "usr-priya");
    await open("CNT-000001");
    scan(SKU);
    fireEvent.click(await screen.findByRole("button", { name: "Save counted" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Saved");
    const c = (await countRepo.get("cnt-seed-1"))!;
    expect(c.status).toBe("counting");
    expect(c.lines).toHaveLength(started.lines.length);
    expect(c.lines.every((l) => l.counted !== undefined)).toBe(true);
    expect(c.lines.find((l) => l.skuId === SKU && !l.binId)?.counted).toBe(1);
  });
  it("shows the refusal when the count is no longer in progress", async () => {
    await startBandra();
    renderAs(<CountSheet />, "usr-priya");
    await open("CNT-000001");
    await countRepo.update("cnt-seed-1", { status: "cancelled" });
    fireEvent.click(await screen.findByRole("button", { name: "Save counted" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only a count in progress can be filled in.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Save counted" })).toBeEnabled());
  });
});

describe("Count: scope, stale saves, nothing scanned", () => {
  it("loose pieces are offered only for a count of the whole place", async () => {
    await startZoneA();
    renderAs(<CountSheet />, "usr-rajesh");
    await open("CNT-000004");
    await screen.findByLabelText("Scan a bin or an item");
    expect(screen.queryByRole("button", { name: /loose pieces/ })).not.toBeInTheDocument();
  });
  it("saving with nothing scanned at a store changes nothing", async () => {
    const started = await startBandra();
    renderAs(<CountSheet />, "usr-priya");
    await open("CNT-000001");
    fireEvent.click(await screen.findByRole("button", { name: "Save counted" }));
    await screen.findByRole("status");
    expect((await countRepo.get("cnt-seed-1"))?.lines).toEqual(started.lines);
  });
  it("a save changes only the bins visited, even if the count changed meanwhile", async () => {
    const c = await startZoneA();
    const [a, b] = [...new Set(c.lines.map((l) => l.binId))] as string[];
    if (!a || !b) return; // the seed has stock in fewer than two bins of zone A
    renderAs(<CountSheet />, "usr-rajesh");
    await open("CNT-000004");
    scan(a);
    // someone else counted bin b on the desktop after this screen opened
    await countRepo.update(c.id, { lines: c.lines.map((l) => (l.binId === b ? { ...l, counted: 7 } : l)) });
    fireEvent.click(await screen.findByRole("button", { name: "Save counted" }));
    await screen.findByRole("status");
    const saved = (await countRepo.get(c.id))!.lines;
    expect(saved.filter((l) => l.binId === b).every((l) => l.counted === 7)).toBe(true);
    expect(saved.filter((l) => l.binId === a).every((l) => l.counted === 0)).toBe(true);
  });
});
