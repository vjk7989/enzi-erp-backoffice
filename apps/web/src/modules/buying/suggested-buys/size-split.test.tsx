import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { toast } from "@enzi/ui";
import { renderAs } from "../purchase-orders/test-utils";
import { poRepo } from "../purchase-orders/data";
import { SuggestedBuys } from "./suggested-buys";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const S1563 = "Sizes by sales, sold-out days left out: XS 48, S 321, M 462, L 444, XL 115, XXL 173.";
const S1500 = "Sizes by sales, sold-out days left out: XS 46, S 308, M 444, L 426, XL 110, XXL 166.";

beforeAll(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-19T10:00:00+05:30"));
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  resetAll();
  vi.mocked(toast).mockClear();
});

const ready = async () => {
  renderAs(<SuggestedBuys />, "usr-aditi");
  await screen.findByText(/lines to buy/);
};
const rowOf = (code: string) => screen.getByLabelText(`Buy quantity for ${code}`).closest("tr")!;
const draftNotes = async (re: RegExp) => (await poRepo.list({ pageSize: 10_000 })).items.find((p) => p.notes.match(re))?.notes ?? "";

describe("Size split on Suggested buys", () => {
  it("shows the 1563 sentence on the garment line", async () => {
    await ready();
    expect(within(rowOf("GAR-PACE-TEE")).getByText(S1563)).toBeTruthy();
  });

  it("updates for 1500 and shows none for 2.5", async () => {
    await ready();
    const box = screen.getByLabelText("Buy quantity for GAR-PACE-TEE");
    fireEvent.change(box, { target: { value: "1500" } });
    expect(within(rowOf("GAR-PACE-TEE")).getByText(S1500)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Buy quantity for GAR-PACE-TEE"), { target: { value: "2.5" } });
    await waitFor(() => expect(rowOf("GAR-PACE-TEE").textContent).not.toContain("Sizes by sales"));
  });

  it("shows none on a fabric line", async () => {
    await ready();
    expect(rowOf("FAB-JER-EMB").textContent).not.toContain("Sizes by sales");
  });

  it("writes the sizes into the Kavya draft notes and leaves the JER draft alone", async () => {
    await ready();
    for (const c of ["GAR-PACE-TEE", "FAB-JER-EMB"]) fireEvent.click(screen.getByLabelText(new RegExp(`^Select ${c} for`)));
    fireEvent.click(screen.getByRole("button", { name: "Create POs" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("2 draft purchase orders are ready."));
    const kavya = await draftNotes(/GAR-PACE-TEE/);
    expect(kavya).toContain("GAR-PACE-TEE: Below reorder level");
    expect(kavya).toContain(S1563);
    expect(await draftNotes(/FAB-JER-EMB/)).not.toContain("Sizes by sales");
  });

  it("keeps the override reason after the 1500 sentence", async () => {
    await ready();
    fireEvent.click(screen.getByLabelText(/^Select GAR-PACE-TEE for/));
    fireEvent.change(screen.getByLabelText("Buy quantity for GAR-PACE-TEE"), { target: { value: "1500" } });
    fireEvent.change(screen.getByLabelText("Why change GAR-PACE-TEE"), { target: { value: "Cash is tight" } });
    fireEvent.click(screen.getByRole("button", { name: "Create POs" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    const notes = await draftNotes(/GAR-PACE-TEE/);
    expect(notes).toContain(S1500);
    expect(notes.indexOf("Changed from 1,563 to 1,500 pcs")).toBeGreaterThan(notes.indexOf(S1500));
  });
});
