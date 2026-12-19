/** E13.4 AC5 edge cases for the Advance card on the order detail. */
import { fireEvent, screen, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Ctx } from "@enzi/domain/procurement/requisition";

import { poRepo } from "../../buying/purchase-orders/data";
import { PurchaseOrderDetail } from "../../buying/purchase-orders/po-detail";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { journalRepo } from "../data";
import { advanceRepo, recordAdvance } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const AT = "2026-12-19T04:30:00.000Z";
const FINANCE_ID = "usr-farah"; // seed user with the finance role
const finance: Ctx = { user: { id: "usr-test-fin", name: "Test Finance", role: "finance" }, at: AT };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  vi.mocked(toast).mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const card = async () => within(await screen.findByLabelText("Advance"));

describe("Advance card (AC5)", () => {
  it("after a save and before any posting run, the card shows the advance as paid and no journal exists", async () => {
    const r = await recordAdvance({ poId: "po-sg-000001", amount: 1000, paidOn: "2026-12-19" }, finance);
    if (!r.ok) throw new Error(r.error);
    renderAs(<PurchaseOrderDetail id="po-sg-000001" />, FINANCE_ID);
    const c = await card();
    expect(await c.findByText("paid €1,000.00 · left €4,044.50")).toBeInTheDocument();
    expect(c.getByText("ADV-000001")).toBeInTheDocument();
    expect((await journalRepo.list({ pageSize: 1000 })).items.filter((j) => j.source !== "manual" && j.source.type === "supplier-advance")).toHaveLength(0);
  });

  it("a refunded advance is listed but not counted as paid", async () => {
    const r = await recordAdvance({ poId: "po-sg-000001", amount: 1000, paidOn: "2026-12-19" }, finance);
    if (!r.ok) throw new Error(r.error);
    await advanceRepo.update(r.advance.id, { status: "refunded" });
    renderAs(<PurchaseOrderDetail id="po-sg-000001" />, FINANCE_ID);
    const c = await card();
    expect(await c.findByText("ADV-000001")).toBeInTheDocument();
    expect(c.getByText("paid €0.00 · left €5,044.50")).toBeInTheDocument();
  });

  it("an order whose terms put the % after the word shows no card", async () => {
    await poRepo.update("po-sg-000003", { paymentTerms: "Advance 30%, balance on shipment" });
    renderAs(<PurchaseOrderDetail id="po-sg-000003" />, FINANCE_ID);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByLabelText("Advance")).not.toBeInTheDocument();
  });

  it("an empty amount shows the amount sentence and saves nothing", async () => {
    renderAs(<PurchaseOrderDetail id="po-sg-000001" />, FINANCE_ID);
    fireEvent.click((await card()).getByRole("button", { name: "Record an advance" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Record the advance" }));
    expect(await within(dialog).findByText("Enter the advance paid, above zero.")).toBeInTheDocument();
    expect((await advanceRepo.list({ pageSize: 10 })).items).toHaveLength(0);
    expect(toast).not.toHaveBeenCalled();
  });
});
