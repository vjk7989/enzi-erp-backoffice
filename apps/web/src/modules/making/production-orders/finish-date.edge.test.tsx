// E34.4 edges: "New finish date" on the production order page and the list.
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Ctx } from "@enzi/domain/procurement/requisition";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";

import { newFinishDate, productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";
import { ProductionOrderList } from "./list";

const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 13, 12) });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const TODAY = "2026-12-13";
/** Every stage done, plan 28 Dec. */
const PRD = "prd-000002";
const aditi: Ctx = { user: { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" }, at: "2026-12-13T06:30:00.000Z" };
const order = async (id = PRD) => (await productionOrderRepo.get(id))!;
const revision = (exFactory: string, from: string, note?: string) => ({ exFactory, from, reason: "material-delay" as const, ...(note ? { note } : {}), by: "Aditi Rao", at: aditi.at });
const page = async (id = PRD, userId = "usr-aditi") => {
  renderAs(<ProductionOrderDetail id={id} />, userId);
  await screen.findByRole("heading", { name: id.toUpperCase() });
  await screen.findByRole("table", { name: "Stages" });
};
const exRow = () => within(screen.getByRole("table", { name: "Stages" })).getByRole("cell", { name: "Ex-factory" }).closest("tr")!;
const open = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "New finish date" }));
  return within(await screen.findByRole("dialog"));
};
const pick = async (option: string) => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name: "Reason" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

describe("edge: saving a new finish date", () => {
  it("two quick clicks save one date, shown on the page with its note and in the history; the order's due date stays", async () => {
    const before = await order();
    const po = (await poRepo.get(before.poId))!;
    await page();
    expect(screen.queryByText(/does not move by itself/)).toBeNull();
    const d = await open();
    expect(d.getByLabelText("New finish date")).toHaveAttribute("min", TODAY);
    fireEvent.change(d.getByLabelText("New finish date"), { target: { value: "2027-01-06" } });
    await pick("Other");
    fireEvent.change(d.getByLabelText("Note (required)"), { target: { value: " Dye lot redone " } });
    const save = d.getByRole("button", { name: "Save date" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(await screen.findByText("28 Dec, now 6 Jan: Other (Dye lot redone)")).toBeInTheDocument();
    expect(screen.getByText(/New finish date 2027-01-06, was 2026-12-28: Other \(Dye lot redone\)/)).toBeInTheDocument();
    const note = screen.getByText(/The order's due date does not move by itself/);
    expect(within(note).getByRole("link", { name: po.number })).toHaveAttribute("href", `/buying/purchase-orders/view?id=${po.id}`);
    expect(toast.mock.calls).toEqual([["The new finish date is saved."]]);
    const after = await order();
    expect(after.revisions).toHaveLength(1);
    expect(after.history).toHaveLength(before.history.length + 1);
    expect(after.plan).toEqual(before.plan);
    expect((await poRepo.get(before.poId))!.lines).toEqual(po.lines);
  });

  it("the same date sent twice at once is saved once", async () => {
    const send = () => newFinishDate(PRD, { exFactory: "2027-01-06", reason: "transport" }, aditi, TODAY);
    const r = await Promise.all([send(), send()]);
    expect(r.map((x) => (x.ok ? "saved" : x.error))).toEqual(["saved", "That is already the finish date."]);
    expect((await order()).revisions).toHaveLength(1);
  });

  it("no date, no reason, Other with a blank note and the date in force are each refused in the dialog", async () => {
    const before = await order();
    await page();
    const d = await open();
    const save = () => fireEvent.click(d.getByRole("button", { name: "Save date" }));
    save();
    expect(await d.findByText("Give the new finish date.")).toBeInTheDocument();
    fireEvent.change(d.getByLabelText("New finish date"), { target: { value: "2026-12-28" } });
    save();
    expect(await d.findByText("Pick the reason first.")).toBeInTheDocument();
    await pick("Other");
    fireEvent.change(d.getByLabelText("Note (required)"), { target: { value: "   " } });
    save();
    expect(await d.findByText("Say what the reason is when you choose Other.")).toBeInTheDocument();
    fireEvent.change(d.getByLabelText("Note (required)"), { target: { value: "Dye lot" } });
    save();
    expect(await d.findByText("That is already the finish date.")).toBeInTheDocument();
    expect(await order()).toEqual(before);
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("edge: what the page and list show", () => {
  it("after several dates: the first and the last on the page, late by the last", async () => {
    await productionOrderRepo.update(PRD, { revisions: [revision("2027-01-20", "2026-12-28"), revision("2027-01-06", "2027-01-20")] });
    vi.setSystemTime(new Date(2027, 0, 7, 12));
    await page();
    expect(within(exRow()).getByText("28 Dec, now 6 Jan: Material delay")).toBeInTheDocument();
    expect(within(exRow()).getByText("Late 1 day")).toBeInTheDocument();
  });

  it("the list shows the date in force and no Late badge before it; other orders keep their plan", async () => {
    await productionOrderRepo.update(PRD, { revisions: [revision("2027-01-06", "2026-12-28")] });
    vi.setSystemTime(new Date(2027, 0, 2, 12));
    renderAs(<ProductionOrderList />, "usr-aditi");
    const row = async (n: string) => within((await screen.findByRole("link", { name: n })).closest("tr")!);
    const revised = await row("PRD-000002");
    expect(revised.getByText("6 Jan")).toBeInTheDocument();
    expect(revised.queryByText("28 Dec")).toBeNull();
    expect(revised.queryByText("Late")).toBeNull();
    expect((await row("PRD-000001")).getByText("12 Jan")).toBeInTheDocument();
  });

  it.each([
    ["a closed order, even for the founder", "prd-000004", "usr-sujith"],
    ["someone who may only look", PRD, "usr-anil"],
  ])("no button for %s", async (_n, id, userId) => {
    await page(id, userId);
    expect(screen.queryByRole("button", { name: "New finish date" })).toBeNull();
  });
});

describe("edge: the plain late reason dialog is as before", () => {
  it("asks for no date, says Save reason, and saves a reason without a new finish date", async () => {
    await page("prd-000001");
    fireEvent.click(await screen.findByRole("button", { name: "Record late reason for Stitch" }));
    const d = within(await screen.findByRole("dialog", { name: "Record late reason: Stitch" }));
    expect(d.getByText("Why is it late? The sourcing lead sees it.")).toBeInTheDocument();
    expect(d.queryByLabelText("New finish date")).toBeNull();
    expect(d.queryByRole("button", { name: "Save date" })).toBeNull();
    await pick("Transport");
    fireEvent.click(d.getByRole("button", { name: "Save reason" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The late reason is recorded."));
    const o = await order("prd-000001");
    expect(o.lateReasons.stitch).toEqual({ reason: "transport", by: "Aditi Rao", at: expect.any(String) });
    expect(o.revisions).toBeUndefined();
  });
});
