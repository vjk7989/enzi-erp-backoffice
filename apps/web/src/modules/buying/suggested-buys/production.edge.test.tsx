import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Material } from "@enzi/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { toast } from "@enzi/ui";
import { materialRepo } from "../materials/data";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { productionOrderRepo } from "../../making/production-orders/data";
import { techPackRepo } from "../../making/tech-packs/data";
import { SuggestedBuys } from "./suggested-buys";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

// E17.1 (§2.1 worked seed, §4.1, AC 3-5). Seed: FAB-JER-EMB has 440 + 800 m on order (at 4.6 m/kg: 173.913 kg)
// - For production 80 = position 533.913, Buy 1,967 (PRD-000001 on PO-IN-000224); FAB-TRY-CHA position 230, For production 300, Buy 970 (PRD-000002 + PRD-000003).
// Without PRD-000001's need JER's position is 613.913, Buy 1,887.
const JER = "FAB-JER-EMB";
const TRY = "FAB-TRY-CHA";
const LBL = "LBL-WOV-MAIN";
const PLACE = "Bhiwandi warehouse";

const rowOf = (code: string) => screen.getByText(code).closest("tr")!;
const headers = () => screen.getAllByRole("columnheader").map((h) => h.textContent?.trim() ?? "");
/** The cell text under the given column header for a row. */
const cellOf = (code: string, header: string) => {
  const i = headers().findIndex((h) => h === header);
  expect(i, header).toBeGreaterThanOrEqual(0);
  return within(rowOf(code)).getAllByRole("cell")[i].textContent;
};
const buyQty = (code: string) => (screen.getByLabelText(`Buy quantity for ${code}`) as HTMLInputElement).value;
const ready = async () => {
  renderAs(<SuggestedBuys />, "usr-aditi");
  await screen.findByText(/to buy\. Tick lines/);
};
const order = async (number: string) => (await productionOrderRepo.list({ pageSize: 10_000 })).items.find((x) => x.number === number)!;

beforeEach(() => {
  localStorage.clear();
  resetAll();
  vi.mocked(toast).mockClear();
});

describe("Suggested buys: For production column (§4.1)", () => {
  it("sits right after Waiting and shows the seeded need; a line without need shows 0", async () => {
    await ready();
    const h = headers();
    expect(h[h.indexOf("Waiting") + 1]).toBe("For production");
    expect(cellOf(JER, "For production")).toBe("80");
    expect(cellOf(TRY, "For production")).toBe("300");
    expect(cellOf(LBL, "For production")).toBe("0");
    expect(screen.getByText(/^5 lines to buy\./)).toBeTruthy();
  });
});

describe("Suggested buys: which production orders count (R1)", () => {
  it("a closed production order adds no need: JER goes back to 1,887 and 0 for production", async () => {
    await productionOrderRepo.update((await order("PRD-000001")).id, { status: "closed" } as never);
    await ready();
    expect(buyQty(JER)).toBe("1887");
    expect(cellOf(JER, "For production")).toBe("0");
    expect(buyQty(TRY)).toBe("970");
  });

  it("an order whose fabric the factory buys adds no need", async () => {
    await productionOrderRepo.update((await order("PRD-000001")).id, { fabricBy: "factory" } as never);
    await ready();
    expect(buyQty(JER)).toBe("1887");
  });

  it("a cancelled job-work PO adds no need", async () => {
    await poRepo.update("po-in-000224", { status: "cancelled" } as never);
    await ready();
    expect(buyQty(JER)).toBe("1887");
    expect(cellOf(JER, "For production")).toBe("0");
  });
});

describe("Suggested buys: problems alert (R4, §4.1)", () => {
  it("names an explode problem in the alert while the other orders still count", async () => {
    const panel = (await materialRepo.list({ pageSize: 10_000 })).items.find((m) => m.id === "mat-sf-prt-panel")!;
    const { id: _id, createdAt: _c, updatedAt: _u, bom: _b, ...rest } = panel;
    const hollow = await materialRepo.create({ ...rest, code: "SF-HOLLOW", name: "Hollow part" } as Omit<Material, "id" | "createdAt" | "updatedAt">);
    const pack = (await techPackRepo.get("tp-pace-tee-v1"))!;
    await techPackRepo.update(pack.id, { bom: [...pack.bom, { materialId: hollow.id, qtyPerGarment: 1, uom: "pcs" }] } as never);
    await ready();
    const alert = screen.getByRole("alert");
    expect(within(alert).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["PRD-000001 is left out of production needs: Hollow part has no materials list yet."]);
    expect(buyQty(JER)).toBe("1887");
    expect(buyQty(TRY)).toBe("970");
  });

  it("lists one alert line per left-out order", async () => {
    for (const n of ["PRD-000002", "PRD-000003"]) await productionOrderRepo.update((await order(n)).id, { techPackId: "tp-missing" } as never);
    await ready();
    expect(within(screen.getByRole("alert")).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "PRD-000002 is left out of production needs: its tech pack is not loaded.",
      "PRD-000003 is left out of production needs: its tech pack is not loaded.",
    ]);
    // TRY back to its E11 position 530, below min 600: Buy = 1,200 − 530 = 670.
    expect(buyQty(TRY)).toBe("670");
    expect(cellOf(TRY, "For production")).toBe("0");
  });
});

describe("Suggested buys: Production need pill (AC 4)", () => {
  it("a need above supply flips TRY to bom-shortage with the R6 sentence", async () => {
    const o = await order("PRD-000002");
    // 800 → 4,000 pieces: 0.55 × 4,000 = 2,200 − 200 issued = 2,000, + PRD-000003's 60 = 2,060. Position 530 − 2,060 = −1,530; Buy 1,200 + 1,530.
    await productionOrderRepo.update(o.id, { sizeRatio: o.sizeRatio.map((s) => ({ ...s, qty: s.qty * 5 })) } as never);
    await ready();
    const row = within(rowOf(TRY));
    expect(row.getByText("Production need")).toBeTruthy();
    expect(row.getByText(/^Production PRD-000002, PRD-000003 need 2,060 kg not yet issued; [\d,]+ ready; [\d,]+ on order\.$/)).toBeTruthy();
    expect(cellOf(TRY, "For production")).toBe("2,060");
    expect(buyQty(TRY)).toBe("2730");
    expect(within(rowOf(JER)).queryByText("Production need")).toBeNull();
  });
});

describe("Suggested buys: a created draft PO clears the need line (AC 5)", () => {
  it("buying JER's 1,967 lifts the position to the maximum and the line goes", async () => {
    await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: `Select ${JER} for ${PLACE}` }));
    fireEvent.click(screen.getByRole("button", { name: "Create POs" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: `Select ${JER} for ${PLACE}` })).toBeNull());
    expect(screen.getByText(/^4 lines to buy\./)).toBeTruthy();
  });
});
