import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { localToday } from "@enzi/domain/dates";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { toast } from "@enzi/ui";
import { renderAs } from "../purchase-orders/test-utils";
import { poRepo } from "../purchase-orders/data";
import { SuggestedBuys } from "./suggested-buys";

// A switch that hides the Pace Tee ember store sales from the ledger hook, to get an empty size curve.
const ledger = vi.hoisted(() => ({ hideTeeSales: false }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
vi.mock("@/src/modules/stock/ledger/data", async (orig) => {
  const mod = await orig<typeof import("@/src/modules/stock/ledger/data")>();
  return {
    ...mod,
    useMovements: (...args: Parameters<typeof mod.useMovements>) => {
      const q = mod.useMovements(...args);
      if (!ledger.hideTeeSales || !q.data) return q;
      return { ...q, data: q.data.filter((m) => !(m.skuId.startsWith("sku-pace-tee-ember-") && (m.kind === "sale" || m.kind === "sale-return"))) };
    },
  };
});

const TEE = "GAR-PACE-TEE";
const JER = "FAB-JER-EMB";
const SIZES = "Sizes by sales";
const NO_SALES = "No sales of this colour in 28 days, so there is no size split.";
const S1563 = "Sizes by sales, sold-out days left out: XS 48, S 321, M 462, L 444, XL 115, XXL 173.";

beforeAll(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-19T10:00:00+05:30"));
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  resetAll();
  ledger.hideTeeSales = false;
  vi.mocked(toast).mockClear();
});

const ready = async () => {
  renderAs(<SuggestedBuys />, "usr-aditi");
  await screen.findByText(/lines to buy/);
};
// The table remounts the input on each change, so every step looks the input up again.
const setQty = (code: string, v: string) => fireEvent.change(screen.getByLabelText(`Buy quantity for ${code}`), { target: { value: v } });
const rowText = (code: string) => screen.getByLabelText(`Buy quantity for ${code}`).closest("tr")!.textContent ?? "";
const tick = (code: string) => fireEvent.click(screen.getByLabelText(new RegExp(`^Select ${code} for`)));
const notesWith = async (code: string) => (await poRepo.list({ pageSize: 10_000 })).items.filter((p) => p.notes.includes(`${code}:`));

describe("Size split on Suggested buys: edges", () => {
  it("runs on the pinned day", () => {
    expect(localToday()).toBe("2026-12-19");
  });

  it("updates the sentence on every keystroke and clears it for an invalid qty", async () => {
    await ready();
    setQty(TEE, "1");
    await waitFor(() => expect(rowText(TEE)).toContain("Sizes by sales, sold-out days left out: M 1."));
    setQty(TEE, "7");
    await waitFor(() => expect(rowText(TEE)).toContain("Sizes by sales, sold-out days left out: S 1, M 2, L 2, XL 1, XXL 1."));
    for (const bad of ["", "0", "-5", "abc"]) {
      setQty(TEE, bad);
      await waitFor(() => expect(rowText(TEE)).not.toContain(SIZES));
      expect(rowText(TEE)).not.toContain(NO_SALES);
    }
    setQty(TEE, "1563");
    await waitFor(() => expect(within(screen.getByLabelText(`Buy quantity for ${TEE}`).closest("tr")!).getByText(S1563)).toBeTruthy());
  });

  it("keeps the fabric line free of any size sentence, even after its qty changes", async () => {
    await ready();
    setQty(JER, "1000");
    await waitFor(() => expect(screen.getByLabelText(`Why change ${JER}`)).toBeTruthy());
    expect(rowText(JER)).not.toContain(SIZES);
    expect(rowText(JER)).not.toContain(NO_SALES);
  });

  it("shows the no-sales sentence for a colour with no sales, and keeps it out of the PO notes", async () => {
    ledger.hideTeeSales = true;
    await ready();
    await waitFor(() => expect(rowText(TEE)).toContain(NO_SALES));
    expect(rowText(TEE)).not.toContain(SIZES);
    tick(TEE);
    fireEvent.click(screen.getByRole("button", { name: "Create POs" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    const [po] = await notesWith(TEE);
    expect(po.notes).toContain(`${TEE}: Below reorder level`);
    expect(po.notes).not.toContain("No sales of this colour");
    expect(po.notes).not.toContain(SIZES);
  });

  it("writes the sentence once and makes one draft on a double Create", async () => {
    await ready();
    tick(TEE);
    const btn = screen.getByRole("button", { name: "Create POs" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    await new Promise((r) => setTimeout(r, 50));
    const pos = await notesWith(TEE);
    expect(pos).toHaveLength(1);
    expect(pos[0].notes.split(SIZES)).toHaveLength(2);
    expect(pos[0].notes).toContain(`Used 0 pcs in 28 days. ${S1563}`);
  });

  it("writes the 7-piece split for an edited qty of 7", async () => {
    await ready();
    tick(TEE);
    setQty(TEE, "7");
    fireEvent.change(screen.getByLabelText(`Why change ${TEE}`), { target: { value: "Sample run" } });
    fireEvent.click(screen.getByRole("button", { name: "Create POs" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    const [po] = await notesWith(TEE);
    expect(po.notes).toContain("Sizes by sales, sold-out days left out: S 1, M 2, L 2, XL 1, XXL 1.");
    expect(po.notes).not.toContain(S1563);
  });
});
