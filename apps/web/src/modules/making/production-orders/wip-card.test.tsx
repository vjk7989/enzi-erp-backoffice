import { render, screen, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  return render(<ProductionOrderDetail id={id} />, { wrapper: AppProviders });
};

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 0));
});
afterEach(() => vi.useRealTimers());

describe("Work in progress card", () => {
  it("shows the facts and the stage rows of PRD-000001", async () => {
    as("prd-000001");
    const card = within(await screen.findByRole("region", { name: "Work in progress" }));
    expect(card.getByRole("heading", { level: 2, name: "Work in progress" })).toBeInTheDocument();
    const fact = (label: string) => card.getByText(label, { exact: true }).closest("[data-slot=fact-cell]") as HTMLElement;
    await within(await screen.findByRole("region", { name: "Work in progress" })).findByText("Pieces in work");
    expect(within(fact("Material")).getByText("₹18,720.00")).toBeInTheDocument();
    expect(within(fact("Total")).getByText("₹18,720.00")).toBeInTheDocument();
    const table = card.getByRole("table", { name: "Work in progress by stage" });
    expect(within(table).getAllByRole("row")).toHaveLength(5);
    expect(within(fact("Pieces in work")).getByText("482")).toBeInTheDocument();
    expect(card.queryByRole("alert")).toBeNull();
  });

  it("says a closed order has nothing in progress", async () => {
    await productionOrderRepo.update("prd-000001", { status: "closed" });
    as("prd-000001");
    expect(await screen.findByText("Closed: nothing is in progress.")).toBeInTheDocument();
  });

  it("names who wrote an order off, when, and why", async () => {
    await productionOrderRepo.update("prd-000001", {
      status: "closed",
      writeOff: { reason: "Style dropped", toLocationId: "loc-bhiwandi", back: [], written: [], by: "Sujith", at: "2026-12-19T10:00:00.000Z" },
    });
    as("prd-000001");
    expect(await screen.findByText("Written off by Sujith on 19 Dec 2026: Style dropped.")).toBeInTheDocument();
    expect(screen.queryByText("Closed: nothing is in progress.")).toBeNull();
  });

  it("shows the local calendar day of the stored time, not its UTC day", async () => {
    const at = "2026-12-31T20:00:00.000Z";
    const d = new Date(at);
    const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()];
    await productionOrderRepo.update("prd-000001", {
      status: "closed",
      writeOff: { reason: "Style dropped", toLocationId: "loc-bhiwandi", back: [], written: [], by: "Sujith", at },
    });
    as("prd-000001");
    expect(await screen.findByText(`Written off by Sujith on ${d.getDate()} ${month} ${d.getFullYear()}: Style dropped.`)).toBeInTheDocument();
  });
});
