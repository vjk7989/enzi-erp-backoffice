import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { shippable } from "@enzi/domain/warehouse/incoming";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { arrivalRepo } from "@/src/modules/warehouse/arrivals/data";
import { incomingRepo } from "./data";
import { IncomingList } from "./list";

let search = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(search) }));

const ALL = { pageSize: 500 };
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <IncomingList />
    </QueryClientProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  search = "";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 15, 10));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("incoming shipments seed and list", () => {
  it("seeds four shipments whose quantities fit their order lines", async () => {
    const shipments = (await incomingRepo.list(ALL)).items;
    const pos = (await poRepo.list(ALL)).items;
    const arrivals = (await arrivalRepo.list(ALL)).items;
    const receipts = (await receiptRepo.list(ALL)).items;
    expect(shipments).toHaveLength(4);
    for (const s of shipments)
      for (const l of s.lines) {
        const line = pos.find((p) => p.id === l.poId)!.lines.find((x) => x.id === l.poLineId)!;
        const others = shipments.filter((o) => o.id !== s.id);
        expect(l.qty).toBeLessThanOrEqual(shippable(line, others, arrivals, receipts).max);
      }
  });

  it.each([
    ["", 4],
    ["on-the-way", 1],
    ["late", 0],
    ["at-the-gate", 1],
    ["received", 0],
  ])("chip '%s' shows %i rows, as its count says", async (group, n) => {
    search = group ? `show=${group}` : "";
    show();
    await screen.findByText(`${n} of 4 shipments, newest number first`);
    const chips = screen.getByLabelText("Show shipments");
    for (const label of ["On the way 1", "Late 0", "At the gate 1", "Received 0", "All 4"]) expect(within(chips).getByText(label)).toBeTruthy();
    expect(screen.queryAllByText(/^ISH-\d+$/)).toHaveLength(n);
  });
});
