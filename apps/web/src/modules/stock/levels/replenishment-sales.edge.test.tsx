// S3.4.3 edge cases: Replenishment ranks scarce stock by real store sales from the live ledger (useSales4w).
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo, useAppendMovements } from "../ledger/data";
import { Replenishment } from "../replenishment/replenishment";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const SKU = "sku-shift-hoodie-ember-xxl"; // seed: Bandra served 2 of the scarce warehouse stock, the others 0
const LABEL = "Shift Hoodie · Ember · XXL";
const BANDRA = "Mumbai Bandra store";
const KHAN = "Delhi Khan Market store";
const box = (store: string) => screen.findByRole("checkbox", { name: `Select ${LABEL} for ${store}` });
const search = () => fireEvent.change(screen.getByRole("searchbox", { name: "Search the table" }), { target: { value: LABEL } });
const at = (hh: number, mm = 0) => new Date(2026, 11, 11, hh, mm).toISOString();
/** A net-zero till sale at a store: stock in, then sold, so only the sales figure moves. */
const tillSale = (locationId: string, qty: number, when: string) => {
  const place = { skuId: SKU, locationId, state: "ready" as const, ownerId: "co-in", at: when, by: "Edge" };
  return [
    { ...place, qty, kind: "opening" as const },
    { ...place, qty: -qty, kind: "sale" as const, refType: "pos-sale", refId: "EDGE-1" },
  ];
};

function AppendButton({ batch }: { batch: Parameters<typeof ledgerRepo.append>[0] }) {
  const append = useAppendMovements();
  return (
    <button type="button" onClick={() => append.mutate(batch)}>
      edge-append
    </button>
  );
}

beforeEach(() => {
  resetAll();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12, 0) });
});
afterEach(() => vi.useRealTimers());

describe("Replenishment ranks by real store sales", () => {
  it("with the seed, Bandra (most sales) is served and Khan is not", async () => {
    renderAs(<Replenishment />, "usr-rajesh");
    await screen.findByRole("searchbox", { name: "Search the table" });
    search();
    expect(await box(BANDRA)).toBeEnabled();
    expect(await box(KHAN)).toBeDisabled();
  });

  it("a till sale at Khan before the page opens moves Khan up and Bandra down", async () => {
    await ledgerRepo.append(tillSale("loc-store-khan", 40, at(0, 1)));
    renderAs(<Replenishment />, "usr-rajesh");
    await screen.findByRole("searchbox", { name: "Search the table" });
    search();
    expect(await box(KHAN)).toBeEnabled();
    expect(await box(BANDRA)).toBeDisabled();
  });

  it("a till sale recorded while the page is open moves the ranking at once", async () => {
    renderAs(
      <>
        <AppendButton batch={tillSale("loc-store-khan", 40, at(23, 59))} />
        <Replenishment />
      </>,
      "usr-rajesh",
    );
    await screen.findByRole("searchbox", { name: "Search the table" });
    search();
    expect(await box(BANDRA)).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "edge-append" }));
    await waitFor(async () => expect(await box(KHAN)).toBeEnabled());
    expect(await box(BANDRA)).toBeDisabled();
  });

  it("a sale outside the 28-day window (day 29, 13 Nov 23:59 local) does not move Khan up", async () => {
    await ledgerRepo.append(tillSale("loc-store-khan", 40, new Date(2026, 10, 13, 23, 59).toISOString()));
    renderAs(<Replenishment />, "usr-rajesh");
    await screen.findByRole("searchbox", { name: "Search the table" });
    search();
    expect(await box(BANDRA)).toBeEnabled();
    expect(await box(KHAN)).toBeDisabled();
  });
});
