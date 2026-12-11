import { fireEvent, render, screen } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";

import { NeedsAttention } from "./needs-attention";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/attention" }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 11, 14, 0));
});
afterEach(() => vi.useRealTimers());

describe("Needs attention kind filter", () => {
  it("offers 'Stock-outs', and choosing it leaves only stock-out rows (or the empty state)", async () => {
    render(<NeedsAttention />, { wrapper: AppProviders });
    await screen.findAllByRole("link");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "What" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Stock-outs" }));
    const links = screen.queryAllByRole("link");
    for (const l of links) expect(l.getAttribute("href") ?? "").toContain("/stock/reports?report=stock-outs");
  });
});
