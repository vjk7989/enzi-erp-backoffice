// E32.7 edges on screen: filters with totals and CSV, the inspections behind a row, wrong dates, an empty period.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";

import { DefectReport } from "./report";

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (orig) => ({
  ...(await orig<typeof import("../../buying/reports/csv")>()),
  downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }),
}));

const KAVYA = "Kavya Apparels Tiruppur";
let seq = 0;
/** Goods that go from waiting to held or rejected, as two ledger rows. */
const change = (to: "held" | "rejected", qty: number, skuId: string, ref: [string, string], defectTypeId?: string) =>
  [
    { state: "awaiting-inspection", qty: -qty },
    { state: to, qty },
  ].map((r) => ({
    ...r,
    id: `mv-edge-${++seq}`,
    kind: "state-change",
    at: "2026-12-12T06:00:00.000Z",
    skuId,
    locationId: "loc-bhiwandi",
    ownerId: "co-in",
    refType: ref[0],
    refId: ref[1],
    ...(defectTypeId ? { defectTypeId } : {}),
    by: "Meera Iyer",
    createdAt: "2026-12-12T06:00:00.000Z",
    updatedAt: "2026-12-12T06:00:00.000Z",
  }));

beforeEach(() => {
  localStorage.clear();
  csv.downloads.length = 0;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.setItem(
    "enzi:v1:stock-movements",
    JSON.stringify([
      ...change("held", 1234.5, "mat-jer-charcoal", ["receipt", "rcp-000005"], "def-stain"),
      ...change("rejected", 10.25, "mat-jer-ember", ["receipt", "rcp-000001"], "def-weave-fault"),
      ...change("rejected", 3, "sku-flex-jogger-charcoal-m", ["receipt", "rcp-000018"], "def-skipped-stitch"),
      ...change("rejected", 2, "sku-flex-jogger-charcoal-m", ["transfer", "tr-1"]),
    ]),
  );
});

const period = (from: string, to: string) => {
  fireEvent.change(screen.getByLabelText("From"), { target: { value: from } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: to } });
};
const show = async () => {
  renderAs(<DefectReport />, "usr-meera");
  period("2026-12-01", "2026-12-31");
  await screen.findByRole("table", { name: "Defect report" });
};
const table = () => screen.getByRole("table", { name: "Defect report" });
const exportButton = () => screen.getByRole("button", { name: "Export CSV" });
const text = (els: HTMLElement[]) => els.map((e) => e.textContent ?? "");
/** Everything but the last column, which holds the link to the inspections. */
const grid = () => {
  const [, ...trs] = within(table()).getAllByRole("row");
  const cells = trs.map((tr) => text(within(tr).getAllByRole("cell")).slice(0, -1));
  return { head: text(within(table()).getAllByRole("columnheader")).slice(0, -1), body: cells.slice(0, -1), total: cells.at(-1)! };
};
const pick = (filter: string, option: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: filter }), { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
};
const num = (s: string) => Number(s.replace(/,/g, ""));

/** The total row is the sum of the rows in sight, and the file holds the same rows. */
const expectTiesOut = () => {
  const { head, body, total } = grid();
  expect(total.slice(2).map(num)).toEqual(head.slice(2).map((_, c) => body.reduce((t, r) => t + num(r[c + 2]!), 0)));
  fireEvent.click(exportButton());
  const file = csv.downloads.at(-1)!;
  expect(file.name).toBe("defect-report.csv");
  expect(file.text.split("\r\n").map((l) => l.split(","))).toEqual([head, ...body.map((r) => [r[0], r[1], ...r.slice(2).map((v) => String(num(v)))])]);
};

describe("rows, totals and the file (AC 4)", () => {
  it("shows kilos beside pieces, most found first, and the file equals the table", async () => {
    await show();
    const { head, body, total } = grid();
    expect(head).toEqual(["Defect type", "Supplier", "Defects found", "Held (kg)", "Rejected (pcs)", "Rejected (kg)"]);
    expect(body.map((r) => [r[0], ...r.slice(2)])).toEqual([
      ["Skipped stitch", "8", "0", "3", "0"],
      ["Loose thread", "5", "0", "0", "0"],
      ["Needle fragment", "1", "0", "0", "0"],
      ["Shade difference", "1", "0", "0", "0"],
      ["Not typed", "0", "0", "2", "0"],
      ["Stain or dirt mark", "0", "1,234.5", "0", "0"],
      ["Weaving or knitting fault", "0", "0", "0", "10.25"],
    ]);
    expect(body[4]![1]).toBe("No supplier");
    expect(total).toEqual(["Total", "", "15", "1,234.5", "5", "10.25"]);
    expectTiesOut();
  });

  it("totals and the file follow the supplier filter, the group filter and both", async () => {
    await show();
    const names = () => grid().body.map((r) => r[0]);
    pick("Group", "Stitching");
    expect(names()).toEqual(["Skipped stitch", "Loose thread"]);
    expectTiesOut();
    pick("Group", "All groups");
    pick("Supplier", "No supplier");
    expect(names()).toEqual(["Not typed"]);
    expectTiesOut();
    const shree = "Shree Textiles Surat";
    pick("Supplier", shree);
    expect(names()).toEqual(["Stain or dirt mark", "Weaving or knitting fault"]);
    expectTiesOut();
    pick("Group", "Fabric");
    expect(names()).toEqual(["Weaving or knitting fault"]);
    expect(grid().total.slice(2)).not.toContain("1,234.5");
    expectTiesOut();
  });
});

describe("the inspections behind a row (AC 3)", () => {
  it("lists each inspection by number with its link; a row without inspections has nothing to open", async () => {
    await show();
    const body = within(table()).getAllByRole("row").slice(1, -1);
    expect(body.map((r) => within(r).queryAllByRole("button").length)).toEqual([1, 1, 1, 1, 0, 0, 0]);
    fireEvent.click(within(body[1]!).getByRole("button"));
    const dialog = within(screen.getByRole("dialog", { name: "Loose thread" }));
    expect(dialog.getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["INS-000001", "/making/inspections/view?id=ins-000001"],
      ["INS-000003", "/making/inspections/view?id=ins-000003"],
    ]);
    expect(within(body[1]!).getAllByRole("cell", { hidden: true })[1]).toHaveTextContent(KAVYA);
  });
});

describe("periods with nothing to show (AC 1)", () => {
  it("dates the wrong way round: one message, no table and no file; the same day at both ends is fine", async () => {
    await show();
    period("2026-12-11", "2026-12-10");
    expect(screen.getByRole("alert")).toHaveTextContent("The end date is before the start date.");
    expect(screen.queryByRole("table")).toBeNull();
    expect(exportButton()).toBeDisabled();
    period("2026-12-11", "2026-12-11");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(grid().body.map((r) => r[0])).toEqual(["Needle fragment"]);
  });

  it("an empty period says so and offers no file", async () => {
    await show();
    period("2025-01-01", "2025-01-31");
    await waitFor(() => expect(screen.getByText("No defects in this period.")).toBeInTheDocument());
    expect(screen.queryByRole("table")).toBeNull();
    expect(exportButton()).toBeDisabled();
  });
});
