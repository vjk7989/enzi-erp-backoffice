import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { StoreSplit } from "./store-split";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 10, 0));
});
afterEach(() => vi.useRealTimers());

const open = async () => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: "Receipt" }), { key: "Enter" });
};
const pick = async (name: RegExp) => {
  await open();
  fireEvent.click(await screen.findByRole("option", { name }));
};
const bySize = () => within(screen.getByRole("table", { name: "By size" }));

describe("StoreSplit", () => {
  it("lists garment receipts newest first and asks for a pick", async () => {
    renderAs(<StoreSplit />, "usr-rajesh");
    expect(await screen.findByText("Pick a receipt to see where its pieces should go.")).toBeInTheDocument();
    await open();
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options[0]).toBe("GRN-000018 · Drift Jogger, stitched · 8 Dec 2026");
    expect(options.findIndex((o) => o?.startsWith("GRN-000019"))).toBeGreaterThan(0);
  });

  it("shows the GRN-000019 split with 13 ticked rows and XXL rows that cannot be ticked", async () => {
    renderAs(<StoreSplit />, "usr-rajesh");
    await pick(/^GRN-000019/);
    expect(await screen.findByText("GRN-000019 · 400 pieces received. 52 go to 4 stores; the rest stay at Bhiwandi warehouse.")).toBeInTheDocument();
    const l = bySize().getByRole("row", { name: /^L / });
    expect(within(l).getAllByRole("cell").map((c) => c.textContent)).toEqual(["L", "100", "11", "38", "0", "11"]);
    const boxes = screen.getAllByRole("checkbox", { name: /^Select / });
    const xxl = boxes.filter((b) => /XXL for/.test(b.getAttribute("aria-label")!));
    expect(xxl).toHaveLength(4);
    xxl.forEach((b) => expect(b).toBeDisabled());
    expect(boxes.filter((b) => (b as HTMLInputElement).checked || b.getAttribute("aria-checked") === "true")).toHaveLength(13);
  });

  it("requests 4 transfers once, even on a triple click, then shows nothing left to send", async () => {
    renderAs(<StoreSplit />, "usr-rajesh");
    await pick(/^GRN-000019/);
    const button = await screen.findByRole("button", { name: "Create transfers" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByText("Requested from GRN-000019:")).toBeInTheDocument();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith("4 transfers are requested.");
    expect(screen.getAllByRole("link", { name: /^TR-/ }).filter((a) => a.getAttribute("href")?.includes("transfers"))).toHaveLength(4);
    expect(await screen.findByText("GRN-000019 · 400 pieces received. Nothing goes to stores right now; the pieces stay at Bhiwandi warehouse.")).toBeInTheDocument();
  });

  it("GRN-000018 sends 27 pieces to 2 stores", async () => {
    renderAs(<StoreSplit />, "usr-rajesh");
    await pick(/^GRN-000018/);
    expect(await screen.findByText("GRN-000018 · 300 pieces received. 27 go to 2 stores; the rest stay at Bhiwandi warehouse.")).toBeInTheDocument();
  });

  it("a qc user sees the tables but no checkboxes and no button", async () => {
    renderAs(<StoreSplit />, "usr-meera");
    await pick(/^GRN-000019/);
    expect(await screen.findByRole("table", { name: "By size" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create transfers" })).not.toBeInTheDocument();
    expect(screen.getByText(/You can view this but not ask for stock to be sent\./)).toBeInTheDocument();
  });

  it("a store user is refused", async () => {
    renderAs(<StoreSplit />, "usr-priya");
    expect(await screen.findByText(/access/i)).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
});
