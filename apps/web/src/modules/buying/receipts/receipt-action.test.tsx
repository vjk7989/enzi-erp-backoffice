// E32.8: "Open corrective action" on a receipt with goods on hold or rejected. GRN-000018 (seed) already has XL on hold without a reason.
import { releaseStock } from "@enzi/domain/stock/receipt-stock";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { sourceHref } from "@/src/modules/making/actions/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { newActionHref } from "@/src/shell/links";
import { ReceiptDetail } from "./receipt-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const href = (problem: string) => newActionHref({ supplier: "sup-kavya", problem, type: "receipt", source: "rcp-000018" });
const link = () => screen.findByRole("link", { name: "Open corrective action" });

beforeEach(() => localStorage.clear());

describe("Open corrective action on a receipt", () => {
  it("fills in the supplier, the defect names and the way back", async () => {
    renderAs(<ReceiptDetail id="rcp-000018" />, "usr-meera");
    expect((await link()).getAttribute("href")).toBe(href("GRN-000018"));
    cleanup();
    await ledgerRepo.append(
      releaseStock({ source: { type: "receipt", id: "rcp-000018" }, skuId: "sku-flex-jogger-charcoal-xs", locationId: "loc-bhiwandi", ownerId: "co-in", from: "awaiting-inspection", to: "rejected", qty: 3, at: "2026-12-20T10:00:00.000Z", by: { role: "qc", name: "Test" } as never, defectTypeId: "def-skipped-stitch" }),
    );
    renderAs(<ReceiptDetail id="rcp-000018" />, "usr-meera");
    const found = await link();
    await waitFor(() => expect(found.getAttribute("href")).toBe(href("GRN-000018: Skipped stitch")));
    expect(sourceHref({ type: "receipt", id: "rcp-000018" })).toBe("/buying/receipts/view?id=rcp-000018");
  });

  it("names both defects of a size held twice", async () => {
    const hold = (defectTypeId: string) =>
      releaseStock({ source: { type: "receipt", id: "rcp-000018" }, skuId: "sku-flex-jogger-charcoal-xs", locationId: "loc-bhiwandi", ownerId: "co-in", from: "awaiting-inspection", to: "held", qty: 2, at: "2026-12-20T10:00:00.000Z", by: { role: "qc", name: "Test" } as never, defectTypeId });
    await ledgerRepo.append([...hold("def-skipped-stitch"), ...hold("def-stain")]);
    renderAs(<ReceiptDetail id="rcp-000018" />, "usr-meera");
    const found = await link();
    await waitFor(() => expect(found.getAttribute("href")).toBe(href("GRN-000018: Skipped stitch, Stain or dirt mark")));
  });

  it("is not offered to the warehouse, nor when everything passed", async () => {
    renderAs(<ReceiptDetail id="rcp-000018" />, "usr-rajesh");
    await screen.findByRole("link", { name: "Open PO-IN-000225" });
    expect(screen.queryByRole("link", { name: "Open corrective action" })).toBeNull();
    cleanup();
    renderAs(<ReceiptDetail id="rcp-000019" />, "usr-meera");
    await screen.findByRole("link", { name: /^Open PO-/ });
    expect(screen.queryByRole("link", { name: "Open corrective action" })).toBeNull();
  });
});
