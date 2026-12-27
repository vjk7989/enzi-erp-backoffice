import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { renderAs } from "../purchase-orders/test-utils";
import { returnRepo } from "./data";
import { ReturnDetail } from "./return-detail";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const stock = { skuId: "mat-twl-navy", locationId: "loc-bhiwandi", ownerId: "co-in" };

beforeEach(async () => {
  localStorage.clear();
  await returnRepo.update("ret-grt-1", { status: "raised", receiptId: undefined });
  await ledgerRepo.append([{ ...stock, state: "rejected", lotId: "R-1", qty: 50, kind: "opening", refId: "t", at: "2026-12-10T00:00:00.000Z", by: "x" }]);
});

describe("send dialog", () => {
  it("keeps a refusal and what was typed in the dialog, then sends short", async () => {
    renderAs(<ReturnDetail id="ret-grt-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as sent" }));
    expect(screen.queryByRole("button", { name: "Supplier acknowledged it" })).toBeNull();
    const d = within(await screen.findByRole("dialog"));
    const box = await d.findByRole("textbox", { name: /R-1$/ });
    fireEvent.change(box, { target: { value: "999" } });
    fireEvent.click(d.getByRole("button", { name: "Send" }));
    expect(await d.findByRole("alert")).not.toHaveTextContent("mat-twl-navy");
    expect(box).toHaveValue("999");

    fireEvent.change(box, { target: { value: "35" } });
    expect(d.getByText(/35 of 40 m raised/)).toBeInTheDocument();
    for (const other of d.getAllByRole("textbox")) if (other !== box) fireEvent.change(other, { target: { value: "" } });
    fireEvent.click(d.getByRole("button", { name: "Send" }));
    await waitFor(async () => expect((await returnRepo.get("ret-grt-1"))?.status).toBe("sent"));
    expect(onHand((await ledgerRepo.list({ pageSize: 100_000 })).items, { ...stock, lotId: "R-1" })).toBe(15);
    expect(await screen.findByRole("button", { name: "Supplier acknowledged it" })).toBeInTheDocument();
    expect(screen.getByText("Sent from")).toBeInTheDocument();
  });
});
