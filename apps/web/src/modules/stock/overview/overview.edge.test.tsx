// S2.2.1 edges: the /stock overview screen (six tabs, lookbook panel, which places count, tab switching).
import { balances, stateChange } from "@enzi/domain/stock/ledger";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { ledgerRepo } from "../ledger/data";
import { StockOverview } from "./stock-overview";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), useRouter: () => ({ push: vi.fn() }) }));

const ui = (node: ReactNode = <StockOverview />) => render(<AppProviders>{node}</AppProviders>);
beforeEach(() => resetAll());
beforeAll(() => {
  // Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.scrollIntoView ??= () => {};
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
});

const tab = async (name: string) => {
  fireEvent.mouseDown(await screen.findByRole("tab", { name }));
  fireEvent.click(screen.getByRole("tab", { name }));
};
const choose = async (label: string, option: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const open = async (name: string) => {
  fireEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("dialog");
};

/**
 * Moves every ready Pace Tee Ember XS piece at the selling places to held (the factory's 20 stay ready).
 * S4.2.1: the putaway seed bins Bhiwandi stock, so the pieces are held in the bin where the ledger says they sit.
 */
const SELLING_XS: Record<string, number> = { "loc-bhiwandi": 6, "loc-store-bandra": 3, "loc-store-khan": 2, "loc-store-indira": 1 };
const holdAllEmberXsAtSellingPlaces = async () => {
  const all = (await ledgerRepo.list({ pageSize: 1_000_000 })).items;
  const rows = balances(all, { skuId: "sku-pace-tee-ember-xs", ownerId: "co-in", state: "ready" }).filter((r) => r.locationId in SELLING_XS && r.qty > 0);
  for (const [loc, qty] of Object.entries(SELLING_XS)) expect(rows.filter((r) => r.locationId === loc).reduce((n, r) => n + r.qty, 0), loc).toBe(qty);
  return ledgerRepo.append(
    rows.flatMap((r) =>
      stateChange({
        skuId: r.skuId, locationId: r.locationId, ...(r.binId ? { binId: r.binId } : {}), ...(r.lotId ? { lotId: r.lotId } : {}), ownerId: "co-in",
        at: "2026-12-11T10:00:00.000Z", by: "t", refId: "edge", from: "ready", to: "held", qty: r.qty,
      }),
    ),
  );
};

describe("tabs", () => {
  it("has exactly six SegmentedControl tabs, in order, Lookbook selected first", async () => {
    ui();
    // SegmentedControl puts aria-label on the Tabs root, so the tablist itself is unnamed.
    const list = await screen.findByRole("tablist");
    expect(within(list).getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Lookbook",
      "By style and size",
      "Where it is",
      "By state",
      "What can be sold",
      "Accounting view", // plan S2.2.1 wording; the accepted spec says "Accounting"
    ]);
    expect(screen.getByRole("tab", { name: "Lookbook" })).toHaveAttribute("aria-selected", "true");
  });

  it("switching away and back RESETS the lookbook category (records what the code does: per-tab state is not kept)", async () => {
    ui();
    await screen.findByRole("button", { name: "Pace Tee Ember" });
    fireEvent.click(screen.getByRole("radio", { name: "Bottoms" }));
    expect(screen.queryByRole("button", { name: "Pace Tee Ember" })).toBeNull();
    await tab("By state");
    await tab("Lookbook");
    expect(await screen.findByRole("button", { name: "Pace Tee Ember" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "All" })).toHaveAttribute("aria-checked", "true");
  });

  it("switching away and back RESETS the Where it is filters (records what the code does)", async () => {
    ui();
    await tab("Where it is");
    await screen.findByRole("table", { name: /\d+ lines/ });
    await choose("State", "Held");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "State" })).toHaveTextContent("Held"));
    await tab("By state");
    await tab("Where it is");
    expect(await screen.findByRole("combobox", { name: "State" })).toHaveTextContent("All");
  });
});

describe("Lookbook (Console p3)", () => {
  it("Pace Tee Ember: XS 12 is amber (running low), XXL is Out, place chips by city with no Hyderabad and no factory", async () => {
    ui();
    const card = await screen.findByRole("button", { name: "Pace Tee Ember" });
    for (const n of ["12", "22", "20", "16", "13"]) expect(within(card).getByText(n)).toBeInTheDocument();
    expect(within(card).getAllByText("Out")).toHaveLength(1);
    expect(within(card).getByText("Bhiwandi 52")).toBeInTheDocument();
    expect(within(card).getByText("Mumbai 15")).toBeInTheDocument();
    expect(within(card).getByText("Delhi 10")).toBeInTheDocument();
    expect(within(card).getByText("Bengaluru 6")).toBeInTheDocument();
    expect(within(card).queryByText(/Hyderabad/)).toBeNull();
    expect(within(card).queryByText(/Kavya|Tiruppur/)).toBeNull();
  });

  it("the panel lists every selling place, Hyderabad as Out, and never a factory", async () => {
    ui();
    const panel = await open("Pace Tee Ember");
    const section = within(panel).getByRole("region", { name: "Ready to sell, by place" });
    const hyd = within(section).getByText("Hyderabad Jubilee Hills store").closest("li")!;
    expect(within(hyd).getByText("Out")).toBeInTheDocument();
    const bhiwandi = within(section).getByText("Bhiwandi warehouse").closest("li")!;
    expect(within(bhiwandi).getByText("6")).toBeInTheDocument();
    expect(within(section).queryByText(/Kavya/)).toBeNull();
    expect(within(section).getAllByRole("listitem")).toHaveLength(5);
  });

  it("the panel opens on the first size with stock at a selling place, not on factory-only stock", async () => {
    await holdAllEmberXsAtSellingPlaces();
    ui();
    const panel = await open("Pace Tee Ember");
    expect(within(panel).getByRole("radio", { name: "S" })).toHaveAttribute("aria-checked", "true");
    expect(within(panel).getByRole("radio", { name: "XS" })).toHaveAttribute("aria-checked", "false");
    expect(within(panel).getByRole("link", { name: "Send to a store" })).toHaveAttribute("href", "/stock/transfers/new?sku=sku-pace-tee-ember-s");
  });

  it("a size with only held stock shows Out everywhere and 'Held 12' in Not ready to sell yet", async () => {
    await holdAllEmberXsAtSellingPlaces();
    ui();
    const panel = await open("Pace Tee Ember");
    fireEvent.click(within(panel).getByRole("radio", { name: "XS" }));
    const section = within(panel).getByRole("region", { name: "Ready to sell, by place" });
    expect(within(section).getAllByText("Out")).toHaveLength(5);
    expect(within(panel).getByText("Held 12")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "Send to a store" })).toHaveAttribute("href", "/stock/transfers/new?sku=sku-pace-tee-ember-xs");
    expect(within(panel).getByRole("link", { name: "Open SKU" })).toHaveAttribute("href", "/stock/sku/view?id=sku-pace-tee-ember-xs");
  });

  it("a card with nothing ready anywhere opens on its first size (XS) and every size reads Out", async () => {
    ui();
    const card = await screen.findByRole("button", { name: "Pulse Tank Bone" });
    expect(within(card).getAllByText("Out")).toHaveLength(5);
    const panel = await open("Pulse Tank Bone");
    expect(within(panel).getByRole("radio", { name: "XS" })).toHaveAttribute("aria-checked", "true");
    expect(within(panel).getByRole("link", { name: "Send to a store" })).toHaveAttribute("href", "/stock/transfers/new?sku=sku-pulse-tank-bone-xs");
  });

  it("the Size chips follow the style's sizes (Glide Crop Tee has no XS or XXL)", async () => {
    ui();
    const panel = await open("Glide Crop Tee Stone");
    expect(within(panel).getAllByRole("radio").map((r) => r.textContent)).toEqual(["S", "M", "L", "XL"]);
  });

  it("closing the panel with Escape removes it", async () => {
    ui();
    const panel = await open("Pace Tee Ember");
    fireEvent.keyDown(panel, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("a discontinued style still shows in the lookbook (records what the code does)", async () => {
    ui();
    expect(await screen.findByRole("button", { name: "Classic Tee (2025) Bone" })).toBeInTheDocument();
  });
});

describe("other tabs", () => {
  it("By style and size counts only selling places: Ember XS is 12 (amber), not 32 with the factory", async () => {
    ui();
    await tab("By style and size");
    const row = (await screen.findByText("Pace Tee · Ember")).closest("tr")!;
    expect(within(row).getByText("12")).toBeInTheDocument();
    expect(within(row).queryByText("32")).toBeNull();
  });

  it("By style and size shows a dash for sizes a style does not make", async () => {
    ui();
    await tab("By style and size");
    const row = (await screen.findByText("Glide Crop Tee · Stone")).closest("tr")!;
    expect(within(row).getAllByLabelText("No such size")).toHaveLength(2);
  });

  it("What can be sold: no factory lines; Khan XS keeps both pieces back online", async () => {
    ui();
    await tab("What can be sold");
    const table = await screen.findByRole("table", { name: "Pieces that can be sold, per SKU and place" });
    expect(within(table).queryByText(/Kavya|Lanka|Saigon|Padma/)).toBeNull();
    const khanXs = within(table)
      .getAllByRole("row")
      .find((r) => r.textContent?.includes("Pace Tee · Ember · XS") && r.textContent.includes("Delhi Khan Market store"))!;
    const cells = within(khanXs).getAllByRole("cell").map((c) => c.textContent);
    expect(cells.slice(2)).toEqual(["2", "2", "0"]);
    expect(within(khanXs).getByRole("link", { name: "Pace Tee · Ember · XS" })).toHaveAttribute("href", "/stock/sku/view?id=sku-pace-tee-ember-xs");
  });

  it("By state includes factories (every place)", async () => {
    ui();
    await tab("By state");
    expect(await screen.findByText("Kavya Apparels Tiruppur")).toBeInTheDocument();
  });

  it("Accounting splits by owner (India and Singapore) and by place including a factory", async () => {
    ui();
    await tab("Accounting view");
    const byOwner = await screen.findByRole("table", { name: "By owner" });
    expect(within(byOwner).getAllByRole("row").length).toBe(3); // header + 2 owners
    expect(within(byOwner).getByText("ENZI Singapore")).toBeInTheDocument();
    const byPlace = screen.getByRole("table", { name: "By place" });
    expect(within(byPlace).getByText("Kavya Apparels Tiruppur")).toBeInTheDocument();
  });

  it("Where it is: SKU cells link to the SKU page; the table has no edit controls", async () => {
    ui();
    await tab("Where it is");
    await screen.findByRole("table", { name: /\d+ lines/ });
    const links = screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/stock/sku/view?id="));
    expect(links.length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /add|edit|adjust|delete|save|post/i })).toBeNull();
  });

  it("an empty ledger: every tab renders without crashing and Where it is says nothing matches", async () => {
    localStorage.setItem("enzi:v1:stock-movements", "[]");
    ui();
    expect(await screen.findAllByText("Out")).not.toHaveLength(0);
    await tab("Where it is");
    expect(await screen.findByText("No stock matches these filters.")).toBeInTheDocument();
    await tab("What can be sold");
    expect(await screen.findByText("Nothing is ready to sell.")).toBeInTheDocument();
    await tab("Accounting view");
    expect(await screen.findByTestId("stock-total")).toHaveTextContent(/Total 0 pieces/);
  });
});
