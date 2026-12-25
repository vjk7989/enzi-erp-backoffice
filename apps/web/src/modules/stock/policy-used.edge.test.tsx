// E36.3 edges: the stock overview and the SKU page follow the pieces kept back from the website.
import type { PolicyKey } from "@enzi/domain/policy";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { resetAll } from "@/src/data/local-store";
import { savePolicy } from "@/src/data/policies";
import { AppProviders } from "@/src/data/providers";
import { StockOverview } from "./overview/stock-overview";
import { SkuDetail } from "./sku/sku-detail";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/stock" }));

const save = (key: PolicyKey, value: number) => act(async () => expect(await savePolicy(key, value, { role: "founder" })).toBeUndefined());
// resetAll clears the stored policies too.
beforeEach(() => resetAll());
afterEach(() => resetAll());

// Pace Tee Ember XS, ready: Bhiwandi 6, Bandra 3, Khan Market 2, Indiranagar 1.
it("the overview's open tab: header and online count change, the store count does not", async () => {
  render(<StockOverview />, { wrapper: AppProviders });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "What can be sold" }));
  fireEvent.click(screen.getByRole("tab", { name: "What can be sold" }));
  const table = await screen.findByRole("table", { name: "Pieces that can be sold, per SKU and place" });
  const khan = () => {
    const row = within(table).getAllByRole("row").find((r) => r.textContent?.includes("Pace Tee · Ember · XS") && r.textContent.includes("Khan Market"))!;
    return within(row).getAllByRole("cell").slice(2).map((c) => c.textContent);
  };
  const header = (n: number) => expect(within(table).getByRole("columnheader", { name: new RegExp(`Online \\(keeps ${n} back\\)`) })).toBeInTheDocument();
  header(2);
  expect(khan()).toEqual(["2", "2", "0"]);
  await save("selling.onlineBuffer", 0);
  header(0);
  expect(khan()).toEqual(["2", "2", "2"]);
  await save("selling.onlineBuffer", 1);
  expect(khan()).toEqual(["2", "2", "1"]);
  await save("selling.onlineBuffer", 1000);
  header(1000);
  expect(khan()).toEqual(["2", "2", "0"]);
});

it("the SKU page: heading, sentence and the buffer column, with 0 and with more than the stock", async () => {
  render(<SkuDetail id="sku-pace-tee-ember-xs" />, { wrapper: AppProviders });
  const why = (n: number) => screen.findByRole("heading", { name: new RegExp(`Why ${n} and not 82$`) });
  const bhiwandi = () => within(screen.getByRole("rowheader", { name: /Bhiwandi/ }).closest("tr")!).getAllByRole("cell").slice(-2).map((c) => c.textContent);
  await why(5);
  expect(bhiwandi()).toEqual(["2", "4"]);
  await save("selling.onlineBuffer", 0);
  await why(12);
  expect(screen.getByText(/online keeps the last 0 ready pieces back/)).toBeInTheDocument();
  expect(bhiwandi()).toEqual(["0", "6"]);
  await save("selling.onlineBuffer", 50);
  await why(0);
  expect(screen.getByText(/online keeps the last 50 ready pieces back/)).toBeInTheDocument();
  expect(bhiwandi()).toEqual(["6", "0"]); // never more than the pieces there
  await save("selling.onlineBuffer", 2);
  await why(5);
});
