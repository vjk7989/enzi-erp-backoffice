import { render, screen, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, "usr-aditi");
  return render(<ProductionOrderDetail id={id} />, { wrapper: AppProviders });
};
const table = () => screen.findByRole("table", { name: "Raw materials for this order" });

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
});

describe("order detail: raw materials and made for", () => {
  it("lists the exploded materials per garment and for the whole run", async () => {
    as("prd-000001");
    const t = await table();
    expect(within(t).getByRole("columnheader", { name: /For 500 pieces/ })).toBeInTheDocument();
    const jersey = within(t).getByText(/Single jersey/).closest("tr")!;
    expect(jersey).toHaveTextContent(/0\.28/);
    expect(jersey).toHaveTextContent(/140/);
    const label = within(t).getByText(/care label/i).closest("tr")!;
    expect(label).toHaveTextContent(/1 pcs/);
    expect(label).toHaveTextContent(/500/);
  });

  it("shows Make to stock for a legacy order", async () => {
    as("prd-000001");
    await table();
    expect(screen.getByText("Make to stock")).toBeInTheDocument();
  });

  it("links a to-order order to its customer order", async () => {
    await productionOrderRepo.update("prd-000001", { supply: "to-order", salesOrderId: "ord-seed-10" });
    as("prd-000001");
    const a = await screen.findByRole("link", { name: "ENZ-100239" });
    expect(a).toHaveAttribute("href", expect.stringContaining("ord-seed-10"));
  });

  it("shows an unknown order id without a link", async () => {
    await productionOrderRepo.update("prd-000001", { supply: "to-order", salesOrderId: "ord-gone" });
    as("prd-000001");
    expect(await screen.findByText("ord-gone")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "ord-gone" })).toBeNull();
  });
});
