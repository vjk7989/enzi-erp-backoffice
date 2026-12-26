import { render, screen } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { MorningNumbers } from "./morning-numbers";

const as = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<MorningNumbers />, { wrapper: AppProviders });
};

describe("MorningNumbers", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 10, 9, 0));
  });
  afterEach(() => vi.useRealTimers());

  it("shows five linked tiles to the founder, with no NaN or undefined", async () => {
    const { container } = as("usr-sujith");
    expect(await screen.findByText("Yesterday's sales")).toBeInTheDocument();
    for (const label of ["Stock-outs now", "Orders not shipped", "Late POs", "Returns rate, 30 days"]) expect(screen.getByText(label)).toBeInTheDocument();
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(
      expect.arrayContaining(["/selling/reports?report=daily-sales", "/stock/reports?report=stock-outs", "/selling/orders?chip=not-shipped", "/buying", "/selling/reports?report=returns"]),
    );
    expect(container.textContent).not.toMatch(/NaN|undefined/);
  });

  it("shows nothing to someone without attention.seeAll", async () => {
    const { container } = as("usr-meera");
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("Yesterday's sales")).not.toBeInTheDocument();
    expect(container.textContent).toBe("");
  });
});
