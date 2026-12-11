import { putawayQueue } from "@enzi/domain/warehouse/putaway";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../../stock/ledger/data";
import { HandheldPutaway } from "./putaway";

const ALL = { pageSize: 100_000 };
const WAREHOUSE = "usr-rajesh";
const queue = async () => putawayQueue((await ledgerRepo.list(ALL)).items, "loc-bhiwandi");
const scan = (label: string, code: string) => {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};
const putMoves = async () => (await ledgerRepo.list(ALL)).items.filter((m) => m.refId?.startsWith("put-") && !m.refId.startsWith("put-seed"));

beforeEach(() => localStorage.clear());

describe("Handheld put away", () => {
  it("refuses a user who cannot move stock", async () => {
    renderAs(<HandheldPutaway />, "usr-aditi");
    expect(await screen.findByText("You can't put stock away here.")).toBeInTheDocument();
  });

  it("says so when the item has nothing waiting", async () => {
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText("Scan an item");
    scan("Scan an item", "sku-flex-jogger-charcoal-m"); // already in a bin
    expect(await screen.findByText("Nothing of this item waits for a bin")).toBeInTheDocument();
    scan("Scan an item", "nonsense");
    expect(await screen.findByText("Nothing of this item waits for a bin")).toBeInTheDocument();
  });

  it("scan item, see the suggested bin, scan it, adjust the quantity and put away; then back to scanning", async () => {
    const row = (await queue())[0]!;
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText("Scan an item");
    scan("Scan an item", row.skuId);
    const suggested = (await screen.findByLabelText("Suggested bins")).textContent!.replace("Go to ", "").split(", ")[0]!;
    expect(suggested).toMatch(/^[A-Z]-\d\d-\d\d$/);
    scan("Scan the bin", suggested);
    expect(await screen.findByLabelText("Quantity")).toHaveTextContent(String(row.qty));
    fireEvent.click(screen.getByRole("button", { name: "One fewer" }));
    fireEvent.click(screen.getByRole("button", { name: "Put away" }));
    expect(await screen.findByRole("status")).toHaveTextContent(`${row.qty - 1} of`);
    expect(await screen.findByLabelText("Scan an item")).toBeInTheDocument();
    const moves = await putMoves();
    expect(moves.map((m) => [m.binId, m.qty])).toEqual([[undefined, -(row.qty - 1)], [suggested, row.qty - 1]]);
    expect(new Set(moves.map((m) => m.refId)).size).toBe(1);
  });

  it("a double click on Put away posts once", async () => {
    const row = (await queue())[0]!;
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText("Scan an item");
    scan("Scan an item", row.skuId);
    const suggested = (await screen.findByLabelText("Suggested bins")).textContent!.replace("Go to ", "").split(", ")[0]!;
    scan("Scan the bin", suggested);
    const button = await screen.findByRole("button", { name: "Put away" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(async () => expect((await putMoves()).length).toBe(2));
  });

  it("shows the put-away sentence when the bin is in the wrong zone", async () => {
    const row = (await queue())[0]!;
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText("Scan an item");
    scan("Scan an item", row.skuId);
    await screen.findByLabelText("Suggested bins");
    scan("Scan the bin", "R-01-04");
    expect(await screen.findByText(/wrong zone/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Put away" })).not.toBeInTheDocument();
    expect(await putMoves()).toEqual([]);
  });

  it("lets the user pick the row when the item waits in more than one state", async () => {
    const row = (await queue())[0]!;
    await ledgerRepo.append([
      { kind: "receipt", skuId: row.skuId, locationId: "loc-bhiwandi", state: "held", ownerId: row.ownerId, qty: 3, at: "2026-12-12T00:00:00.000Z", by: "Test", refType: "receipt", refId: "rcp-test" },
    ] as never);
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText("Scan an item");
    scan("Scan an item", row.skuId);
    fireEvent.click(await screen.findByRole("button", { name: /3 · held/ }));
    expect(await screen.findByLabelText("Suggested bins")).toHaveTextContent(/R-/);
  });
});

describe("Handheld put away: who and mid-flow scans", () => {
  it("a store user, tied to another place, cannot put away at the warehouse", async () => {
    renderAs(<HandheldPutaway />, "usr-priya");
    expect(await screen.findByText("You can't put stock away here.")).toBeInTheDocument();
  });
  it("an item scanned while a bin is awaited switches to that item", async () => {
    const rows = await queue();
    const [a, b] = [rows[0]!, rows.find((r) => r.skuId !== rows[0]!.skuId)!];
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText("Scan an item");
    scan("Scan an item", a.skuId);
    await screen.findByLabelText("Scan the bin");
    scan("Scan the bin", b.skuId);
    expect(await screen.findByText(new RegExp(`${b.qty} waiting`))).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
