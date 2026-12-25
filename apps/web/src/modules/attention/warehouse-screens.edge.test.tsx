import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { NeedsAttention } from "./needs-attention";
import { TodayScreen } from "./today";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/today" }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 10, 14, 0));
});
afterEach(() => vi.useRealTimers());

const storeKey = (name: string) => `enzi:v${name === "purchase-orders" || name === "suppliers" ? 2 : 1}:${name}`;
const put = (name: string, rows: unknown[]) => localStorage.setItem(storeKey(name), JSON.stringify(rows));

/** Every attention source empty (Making and Money too: no suppliers means no unverified bank change), then one pick short, one waiting putaway and one arrival with documents missing. */
const warehouseOnly = () => {
  for (const name of ["purchase-orders", "quote-requests", "samples", "requisitions", "contracts", "receipts", "money-landed-costs", "supplier-invoices", "returns", "stock-counts", "transfers", "stock-movements", "stock-levels", "sales-orders", "shipments", "reviews", "till-sessions", "arrivals", "pick-shorts", "tech-packs", "production-orders", "inspections", "suppliers", "money-payment-runs", "money-settlements"]) put(name, []);
  const t = "2026-12-01T00:00:00.000Z";
  put("pick-shorts", [{ id: "psh-1", at: new Date(2026, 11, 9, 11, 0).toISOString(), by: "Rajesh", locationId: "loc-bhiwandi", binId: "A-01-01", skuId: "sku-x", qty: 2, reason: "Not in bin", refType: "shipment", refId: "shp-1", createdAt: t, updatedAt: t }]);
  put("stock-movements", [{ id: "mv-1", at: new Date(2026, 11, 7, 10, 0).toISOString(), skuId: "sku-x", locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty: 4, kind: "receipt", by: "Seed", createdAt: t, updatedAt: t }]);
  put("arrivals", [{ id: "arr-1", number: "ARR-000001", poId: "po-none", arrivedAt: "2026-12-09", vehicleNo: "MH04", carrier: "VRL", lrAwbNo: "VRL-1", cartons: 3, documents: { commercialInvoice: true, packingList: true, transportDocument: true, certificateOfOrigin: false, billOfEntry: true, insurance: true, inspectionCertificate: true }, createdAt: t, updatedAt: t }]);
};

const choose = async (label: string, option: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

describe("Needs attention shows the warehouse kinds", () => {
  it("each kind has its label in the What filter and filters to its own rows", async () => {
    warehouseOnly();
    render(<NeedsAttention />, { wrapper: AppProviders });
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(3));
    for (const [label, href] of [["Pick shorts to count", "/stock/counts"], ["Waiting for a bin", "/warehouse/putaway"], ["Arrival documents missing", "/warehouse/arrivals/view?id=arr-1"]] as const) {
      await choose("What", label);
      await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(1));
      expect(screen.getByRole("link")).toHaveAttribute("href", href);
    }
  });

  it("no row reads undefined or NaN and every row names a person", async () => {
    warehouseOnly();
    render(<NeedsAttention />, { wrapper: AppProviders });
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(3));
    expect(document.body.textContent).not.toMatch(/undefined|NaN/);
    expect(screen.queryAllByText(/Nobody yet/)).toHaveLength(0);
  });

  it("rows come in deadline order: overdue putaway, the pick short due today, the arrival due tomorrow", async () => {
    warehouseOnly();
    render(<NeedsAttention />, { wrapper: AppProviders });
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(3));
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/warehouse/putaway", "/stock/counts", "/warehouse/arrivals/view?id=arr-1"]);
  });
});

describe("Today counts per role for the warehouse items", () => {
  const today = (userId: string) => {
    warehouseOnly();
    localStorage.setItem(SESSION_KEY, userId);
    render(<TodayScreen />, { wrapper: AppProviders });
  };
  it("warehouse (Rajesh) has the pick short and the putaway", async () => {
    today("usr-rajesh");
    expect(await screen.findByText(/^2 things need you today\./)).toBeInTheDocument();
  });
  it("sourcing (Aditi) has the arrival", async () => {
    today("usr-aditi");
    expect(await screen.findByText(/^1 thing needs you today\./)).toBeInTheDocument();
  });
  it("the auditor sees all three, read-only (attention.seeAll)", async () => {
    today("usr-anil");
    expect(await screen.findByText(/^3 things need you today\./)).toBeInTheDocument();
  });
  it("a designer (Kabir) has none of them", async () => {
    today("usr-kabir");
    expect(await screen.findByText("Nothing needs you right now. Everything is running as planned.")).toBeInTheDocument();
  });
});
