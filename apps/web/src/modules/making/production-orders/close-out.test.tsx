import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { ledgerRepo } from "../../stock/ledger/data";

import { bomFor } from "@enzi/domain/production/tech-pack";
import { techPackRepo } from "../tech-packs/data";
import { closeOutOrder, productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

const ctx = { user: { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" as const }, at: "2026-12-13T10:00:00.000Z" };
/** What the screen sends for prd-000003 when nothing is typed. */
const ROWS = [
  { materialId: "mat-try-charcoal", consumed: 165 },
  { materialId: "mat-els-25", consumed: 0 },
  { materialId: "mat-drw-cot-140", consumed: 300 },
  { materialId: "mat-lbl-care", consumed: 0 },
];
const as = (userId: string, id: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<ProductionOrderDetail id={id} />, { wrapper: AppProviders });
};

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
});

describe("close-out", () => {
  it("shows the consumption table and the inspections panel with links", async () => {
    as("usr-aditi", "prd-000003");
    expect(await screen.findByRole("table", { name: "Consumption against plan" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "INS-000003" })).toHaveAttribute("href", expect.stringContaining("inspections"));
    expect(screen.getByRole("link", { name: "Plan inspection" })).toHaveAttribute("href", "/making/inspections/new?prd=prd-000003");
    expect(screen.getByRole("button", { name: "Close out" })).toBeInTheDocument();
  });

  it("hides Close out and Plan inspection from someone who cannot manage", async () => {
    as("usr-farah", "prd-000003");
    await screen.findByRole("heading", { name: "PRD-000003" });
    expect(screen.queryByRole("button", { name: "Close out" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Plan inspection" })).toBeNull();
  });

  it("refuses with a message and writes nothing when nothing was received (prd-000002)", async () => {
    const before = (await ledgerRepo.list({ pageSize: 100000 })).total;
    as("usr-aditi", "prd-000002");
    fireEvent.click(await screen.findByRole("button", { name: "Close out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/received/);
    expect((await ledgerRepo.list({ pageSize: 100000 })).total).toBe(before);
    expect((await productionOrderRepo.get("prd-000002"))?.status).toBe("in-production");
  });

  it("closes once even when asked twice", async () => {
    const [a, b] = await Promise.all([closeOutOrder("prd-000003", ROWS, ctx), closeOutOrder("prd-000003", ROWS, ctx)]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect((await productionOrderRepo.get("prd-000003"))?.status).toBe("closed");
  });

  it("shows a closed order's saved close-out read-only", async () => {
    await closeOutOrder("prd-000003", ROWS, ctx);
    as("usr-aditi", "prd-000003");
    expect(await screen.findByRole("table", { name: "Saved close-out" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Close out" })).toBeNull());
  });

  it("names the material, not its id, when consumption is more than the stock at the factory", async () => {
    const order = (await productionOrderRepo.get("prd-000003"))!;
    const pack = (await techPackRepo.get(order.techPackId))!;
    const huge = bomFor(pack, order.colourCode).map((b) => ({ materialId: b.materialId, consumed: 999999 }));
    const r = await closeOutOrder("prd-000003", huge, ctx);
    if (r.ok) throw new Error("expected a refusal");
    expect(r.error).toMatch(/more than the/);
    expect(r.error).not.toMatch(/mat-/);
  });
});
