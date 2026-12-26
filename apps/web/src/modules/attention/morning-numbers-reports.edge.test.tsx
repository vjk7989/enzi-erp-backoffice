// S-G.18 edge: on the seed data, a morning number equals what the screen behind its link shows.
import { configure, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAll } from "@/src/data/local-store";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { OrderList } from "@/src/modules/selling/orders/orders-list";
import { StockReportsPage } from "@/src/modules/stock/reports/reports-page";

import { MorningNumbers } from "./morning-numbers";

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const params = vi.hoisted(() => ({ q: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(params.q), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/today" }));

const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Asia/Kolkata";
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});
beforeEach(() => {
  params.q = "";
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T03:30:00Z") });
  resetAll();
});
afterEach(() => vi.useRealTimers());

/** The number on a morning tile, read from "<label><n>...". */
async function tileCount(label: string) {
  const { unmount } = renderAs(<MorningNumbers />);
  const a = (await screen.findByText(label)).closest("a")!;
  const n = Number(new RegExp(`^${label}(\\d+)`).exec(a.textContent ?? "")![1]);
  const href = a.getAttribute("href")!;
  unmount();
  return { n, href, query: href.split("?")[1] ?? "" };
}
const rows = async () => Number((await screen.findByText(/^\d+ rows?$/)).textContent!.split(" ")[0]);

describe("each morning number matches the screen behind its link", () => {
  it("Stock-outs now equals the rows of the stock-outs report its link opens", async () => {
    const { n, query } = await tileCount("Stock-outs now");
    params.q = query;
    renderAs(<StockReportsPage />);
    expect(await screen.findByRole("heading", { name: "Stock-outs", level: 2 })).toBeInTheDocument();
    expect(await rows()).toBe(n);
  });

  it("Orders not shipped equals the rows of the orders list its link opens", async () => {
    const { n, href, query } = await tileCount("Orders not shipped");
    expect(href.split("?")[0]).toBe("/selling/orders");
    params.q = query;
    renderAs(<OrderList />);
    expect(await screen.findByText(new RegExp(`^${n} of [1-9]\\d* orders$`))).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Not yet shipped" })).toBeChecked();
  });
});
