import { putawayQueue } from "@enzi/domain/warehouse/putaway";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { Putaway } from "./putaway";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
beforeEach(() => localStorage.clear());

const queue = async () => putawayQueue((await ledgerRepo.list({ pageSize: 100000 })).items, "loc-bhiwandi");

describe("Putaway", () => {
  it("lists the queue with a suggestion and puts a row away on accept", async () => {
    renderAs(<Putaway />, "usr-rajesh");
    const before = await queue();
    const accept = await screen.findAllByRole("button", { name: "Accept suggestion" });
    expect(screen.getAllByText(/^Suggested:/).length).toBeGreaterThan(0);
    fireEvent.click(accept[0]);
    await waitFor(async () => expect((await queue()).length).toBe(before.length - 1));
  });
  it("shows a refusal for a wrong bin", async () => {
    renderAs(<Putaway />, "usr-rajesh");
    fireEvent.click((await screen.findAllByRole("button", { name: "Other bin" }))[0]);
    const field = await screen.findByRole("textbox");
    fireEvent.change(field, { target: { value: "R-01-01" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(await screen.findByText(/wrong zone/)).toBeInTheDocument();
  });
  it("is read-only for a user who cannot move stock", async () => {
    renderAs(<Putaway />, "usr-aditi");
    await screen.findByText("You can view this but not change it.");
    expect(screen.queryByRole("button", { name: "Accept suggestion" })).not.toBeInTheDocument();
  });
});
