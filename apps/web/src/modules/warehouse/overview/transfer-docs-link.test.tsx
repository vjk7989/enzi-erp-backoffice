import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { WarehouseOverview } from "./overview";

beforeEach(() => localStorage.clear());

describe("Warehouse overview: Transfer tax invoices", () => {
  it.each([
    ["founder", "usr-sujith"],
    ["sourcing", "usr-aditi"],
    ["qc", "usr-meera"],
    ["warehouse", "usr-rajesh"],
    ["auditor", "usr-anil"],
  ])("shows the link to %s, loading and loaded, next to the E28 link", async (_role, user) => {
    renderAs(<WarehouseOverview />, user);
    const link = await screen.findByRole("link", { name: "Transfer tax invoices" });
    expect(link).toHaveAttribute("href", "/warehouse/transfer-docs");
    expect(screen.getByRole("link", { name: "Split a receipt to stores" })).toHaveAttribute("href", "/warehouse/store-split");
    await screen.findByText("To put away");
    expect(screen.getByRole("link", { name: "Transfer tax invoices" })).toHaveAttribute("href", "/warehouse/transfer-docs");
  });

  it("is not shown to a store user", async () => {
    renderAs(<WarehouseOverview />, "usr-priya");
    await screen.findByText(/Warehouse/);
    expect(screen.queryByRole("link", { name: "Transfer tax invoices" })).toBeNull();
  });
});
