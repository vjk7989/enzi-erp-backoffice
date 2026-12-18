import { render, screen } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { materialRepo } from "../../buying/materials/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { techPackRepo } from "../tech-packs/data";
import { closeOutOrder, productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

const ctx = { user: { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" as const }, at: "2026-12-13T10:00:00.000Z" };
const PANEL = "mat-sf-fixture-panel";

const semi = (bom: Array<{ materialId: string; qtyPerGarment: number; uom: string }> | undefined) =>
  materialRepo.createWithId(PANEL, { kind: "semi-finished", code: "SF-FIXTURE", name: "Fixture panel", uom: "pcs", ...(bom ? { bom } : {}) });

const usePanel = async () => {
  const order = (await productionOrderRepo.get("prd-000003"))!;
  await techPackRepo.update(order.techPackId, {
    bom: [
      { materialId: PANEL, qtyPerGarment: 1, uom: "pcs" },
      { materialId: "mat-els-25", qtyPerGarment: 0.9, uom: "m" },
    ],
  });
};

const open = () => {
  localStorage.setItem(SESSION_KEY, "usr-aditi");
  return render(<ProductionOrderDetail id="prd-000003" />, { wrapper: AppProviders });
};

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
});

describe("close-out with a multi-level BOM", () => {
  it("lists the raw leaves, never the semi-finished item", async () => {
    await semi([
      { materialId: "mat-try-charcoal", qtyPerGarment: 0.5, uom: "kg" },
      { materialId: "mat-lbl-care", qtyPerGarment: 2, uom: "pcs" },
    ]);
    await usePanel();
    open();
    const table = await screen.findByRole("table", { name: "Consumption against plan" });
    expect(table).toHaveTextContent("French terry");
    expect(table).not.toHaveTextContent("Fixture panel");
    expect(table).toHaveTextContent("Printed care label");
    expect(screen.getByRole("button", { name: "Close out" })).toBeEnabled();
  });

  it("shows the problem and disables Close out when the BOM cannot be exploded", async () => {
    await semi(undefined);
    await usePanel();
    open();
    expect(await screen.findByText(/has no materials list yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close out" })).toBeDisabled();
  });

  it("refuses to close and writes nothing when the BOM cannot be exploded", async () => {
    await semi(undefined);
    await usePanel();
    const before = (await ledgerRepo.list({ pageSize: 100000 })).total;
    const r = await closeOutOrder("prd-000003", {}, ctx);
    if (r.ok) throw new Error("expected a refusal");
    expect(r.error).toMatch(/no materials list/);
    expect((await ledgerRepo.list({ pageSize: 100000 })).total).toBe(before);
    expect((await productionOrderRepo.get("prd-000003"))?.status).toBe("in-production");
  });
});
