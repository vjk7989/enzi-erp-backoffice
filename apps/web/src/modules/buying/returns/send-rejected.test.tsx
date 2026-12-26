import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { InspectionQueue } from "@/src/modules/stock/inspection/inspection-queue";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "../receipts/data";
import { ReturnForm } from "./return-form";

const nav = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.query) }));

beforeEach(() => localStorage.clear());

describe("send rejected goods back", () => {
  it("offers it from the inspection page and fills the quantity and reason", async () => {
    const receipt = (await receiptRepo.get("rcp-000018"))!;
    const at = "2026-12-20T09:00:00.000Z";
    const base = { at, by: "Meera", skuId: "sku-flex-jogger-charcoal-m", locationId: receipt.locationId, ownerId: "co-in", kind: "state-change" as const, refType: "receipt", refId: receipt.id };
    await ledgerRepo.append([
      { ...base, state: "awaiting-inspection", qty: -3 },
      { ...base, state: "rejected", qty: 3, defectTypeId: "def-uneven-hem" },
    ]);

    const queue = renderAs(<InspectionQueue />);
    const table = within(await screen.findByRole("table", { name: "Rejected, still here" }));
    expect(table.getByRole("cell", { name: "Uneven hem" })).toBeInTheDocument();
    const href = table.getByRole("link", { name: `Send back ${receipt.number}` }).getAttribute("href")!;
    expect(href).toBe("/buying/returns/new?receipt=rcp-000018&kind=rejected");
    queue.unmount();

    nav.query = href.split("?")[1]!;
    renderAs(<ReturnForm />);
    expect(await screen.findByLabelText("Why is this being raised?")).toHaveValue("Uneven hem");
    expect(screen.getByRole("textbox", { name: /^Quantity for / })).toHaveValue("3");
  });
});
