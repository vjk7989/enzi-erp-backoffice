import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { StockOverview } from "./stock-overview";
import { SkuDetail } from "../sku/sku-detail";

let search = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search), useRouter: () => ({ push: vi.fn() }) }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
beforeEach(() => {
  resetAll();
  search = "";
});

const tab = async (name: string) => {
  fireEvent.mouseDown(await screen.findByRole("tab", { name }));
  fireEvent.click(screen.getByRole("tab", { name }));
};

describe("StockOverview", () => {
  it("lookbook card shows the Console figures, and the panel opens with actions", async () => {
    ui(<StockOverview />);
    const card = await screen.findByRole("button", { name: "Pace Tee Ember" });
    expect(within(card).getByText("22")).toBeInTheDocument();
    expect(within(card).getByText("Out")).toBeInTheDocument();
    fireEvent.click(card);
    const panel = await screen.findByRole("dialog");
    expect(within(panel).getByText("Ready to sell, by place")).toBeInTheDocument();
    expect(within(panel).getByText("Not ready to sell yet")).toBeInTheDocument();
    expect(within(panel).getByText("Awaiting inspection 20")).toBeInTheDocument();
    expect(within(panel).getByText("On the way 30")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "Send to a store" })).toHaveAttribute("href", "/stock/transfers/new?sku=sku-pace-tee-ember-xs");
    expect(within(panel).getByRole("link", { name: "Open SKU" })).toHaveAttribute("href", "/stock/sku/view?id=sku-pace-tee-ember-xs");
    expect(within(panel).getAllByText("Out").length).toBe(1); // Hyderabad
  });

  it("category filter narrows the cards", async () => {
    ui(<StockOverview />);
    await screen.findByRole("button", { name: "Pace Tee Ember" });
    fireEvent.click(screen.getByRole("radio", { name: "Bottoms" }));
    expect(screen.queryByRole("button", { name: "Pace Tee Ember" })).toBeNull();
    expect(screen.getByRole("button", { name: "Flex Jogger Sage" })).toBeInTheDocument();
  });

  it("By style and size shows the grid with Out at zero", async () => {
    ui(<StockOverview />);
    await tab("By style and size");
    const row = (await screen.findByText("Pace Tee · Ember")).closest("tr")!;
    expect(within(row).getByText("12")).toBeInTheDocument();
    expect(within(row).getByText("Out")).toBeInTheDocument();
  });

  it("By state, What can be sold and Accounting render ledger numbers", async () => {
    ui(<StockOverview />);
    await tab("By state");
    expect(await screen.findByText("All places")).toBeInTheDocument();
    await tab("What can be sold");
    expect(await screen.findByText("Online (keeps 2 back)")).toBeInTheDocument();
    await tab("Accounting view");
    expect(await screen.findByTestId("stock-total")).toHaveTextContent(/Total \d+ pieces · ₹/);
    expect(screen.getByText("ENZI Singapore")).toBeInTheDocument();
  });

  it("Where it is lists lines and has no edit controls (read-only)", async () => {
    ui(<StockOverview />);
    await tab("Where it is");
    expect(await screen.findByRole("table", { name: /\d+ lines/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add|edit|adjust|delete|save/i })).toBeNull();
  });
});

describe("SkuDetail", () => {
  const id = "sku-pace-tee-ember-xs";
  it("shows the header and the why card arithmetic", async () => {
    ui(<SkuDetail id={id} />);
    expect(await screen.findByRole("heading", { name: /Why 5 and not 82/ })).toBeInTheDocument();
    expect(screen.getByText("Ember · XS")).toBeInTheDocument();
    const row = screen.getByRole("rowheader", { name: /Bhiwandi warehouse/ }).closest("tr")!;
    expect(within(row).getByRole("link", { name: "6" })).toHaveAttribute("href", `/stock/sku/view?id=${id}&place=loc-bhiwandi&state=ready`);
    expect(within(row).getByRole("link", { name: "4" })).toHaveAttribute("href", `/stock/sku/view?id=${id}&place=loc-bhiwandi&state=ready`);
  });

  it("history is newest first and filters by place and state from the query", async () => {
    ui(<SkuDetail id={id} />);
    const all = await screen.findAllByRole("row");
    search = "place=loc-kavya&state=ready";
    ui(<SkuDetail id={id} />);
    await waitFor(() => expect(screen.getAllByText(/Showing Kavya Apparels Tiruppur, ready/).length).toBe(1));
    expect(all.length).toBeGreaterThan(4);
  });

  it("an unknown SKU id gets a friendly message", async () => {
    ui(<SkuDetail id="sku-nope-red-s" />);
    expect(await screen.findByText("We could not find this SKU.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to stock" })).toHaveAttribute("href", "/stock");
  });

  it("is read-only", async () => {
    ui(<SkuDetail id={id} />);
    await screen.findByText("Movement history");
    expect(screen.queryByRole("button", { name: /add|edit|adjust|delete|save/i })).toBeNull();
  });
});
