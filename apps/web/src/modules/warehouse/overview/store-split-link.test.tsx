import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { WarehouseOverview } from "./overview";

beforeEach(() => localStorage.clear());

describe("Warehouse overview: Split a receipt to stores", () => {
  it.each([
    ["founder", "usr-sujith"],
    ["sourcing", "usr-aditi"],
    ["qc", "usr-meera"],
    ["warehouse", "usr-rajesh"],
    ["auditor", "usr-anil"],
  ])("shows the link to %s, loading and loaded", async (_role, user) => {
    renderAs(<WarehouseOverview />, user);
    const link = await screen.findByRole("link", { name: "Split a receipt to stores" });
    expect(link).toHaveAttribute("href", "/warehouse/store-split");
    await screen.findByText("To put away");
    expect(screen.getByRole("link", { name: "Split a receipt to stores" })).toHaveAttribute("href", "/warehouse/store-split");
  });

  it("keeps the six tiles", async () => {
    renderAs(<WarehouseOverview />, "usr-rajesh");
    await screen.findByText("To put away");
    expect(screen.getAllByRole("link").filter((a) => a.getAttribute("href") !== "/warehouse/store-split").length).toBeGreaterThanOrEqual(6);
  });

  it("is not shown to a store user", async () => {
    renderAs(<WarehouseOverview />, "usr-priya");
    await screen.findByText(/Warehouse/);
    expect(screen.queryByRole("link", { name: "Split a receipt to stores" })).toBeNull();
  });
});
