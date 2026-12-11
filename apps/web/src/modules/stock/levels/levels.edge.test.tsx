import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { transferRepo } from "../transfers/data";
import { levelRepo } from "./data";
import { LevelsList } from "./levels-list";
import { Replenishment } from "../replenishment/replenishment";
import { storeSales4w, suggestions } from "@enzi/domain/stock/levels";
import levelSeed from "@/src/data/seed/stock/levels.json";
import { ledgerRepo } from "../ledger/data";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { skuLabel } from "../styles/data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => resetAll());

const XS_BANDRA = "lvl-bandra-pace-tee-ember-xs"; // min 1, max 4
const minBox = () => screen.findByRole("spinbutton", { name: /Minimum for Pace Tee · Ember · XS at Mumbai Bandra store/ });
const maxBox = () => screen.getByRole("spinbutton", { name: /Maximum for Pace Tee · Ember · XS at Mumbai Bandra store/ });
const transferCount = async () => (await transferRepo.list({ pageSize: 10_000 })).items.length;

describe("LevelsList inline edit edges", () => {
  it.each([
    ["-1", "4", "The minimum cannot be below zero."],
    ["1.5", "4", "Use whole numbers."],
    ["1", "2.5", "Use whole numbers."],
    ["", "4", "Enter a minimum and a maximum."],
    ["1", "", "Enter a minimum and a maximum."],
    ["5", "4", "The maximum cannot be below the minimum."],
  ])("min %j / max %j is refused with %j and nothing is saved", async (min, max, msg) => {
    renderAs(<LevelsList />);
    fireEvent.change(await minBox(), { target: { value: min } });
    fireEvent.change(maxBox(), { target: { value: max } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(msg)).toBeInTheDocument();
    const saved = await levelRepo.get(XS_BANDRA);
    expect([saved?.min, saved?.max]).toEqual([1, 4]);
  });

  it("min = max saves", async () => {
    renderAs(<LevelsList />);
    fireEvent.change(await minBox(), { target: { value: "4" } });
    fireEvent.change(maxBox(), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await levelRepo.get(XS_BANDRA)).toMatchObject({ min: 4, max: 4 }));
  });

  it("min 0 saves", async () => {
    renderAs(<LevelsList />);
    fireEvent.change(await minBox(), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await levelRepo.get(XS_BANDRA)).toMatchObject({ min: 0, max: 4 }));
  });

  it("a refused value can be corrected, and the error clears on save", async () => {
    renderAs(<LevelsList />);
    fireEvent.change(await minBox(), { target: { value: "-3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The minimum cannot be below zero.")).toBeInTheDocument();
    fireEvent.change(await minBox(), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await levelRepo.get(XS_BANDRA))?.min).toBe(3));
    await waitFor(() => expect(screen.queryByText("The minimum cannot be below zero.")).not.toBeInTheDocument());
  });

  it("sourcing can edit levels", async () => {
    renderAs(<LevelsList />, "usr-aditi");
    expect(await minBox()).toBeInTheDocument();
    expect(screen.queryByText(/can view the levels but not change them/)).not.toBeInTheDocument();
  });

  it.each([
    ["auditor", "usr-anil"],
    ["store", "usr-priya"],
    ["warehouse", "usr-rajesh"],
    ["qc", "usr-meera"],
    ["finance", "usr-farah"],
  ])("%s sees levels read-only", async (_, user) => {
    renderAs(<LevelsList />, user);
    expect(await screen.findByText(/can view the levels but not change them/)).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });
});

describe("Replenishment edges", () => {
  const search = (text: string) => fireEvent.change(screen.getByRole("searchbox", { name: "Search the table" }), { target: { value: text } });
  const box = (sku: string, store: string) => screen.findByRole("checkbox", { name: `Select ${sku} for ${store}` });
  const qty = (sku: string, store: string) => screen.getByRole("spinbutton", { name: `Quantity for ${sku} at ${store}` });
  const L = "Pace Tee · Ember · L"; // warehouse 11 co-in: Khan 7, Indiranagar 4, Jubilee 0
  const KHAN = "Delhi Khan Market store";
  const INDIRA = "Bengaluru Indiranagar store";
  const JUBILEE = "Hyderabad Jubilee Hills store";

  it.each(["0", "-2", "2.5", "12", ""])("an edited qty of %j is refused and nothing is created", async (value) => {
    renderAs(<Replenishment />, "usr-rajesh");
    await screen.findByRole("searchbox", { name: "Search the table" });
    search(L);
    fireEvent.click(await box(L, KHAN));
    fireEvent.change(qty(L, KHAN), { target: { value } });
    const before = await transferCount();
    fireEvent.click(screen.getByRole("button", { name: "Create transfers" }));
    expect(await screen.findByText(/send between 1 and 11 pieces/)).toBeInTheDocument();
    expect(await transferCount()).toBe(before);
  });

  it("qty exactly the warehouse cap is accepted", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    await screen.findByRole("searchbox", { name: "Search the table" });
    search(L);
    fireEvent.click(await box(L, KHAN));
    fireEvent.change(qty(L, KHAN), { target: { value: "11" } });
    const before = await transferCount();
    fireEvent.click(screen.getByRole("button", { name: "Create transfers" }));
    await waitFor(async () => expect(await transferCount()).toBe(before + 1));
    const made = (await transferRepo.list({ pageSize: 10_000 })).items.slice(before);
    expect(made[0].lines).toEqual([{ skuId: "sku-pace-tee-ember-l", qty: 11 }]);
  });

  it("two stores for the same scarce SKU: a total above the warehouse stock is refused", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    await screen.findByRole("searchbox", { name: "Search the table" });
    search(L);
    fireEvent.click(await box(L, KHAN));
    fireEvent.click(await box(L, INDIRA));
    fireEvent.change(qty(L, KHAN), { target: { value: "8" } }); // 8 + 4 = 12 > 11
    const before = await transferCount();
    fireEvent.click(screen.getByRole("button", { name: "Create transfers" }));
    expect(await screen.findByText(`The warehouse has only 11 of ${L} to send across the stores.`)).toBeInTheDocument();
    expect(await transferCount()).toBe(before);
  });

  it("two stores whose total is exactly the warehouse stock are accepted", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    await screen.findByRole("searchbox", { name: "Search the table" });
    search(L);
    fireEvent.click(await box(L, KHAN));
    fireEvent.click(await box(L, INDIRA));
    const before = await transferCount();
    fireEvent.click(screen.getByRole("button", { name: "Create transfers" }));
    await waitFor(async () => expect(await transferCount()).toBe(before + 2));
  });

  it("a store whose share is 0 cannot be selected and has no qty field", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    await screen.findByRole("searchbox", { name: "Search the table" });
    search(L);
    expect(await box(L, JUBILEE)).toBeDisabled();
    expect(screen.queryByRole("spinbutton", { name: `Quantity for ${L} at ${JUBILEE}` })).not.toBeInTheDocument();
  });

  it("a co-sg-only SKU (Ember XXL) offers nothing, says the warehouse has none, and never suggests the fully allocated Ember XL", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12, 0) }); // the page's four-week window ends on the local today
    onTestFinished(() => void vi.useRealTimers());
    renderAs(<Replenishment />, "usr-rajesh");
    await screen.findByRole("searchbox", { name: "Search the table" });
    const XXL = "Pace Tee · Ember · XXL";
    search(XXL);
    const b = await box(XXL, KHAN);
    expect(b).toBeDisabled();
    const row = b.closest("tr")!;
    expect(within(row).getByText(/The warehouse has none/)).toBeInTheDocument();
    expect(within(row).queryByText(/Try instead: Pace Tee · Ember · XL /)).not.toBeInTheDocument();
    // The next candidate in the seed is the same size in another colour, with what is left after this list's allocations.
    // S3.4.3: the sales come from the seeded ledger (as the page computes them on 2026-12-11), not a stand-in file.
    const ledger = (await ledgerRepo.list({ pageSize: 10_000 })).items;
    const expected = suggestions(levelSeed as never, ledger, storeSales4w(ledger, "2026-12-11"), "loc-bhiwandi", "co-in").find((s) => s.skuId === "sku-pace-tee-ember-xxl")!.similar;
    if (expected) {
      expect(expected.skuId).not.toBe("sku-pace-tee-ember-xl");
      const label = skuLabel(expected.skuId, seedStyles as never);
      expect(within(row).getByText(`Try instead: ${label} (${expected.ready} ready at Bhiwandi warehouse).`)).toBeInTheDocument();
    } else expect(within(row).queryByText(/Try instead/)).not.toBeInTheDocument();
  });

  it("a SKU with no sendable stock and no similar item shows no 'Try instead'", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    await screen.findByRole("searchbox", { name: "Search the table" });
    search("Pulse Tank");
    const rows = (await screen.findAllByRole("checkbox", { name: /^Select Pulse Tank/ })).map((b) => b.closest("tr")!);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(within(r).getByRole("checkbox")).toBeDisabled();
      expect(within(r).queryByText(/Try instead/)).not.toBeInTheDocument();
    }
  });

  it("Create transfers is disabled with nothing selected", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    expect(await screen.findByRole("button", { name: "Create transfers" })).toBeDisabled();
  });

  it("a double-click creates one set of transfers", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    await screen.findByRole("searchbox", { name: "Search the table" });
    search(L);
    fireEvent.click(await box(L, KHAN));
    fireEvent.click(await box(L, INDIRA));
    const before = await transferCount();
    const btn = screen.getByRole("button", { name: "Create transfers" });
    await act(async () => {
      fireEvent.click(btn);
      fireEvent.click(btn);
    });
    await screen.findByRole("status");
    await new Promise((r) => setTimeout(r, 50));
    const made = (await transferRepo.list({ pageSize: 10_000 })).items.slice(before);
    expect(made).toHaveLength(2);
    expect(new Set(made.map((t) => t.number)).size).toBe(2);
  });

  it.each([
    ["founder", "usr-sujith"],
    ["sourcing", "usr-aditi"],
    ["warehouse", "usr-rajesh"],
    ["store", "usr-priya"],
  ])("%s can create transfers", async (_, user) => {
    renderAs(<Replenishment />, user);
    expect(await screen.findByRole("button", { name: "Create transfers" })).toBeInTheDocument();
    expect(screen.queryByText(/can view this but not ask for stock/)).not.toBeInTheDocument();
  });

  it.each([
    ["auditor", "usr-anil"],
    ["qc", "usr-meera"],
    ["finance", "usr-farah"],
    ["designer", "usr-kabir"],
  ])("%s cannot create transfers and has no checkboxes or qty fields", async (_, user) => {
    renderAs(<Replenishment />, user);
    expect(await screen.findByText(/can view this but not ask for stock/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create transfers" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
  });
});
