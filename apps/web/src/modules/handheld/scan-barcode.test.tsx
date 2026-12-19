import { putawayQueue } from "@enzi/domain/warehouse/putaway";
import { fireEvent, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { orderRepo } from "@/src/modules/selling/orders/data";
import { shipmentRepo } from "@/src/modules/selling/shipments/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { startCount } from "@/src/modules/stock/counts/data";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { combinedPickList, useStartPicking } from "@/src/modules/warehouse/order-picks/data";
import { CountSheet } from "./count/count";
import { Pick } from "./pick/pick";
import { HandheldPutaway } from "./putaway/putaway";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const ALL = { pageSize: 100_000 };
const GTIN = "5901234123457";
const scanIn = (label: RegExp | string, code: string) => {
  const input = typeof label === "string" ? screen.getByLabelText(label) : screen.getByRole("textbox", { name: label });
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};
/** Gives one SKU the GTIN, written through the style as the system would. */
const giveGtin = async (styleId: string, skuId: string) => {
  const style = (await styleRepo.get(styleId))!;
  await styleRepo.update(styleId, { gtins: { ...style.gtins, [skuId]: GTIN } });
};

beforeEach(() => localStorage.clear());

describe("Handheld: a SKU scan accepts the GTIN", () => {
  it("count: the GTIN counts the piece, as the code does", async () => {
    await giveGtin("sty-pace-tee", "sku-pace-tee-charcoal-m");
    await startCount("cnt-seed-1", []);
    renderAs(<CountSheet />, "usr-priya");
    fireEvent.click(await screen.findByRole("button", { name: /CNT-000001/ }));
    scanIn("Scan a bin or an item", GTIN);
    scanIn("Scan a bin or an item", GTIN);
    expect(await screen.findByText("2")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("put away: the GTIN finds the item waiting for a bin", async () => {
    const row = (await putawayQueue((await ledgerRepo.list(ALL)).items, "loc-bhiwandi"))[0]!;
    const styleId = (await styleRepo.list(ALL)).items.find((s) => row.skuId.startsWith(`sku-${s.code}-`.toLowerCase()))!.id;
    await giveGtin(styleId, row.skuId);
    renderAs(<HandheldPutaway />, "usr-rajesh");
    await screen.findByLabelText("Scan an item");
    scanIn("Scan an item", GTIN);
    expect(await screen.findByLabelText("Suggested bins")).toBeInTheDocument();
  });

  it("pick: the GTIN picks the row's item and the row shows a picture or swatch beside its name", async () => {
    localStorage.setItem(SESSION_KEY, "usr-rajesh");
    const start = renderHook(() => useStartPicking(), { wrapper: ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders> }).result.current;
    expect((await start(["ord-seed-02", "ord-seed-03"])).ok).toBe(true);
    const orders = (await orderRepo.list(ALL)).items;
    const ships = (await shipmentRepo.list(ALL)).items.filter((s) => s.status === "pick");
    const first = combinedPickList(ships, orders, (await ledgerRepo.list(ALL)).items, () => undefined)[0]!;
    const styleId = (await styleRepo.list(ALL)).items.find((s) => first.skuId.startsWith(`sku-${s.code}-`.toLowerCase()))!.id;
    await giveGtin(styleId, first.skuId);
    renderAs(<Pick />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Online orders" }));
    await screen.findByLabelText("Progress");
    expect(document.querySelector(".size-24, img")).not.toBeNull();
    if (first.binId) scanIn(/^Scan/, first.binId);
    scanIn(/^Scan/, GTIN);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Wrong item")).not.toBeInTheDocument();
  });
});
