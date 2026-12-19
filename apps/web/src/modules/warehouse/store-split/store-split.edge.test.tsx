import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { StoreSplit } from "./store-split";

// Edge cases for the E28.2 page (R5 options, R7 rows, R8 ticks and create, roles), from the spec only.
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
const boxes = () => screen.getAllByRole("checkbox", { name: /^Select / });
const isOn = (b: HTMLElement) => (b as HTMLInputElement).checked || b.getAttribute("aria-checked") === "true";
const box = (size: string, store: string) => screen.getByRole("checkbox", { name: new RegExp(` · ${size} for ${store}$`) });
const storeRow = (size: string, store: string) => screen.getAllByRole("row").find((r) => r.textContent?.includes(store) && new RegExp(` · ${size}(?![A-Z])`).test(r.textContent ?? ""));
const WHY_KHAN_L = "Needs 7 to reach 8: 1 ready. Sells 6.5 a week (26 in 28 days in stock). Gets none: faster stores took the 11 pieces.";
const WHY_JUBILEE_L = "Needs 8 to reach 8: 0 ready. Sells 7 a week (10 in 10 days in stock). Gets 6: faster stores came first.";

describe("StoreSplit edges", () => {
  it("R5: exactly the two garment receipts at Bhiwandi, newest first, with full labels", async () => {
    renderAs(<StoreSplit />, "usr-rajesh");
    await open();
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toEqual(["GRN-000018 · Drift Jogger, stitched · 8 Dec 2026", "GRN-000019 · Pace Tee, stitched · 14 Nov 2026"]);
  });

  it("R7 reasons show in the By store table for Jubilee L and Khan L", async () => {
    renderAs(<StoreSplit />, "usr-rajesh");
    await pick(/^GRN-000019/);
    expect(await screen.findByText(WHY_KHAN_L)).toBeInTheDocument();
    expect(screen.getByText(WHY_JUBILEE_L)).toBeInTheDocument();
    expect(box("L", "Delhi Khan Market store")).toBeDisabled();
    expect(isOn(box("L", "Hyderabad Jubilee Hills store"))).toBe(true);
  });

  it("GRN-000018: M is 80 received, 17 ready, 80 awaiting inspection, 4 to stores; no Jubilee S and no L rows", async () => {
    renderAs(<StoreSplit />, "usr-rajesh");
    await pick(/^GRN-000018/);
    const m = within(await screen.findByRole("table", { name: "By size" })).getByRole("row", { name: /^M / });
    const cells = within(m).getAllByRole("cell").map((c) => c.textContent);
    expect([cells[0], cells[1], cells[2], cells[3], cells[5]]).toEqual(["M", "80", "17", "80", "4"]);
    const labels = boxes().map((b) => b.getAttribute("aria-label"));
    expect(labels.some((l) => / · S for Hyderabad Jubilee Hills store$/.test(l!))).toBe(false);
    expect(labels.some((l) => / · L for /.test(l!))).toBe(false);
    expect(boxes().filter(isOn)).toHaveLength(8);
  });

  it("unticking one row leaves it out of the transfers; the summary then counts 1 store", async () => {
    renderAs(<StoreSplit />, "usr-rajesh");
    await pick(/^GRN-000019/);
    await screen.findByText(/52 go to 4 stores/);
    fireEvent.click(box("L", "Mumbai Bandra store"));
    expect(isOn(box("L", "Mumbai Bandra store"))).toBe(false);
    expect(boxes().filter(isOn)).toHaveLength(12);
    const button = screen.getByRole("button", { name: "Create transfers" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(await screen.findByText("Requested from GRN-000019:")).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith("4 transfers are requested.");
    // Bandra L (5) was not asked for; Jubilee's 6 now lower free L from 11 to 5, which Bandra still needs.
    expect(await screen.findByText("GRN-000019 · 400 pieces received. 5 go to 1 store; the rest stay at Bhiwandi warehouse.")).toBeInTheDocument();
  });

  it("unticking every row disables Create transfers", async () => {
    renderAs(<StoreSplit />, "usr-rajesh");
    await pick(/^GRN-000019/);
    await screen.findByText(/52 go to 4 stores/);
    for (let n = 0; n < 13 && boxes().some(isOn); n++) fireEvent.click(boxes().find(isOn)!);
    expect(boxes().filter(isOn)).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Create transfers" })).toBeDisabled();
  });

  it("picking another receipt starts with every row ticked again and clears the created card", async () => {
    renderAs(<StoreSplit />, "usr-rajesh");
    await pick(/^GRN-000019/);
    await screen.findByText(/52 go to 4 stores/);
    fireEvent.click(box("L", "Mumbai Bandra store"));
    await pick(/^GRN-000018/);
    await screen.findByText(/27 go to 2 stores/);
    await pick(/^GRN-000019/);
    await screen.findByText(/52 go to 4 stores/);
    expect(boxes().filter(isOn)).toHaveLength(13);
    expect(isOn(box("L", "Mumbai Bandra store"))).toBe(true);
  });

  it("a double click on GRN-000018 requests 2 transfers once, then nothing is left to send", async () => {
    renderAs(<StoreSplit />, "usr-rajesh");
    await pick(/^GRN-000018/);
    const button = await screen.findByRole("button", { name: "Create transfers" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByText("Requested from GRN-000018:")).toBeInTheDocument();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith("2 transfers are requested.");
    expect(screen.getAllByRole("link", { name: /^TR-/ })).toHaveLength(2);
    expect(await screen.findByText("GRN-000018 · 300 pieces received. Nothing goes to stores right now; the pieces stay at Bhiwandi warehouse.")).toBeInTheDocument();
    await waitFor(() => expect(button).toBeDisabled());
  });

  it("an auditor sees the split view-only", async () => {
    renderAs(<StoreSplit />, "usr-anil");
    await pick(/^GRN-000019/);
    expect(await screen.findByText(WHY_KHAN_L)).toBeInTheDocument();
    expect(storeRow("L", "Delhi Khan Market store")).toBeTruthy();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create transfers" })).not.toBeInTheDocument();
    expect(screen.getByText(/You can view this but not ask for stock to be sent\./)).toBeInTheDocument();
  });

  it("a sourcing user can request and gets no view-only sentence", async () => {
    renderAs(<StoreSplit />, "usr-aditi");
    await pick(/^GRN-000019/);
    await screen.findByText(/52 go to 4 stores/);
    expect(screen.getByRole("button", { name: "Create transfers" })).toBeInTheDocument();
    expect(screen.queryByText(/You can view this but not ask/)).not.toBeInTheDocument();
  });

  it("finance has no Warehouse area: AccessDenied and no receipt select", async () => {
    renderAs(<StoreSplit />, "usr-farah");
    expect(await screen.findByText("You don't have access to Warehouse.")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create transfers" })).not.toBeInTheDocument();
  });
});
