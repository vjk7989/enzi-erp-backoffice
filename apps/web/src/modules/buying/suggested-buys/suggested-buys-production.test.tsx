import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { productionOrderRepo } from "../../making/production-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { SuggestedBuys } from "./suggested-buys";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));

const rowOf = (code: string) => screen.getByText(code).closest("tr")!;
const cells = (code: string) => within(rowOf(code)).getAllByRole("cell").map((c) => c.textContent);
const ready = async () => {
  renderAs(<SuggestedBuys />, "usr-aditi");
  await screen.findByText(/lines to buy/);
};

beforeEach(() => resetAll());

describe("Suggested buys with production need", () => {
  it("adds the seeded need to the fabric lines and keeps 5 lines", async () => {
    await ready();
    expect(screen.getByText(/^5 lines to buy\./)).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /For production/ })).toBeTruthy();
    expect(cells("FAB-JER-EMB").join("|")).toContain("80");
    expect((screen.getByLabelText("Buy quantity for FAB-JER-EMB") as HTMLInputElement).value).toBe("1340");
    expect(cells("FAB-TRY-CHA").join("|")).toContain("300");
    expect((screen.getByLabelText("Buy quantity for FAB-TRY-CHA") as HTMLInputElement).value).toBe("970");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("names an order whose tech pack is gone and keeps the rest", async () => {
    const o = (await productionOrderRepo.list({ pageSize: 10_000 })).items.find((x) => x.number === "PRD-000003")!;
    await productionOrderRepo.update(o.id, { techPackId: "tp-missing" } as never);
    await ready();
    expect(screen.getByRole("alert").textContent).toContain("PRD-000003 is left out of production needs: its tech pack is not loaded.");
    expect((screen.getByLabelText("Buy quantity for FAB-TRY-CHA") as HTMLInputElement).value).toBe("910");
  });
});
