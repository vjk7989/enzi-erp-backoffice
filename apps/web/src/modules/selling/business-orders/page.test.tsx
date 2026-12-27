import { onHand } from "@enzi/domain/stock/ledger";
import { render, renderHook, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { businessOrderRepo, useCreateBusinessOrder } from "./data";
import { BusinessOrderDetail } from "./detail";
import { BusinessOrderForm } from "./form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeEach(() => localStorage.clear());

const stock = async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;

describe("business orders", () => {
  it("sets aside what is free, and two saves at once never take the same pieces", async () => {
    const before = await stock();
    const at = { locationId: "loc-bhiwandi", ownerId: "co-in" };
    const row = before.find((m) => onHand(before, { ...at, skuId: m.skuId, state: "ready" }) > 5)!;
    const place = { ...at, skuId: row.skuId };
    const qty = onHand(before, { ...place, state: "ready" });
    const first = renderHook(() => useCreateBusinessOrder(), { wrapper: AppProviders }).result;
    const second = renderHook(() => useCreateBusinessOrder(), { wrapper: AppProviders }).result;
    const input = { customerId: "bc-001", poRef: "", lines: [{ skuId: row.skuId, qty, unitPrice: 800 }] };
    const results = await Promise.all([first.current(input), second.current(input)]);
    expect(results.map((r) => r.ok)).toEqual([true, true]);
    const orders = (await businessOrderRepo.list({ pageSize: 10 })).items.sort((x, y) => x.number.localeCompare(y.number));
    expect(orders.map((o) => o.number)).toEqual(["BO-000001", "BO-000002"]);
    const aside = orders.map((o) => o.lines[0]!.reservedQty);
    expect(aside[0]).toBeGreaterThan(0);
    expect(aside[1]).toBe(0);
    expect(onHand(await stock(), { ...place, state: "reserved" }) - onHand(before, { ...place, state: "reserved" })).toBe(aside[0]);
    render(<BusinessOrderDetail id={orders[1]!.id} />, { wrapper: AppProviders });
    expect(await screen.findByRole("heading", { name: "BO-000002" })).toBeInTheDocument();
  });

  it("store staff cannot take an order", async () => {
    localStorage.setItem(SESSION_KEY, "usr-priya");
    render(<BusinessOrderForm />, { wrapper: AppProviders });
    expect(await screen.findByText("Only the founder and customer service take orders.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save order" })).not.toBeInTheDocument();
  });
});
