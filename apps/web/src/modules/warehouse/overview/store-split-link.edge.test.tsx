// E28.3 edges: the "Split a receipt to stores" header link on Warehouse › Overview — roles, href, element, name,
// loading vs loaded, and the six tiles left as they were. Numbers are faked; the overview has no error state.
import { screen } from "@testing-library/react";
import { AppProviders } from "@/src/data/providers";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import type { useWarehouseOverview } from "./data";
import { WarehouseOverview } from "./overview";

type Result = ReturnType<typeof useWarehouseOverview>;
type Numbers = Extract<Result, { loading: false }>["numbers"];
const fake = vi.hoisted(() => ({ value: { loading: true } as unknown }));
vi.mock("./data", async (orig) => ({ ...(await orig<typeof import("./data")>()), useWarehouseOverview: () => fake.value }));

const NAME = "Split a receipt to stores";
const HREF = "/warehouse/store-split";
const numbers: Numbers = {
  toPutAway: 3,
  transfersToPick: 2,
  openBatches: 1,
  nextDispatch: { day: "Tue", date: "2026-12-22" },
  onlineToPick: 4,
  packedNotManifested: 1,
  openManifestsByCourier: [],
  binBreaches: 0,
  arrivalsWaiting: 1,
  documentsMissing: 0,
};
const LOADING = { loading: true };
const LOADED = { loading: false, warehouseId: "loc-bhiwandi", numbers };
const TILE_HREFS = [
  "/warehouse/putaway",
  "/warehouse/transfer-batches",
  "/warehouse/order-picks",
  "/warehouse/manifests",
  "/stock/locations/view?id=loc-bhiwandi",
  "/warehouse/arrivals",
];

const ALLOWED: [string, string][] = [
  ["founder", "usr-sujith"],
  ["sourcing", "usr-aditi"],
  ["qc", "usr-meera"],
  ["warehouse", "usr-rajesh"],
  ["auditor", "usr-anil"],
];
const REFUSED: [string, string][] = [
  ["store", "usr-priya"],
  ["finance", "usr-farah"],
  ["designer", "usr-kabir"],
  ["support", "usr-neha"],
];

beforeEach(() => {
  localStorage.clear();
  fake.value = LOADING;
});

describe("E28.3 AC1: who sees the link", () => {
  it.each(ALLOWED)("%s sees it while loading, with the exact href", (_role, user) => {
    fake.value = LOADING;
    renderAs(<WarehouseOverview />, user);
    expect(screen.getByRole("link", { name: NAME })).toHaveAttribute("href", HREF);
    expect(document.querySelector("[aria-busy]")).not.toBeNull();
  });

  it.each(ALLOWED)("%s sees it once loaded, with the exact href", (_role, user) => {
    fake.value = LOADED;
    renderAs(<WarehouseOverview />, user);
    expect(screen.getByRole("link", { name: NAME })).toHaveAttribute("href", HREF);
    expect(screen.getByText("To put away")).toBeInTheDocument();
  });

  it.each(REFUSED)("%s gets AccessDenied and no link, loading or loaded", (_role, user) => {
    for (const state of [LOADING, LOADED]) {
      fake.value = state;
      const { unmount } = renderAs(<WarehouseOverview />, user);
      expect(screen.getByText("You don't have access to Warehouse.")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: NAME })).not.toBeInTheDocument();
      expect(screen.queryByText(NAME)).not.toBeInTheDocument();
      unmount();
    }
  });
});

describe("E28.3 §4.3: the link element", () => {
  it("is a real anchor, not a button, and there is no button with that name", () => {
    fake.value = LOADED;
    renderAs(<WarehouseOverview />, "usr-rajesh");
    const link = screen.getByRole("link", { name: NAME });
    expect(link.tagName).toBe("A");
    expect(link.closest("button")).toBeNull();
    expect(link.querySelector("button")).toBeNull();
    expect(screen.queryByRole("button", { name: NAME })).not.toBeInTheDocument();
  });

  it("its accessible name is exact and appears once, not a near-match", () => {
    fake.value = LOADED;
    renderAs(<WarehouseOverview />, "usr-sujith");
    expect(screen.getAllByRole("link", { name: NAME })).toHaveLength(1);
    expect(screen.getByRole("link", { name: NAME })).toHaveAccessibleName(NAME);
    expect(screen.getAllByRole("link", { name: /split/i })).toHaveLength(1);
    expect(screen.getAllByRole("link").filter((a) => a.getAttribute("href") === HREF)).toHaveLength(1);
  });

  it("stays a single link when the data goes from loading to loaded", () => {
    fake.value = LOADING;
    const { rerender } = renderAs(<WarehouseOverview />, "usr-meera");
    expect(screen.getAllByRole("link", { name: NAME })).toHaveLength(1);
    fake.value = LOADED;
    rerender(<AppProviders><WarehouseOverview /></AppProviders>);
    expect(screen.getByText("To put away")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: NAME })).toHaveLength(1);
    expect(screen.getByRole("link", { name: NAME })).toHaveAttribute("href", HREF);
  });
});

describe("E28.3 AC1: the six KPI tiles are unchanged", () => {
  it("the link comes first, then exactly the six tiles in their order", () => {
    fake.value = LOADED;
    renderAs(<WarehouseOverview />, "usr-rajesh");
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([HREF, "/warehouse/transfer-docs", ...TILE_HREFS]);
  });

  it("while loading, the link is the only link and no tile shows", () => {
    fake.value = LOADING;
    renderAs(<WarehouseOverview />, "usr-rajesh");
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([HREF, "/warehouse/transfer-docs"]);
    expect(screen.queryByText("To put away")).not.toBeInTheDocument();
  });
});
