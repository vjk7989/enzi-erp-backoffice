// E16.10 edges (ADR-071, epic §2.6 items 5-6): the detail, list, report dialog and Needs attention follow the order's own stage list;
// a Standard order reads exactly as a legacy one.
import type { ProductionOrder, StageReport } from "@enzi/domain/production/order";
import { STANDARD_STAGES, type StageDef } from "@enzi/domain/production/stages";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makingItems } from "@/src/modules/attention/making-items";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";
import { ProductionOrderList } from "./list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

const PRD = "prd-000001";
const TODAY = "2026-12-13";
const ALT: StageDef[] = [
  { name: "cut", mode: "in-house" },
  { name: "embroidery", mode: "job-work" },
  { name: "stitch", mode: "in-house" },
  { name: "finish", mode: "in-house" },
  { name: "pack", mode: "in-house" },
];
const ALT_PLAN = { cut: "2026-12-10", embroidery: "2026-12-11", stitch: "2026-12-20", finish: "2026-12-30", pack: "2027-01-04", final: "2027-01-06", exFactory: "2027-01-12" };
const rep = (stage: string, inQ: number, good: number, rejected: number, done = false): StageReport => ({
  stage,
  on: "2026-12-11",
  in: inQ,
  good,
  rejected,
  ...(done ? { done: true } : {}),
  note: "",
  by: "Aditi Rao",
  at: "2026-12-11T16:00:00.000Z",
});
const CUT_DONE = rep("cut", 500, 492, 8, true);

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-13T06:30:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const order = async () => (await productionOrderRepo.get(PRD))!;
const setOrder = (patch: Partial<ProductionOrder>) => productionOrderRepo.update(PRD, patch);
/** The seed order is stored as before E16: no `stages` key. */
const makeLegacy = async () => {
  if ((await order()).stages !== undefined) await setOrder({ stages: undefined });
};
const detail = async () => {
  const r = renderAs(<ProductionOrderDetail id={PRD} />, "usr-aditi");
  await screen.findByRole("heading", { name: "PRD-000001" });
  return r;
};
const table = () => screen.getByRole("table", { name: "Stages" });
const stageCells = () =>
  within(table())
    .getAllByRole("row")
    .slice(1)
    .map((r) => within(r).getAllByRole("cell")[0]!.textContent);
const stageRow = (label: string) => within(table()).getByRole("cell", { name: label }).closest("tr")!;
const wipLine = () => screen.getByText(/Work in progress:/).textContent;
const lateButtons = () => screen.queryAllByRole("button", { name: /^Record late reason for/ }).map((b) => b.getAttribute("aria-label"));
const openReport = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Report progress" }));
  return screen.findByRole("dialog");
};
const openStageOptions = async () => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name: "Stage" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  return screen.findAllByRole("option");
};
const pickOption = async (combo: string, option: string) => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name: combo }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  const hit = (await screen.findAllByRole("option")).find((o) => o.textContent === option);
  expect(hit, option).toBeDefined();
  fireEvent.click(hit!);
};
const fill = (v: { in: string; good: string; rejected: string }) => {
  fireEvent.change(screen.getByLabelText("In"), { target: { value: v.in } });
  fireEvent.change(screen.getByLabelText("Good"), { target: { value: v.good } });
  fireEvent.change(screen.getByLabelText("Rejected"), { target: { value: v.rejected } });
};
const listRowText = async () => (await screen.findByRole("link", { name: "PRD-000001" })).closest("tr")!.textContent ?? "";
const attention = async () => {
  const o = await order();
  return makingItems(
    { pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users: [{ id: "u-s", name: "Aditi", role: "sourcing" }], supplierName: () => "s", materialName: () => "m", productionOrders: [o] },
    TODAY,
  ).filter((i) => i.kind === "production-late");
};

/** Everything a Standard order shows across the four screens, as plain strings. */
const snapshotScreens = async () => {
  const d = await detail();
  const out: Record<string, unknown> = {
    cells: stageCells(),
    headers: within(table()).getAllByRole("columnheader").map((h) => h.textContent),
    rows: within(table())
      .getAllByRole("row")
      .slice(1)
      .map((r) => r.textContent),
    wip: wipLine(),
    late: lateButtons(),
  };
  await openReport();
  out.defaultStage = screen.getByRole("combobox", { name: "Stage" }).textContent;
  out.options = (await openStageOptions()).map((o) => o.textContent);
  d.unmount();
  const l = renderAs(<ProductionOrderList />, "usr-aditi");
  out.list = await listRowText();
  l.unmount();
  out.attention = (await attention()).map(({ title, detail, body, severity }) => ({ title, detail, body, severity }));
  return out;
};

/* ---------------- AC 3 / §2.6 item 6: Standard reads exactly as before ---------------- */

describe("edge: Standard orders unchanged (AC 3, §2.6 item 6)", () => {
  it("a legacy order (no stages) and one with the Standard list stored render identically on detail, list, dialog and Needs attention", async () => {
    await setOrder({ lateReasons: { stitch: { reason: "transport", by: "Aditi Rao", at: "2026-12-13T06:00:00.000Z" } } });
    await makeLegacy();
    expect((await order()).stages).toBeUndefined();
    const legacy = await snapshotScreens();
    await setOrder({ stages: STANDARD_STAGES.map((s) => ({ ...s })) });
    expect((await order()).stages).toHaveLength(4);
    const stored = await snapshotScreens();
    expect(stored).toEqual(legacy);

    // And pinned values, so "identical" is not identical-but-wrong.
    expect(legacy.cells).toEqual(["Cut", "Stitch", "Finish", "Pack", "Ex-factory"]);
    expect(legacy.headers).toEqual(expect.arrayContaining(["Stage", "Due", "In", "Good", "Rejected", "Done", "Late"]));
    expect(legacy.wip).toBe("Work in progress: 40 pieces · rejected so far: 18");
    expect(legacy.late).toEqual(["Record late reason for Stitch"]);
    expect(legacy.defaultStage).toBe("Stitch");
    expect(legacy.options).toEqual(["Cut", "Stitch", "Finish", "Pack"]);
    expect(legacy.list).toContain("Cut 500/492/8");
    expect(legacy.list).toContain("Stitch 300/250/10");
    expect(legacy.list).toContain("Finish 0/0/0");
    expect(legacy.list).toContain("Pack 0/0/0");
    expect(String(legacy.list)).not.toMatch(/job work/i);
    expect(legacy.attention).toEqual([
      expect.objectContaining({ title: "PRD-000001 is running late: stitch", detail: "Late: Stitch · Stitch: Transport", severity: "warning" }),
    ]);
  });
});

/* ---------------- AC 1-2, 4: alternate list (cut, embroidery job work, stitch, finish, pack) ---------------- */

describe("edge: alternate-list order (AC 1, 2, 4)", () => {
  it("rows follow the list order, every stage late gets its own button in that order, and only embroidery is job work", async () => {
    await setOrder({
      stages: ALT,
      reports: [],
      plan: { cut: "2026-12-01", embroidery: "2026-12-02", stitch: "2026-12-03", finish: "2026-12-04", pack: "2026-12-05", final: "2026-12-06", exFactory: "2026-12-07" },
    });
    await detail();
    expect(stageCells()).toEqual(["Cut", "Embroidery (job work)", "Stitch", "Finish", "Pack", "Ex-factory"]);
    expect(stageCells().filter((c) => c?.includes("(job work)"))).toEqual(["Embroidery (job work)"]);
    // Accessibility: one late button per late row, each name unique and naming the row.
    const names = lateButtons();
    expect(names).toEqual([
      "Record late reason for Cut",
      "Record late reason for Embroidery",
      "Record late reason for Stitch",
      "Record late reason for Finish",
      "Record late reason for Pack",
      "Record late reason for Ex-factory",
    ]);
    expect(new Set(names).size).toBe(names.length);
    expect(within(stageRow("Embroidery (job work)")).getByText("Late 11 days")).toBeInTheDocument();
  });

  it("the WIP totals include embroidery pieces in progress and rejected", async () => {
    await setOrder({ stages: ALT, plan: ALT_PLAN, reports: [CUT_DONE, rep("embroidery", 100, 90, 5)] });
    await detail();
    // cut: 500-492-8 = 0 in progress; embroidery: 100-90-5 = 5. Rejected 8 + 5.
    expect(wipLine()).toBe("Work in progress: 5 pieces · rejected so far: 13");
    const row = stageRow("Embroidery (job work)");
    expect(within(row).getAllByRole("cell").map((c) => c.textContent).slice(2, 6)).toEqual(["100", "90", "5", "No"]);
  });

  it("the list's stage figures show embroidery between cut and stitch, labelled", async () => {
    await setOrder({ stages: ALT, plan: ALT_PLAN, reports: [CUT_DONE, rep("embroidery", 100, 90, 5)] });
    renderAs(<ProductionOrderList />, "usr-aditi");
    const text = await listRowText();
    expect(text).toMatch(/Cut 500\/492\/8.*Embroidery 100\/90\/5.*Stitch 0\/0\/0.*Finish 0\/0\/0.*Pack 0\/0\/0/);
    expect(text).not.toContain("embroidery 100");
  });

  it("dialog default stage: the first stage on a fresh order, the first open one after cut is done, the first one when all are done", async () => {
    await setOrder({ stages: ALT, plan: ALT_PLAN, reports: [] });
    const a = await detail();
    await openReport();
    expect(screen.getByRole("combobox", { name: "Stage" })).toHaveTextContent("Cut");
    a.unmount();

    await setOrder({ reports: [CUT_DONE] });
    const b = await detail();
    await openReport();
    expect(screen.getByRole("combobox", { name: "Stage" })).toHaveTextContent("Embroidery");
    b.unmount();

    await setOrder({ reports: [CUT_DONE, rep("embroidery", 492, 492, 0, true), rep("stitch", 492, 492, 0, true), rep("finish", 492, 492, 0, true), rep("pack", 492, 492, 0, true)] });
    await detail();
    await openReport();
    expect(screen.getByRole("combobox", { name: "Stage" })).toHaveTextContent("Cut");
  });

  it("accessibility: the Stage combobox is labelled and every option's accessible name is its stage label", async () => {
    await setOrder({ stages: ALT, plan: ALT_PLAN, reports: [CUT_DONE] });
    await detail();
    await openReport();
    const options = await openStageOptions();
    expect(options.map((o) => o.textContent)).toEqual(["Cut", "Embroidery", "Stitch", "Finish", "Pack"]);
    for (const label of ["Cut", "Embroidery", "Stitch", "Finish", "Pack"]) expect(screen.getByRole("option", { name: label })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /job work/i })).toBeNull();
  });
});

/* ---------------- Late reason on embroidery, through the UI ---------------- */

describe("edge: late reason on embroidery (AC 2, ADR-071 late rules)", () => {
  it("records the reason, writes the history line, shows it in Needs attention; once embroidery is done the button is gone", async () => {
    await setOrder({ stages: ALT, plan: ALT_PLAN, reports: [CUT_DONE] });
    await detail();
    expect(lateButtons()).toEqual(["Record late reason for Embroidery"]);
    fireEvent.click(screen.getByRole("button", { name: "Record late reason for Embroidery" }));
    expect(await screen.findByRole("dialog", { name: "Record late reason: Embroidery" })).toBeInTheDocument();
    await pickOption("Reason", "Transport");
    fireEvent.click(screen.getByRole("button", { name: "Save reason" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Record late reason for Embroidery" })).toHaveTextContent("Change reason"));
    expect(within(stageRow("Embroidery (job work)")).getByText("Transport")).toBeInTheDocument();
    expect(await screen.findByText("Late embroidery: Transport")).toBeInTheDocument();
    expect((await order()).lateReasons.embroidery).toMatchObject({ reason: "transport", by: "Aditi Rao" });

    const [item] = await attention();
    expect(item!.title).toBe("PRD-000001 is running late: embroidery");
    expect(item!.detail).toBe("Late: Embroidery · Embroidery: Transport");

    // Mark embroidery done through the dialog: no longer late, so no button and no flag.
    await openReport();
    expect(screen.getByRole("combobox", { name: "Stage" })).toHaveTextContent("Embroidery");
    fill({ in: "100", good: "100", rejected: "0" });
    fireEvent.click(screen.getByLabelText("This stage is done"));
    fireEvent.click(screen.getByRole("button", { name: "Save report" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Record late reason for Embroidery" })).toBeNull());
    expect(within(stageRow("Embroidery (job work)")).queryByText(/^Late \d/)).toBeNull();
    expect(lateButtons()).toEqual([]);
    expect(await attention()).toEqual([]);
  });
});

/* ---------------- Ex-factory on an alternate order ---------------- */

describe("edge: ex-factory on an alternate order (AC 1 'Ex-factory row kept')", () => {
  it("the ex-factory row is last, flags late, takes a reason and makes Needs attention critical", async () => {
    await setOrder({ stages: ALT, reports: [CUT_DONE], plan: { ...ALT_PLAN, embroidery: "2026-12-20", exFactory: "2026-12-12" } });
    await detail();
    expect(stageCells().at(-1)).toBe("Ex-factory");
    expect(within(stageRow("Ex-factory")).getByText("Late 1 day")).toBeInTheDocument();
    expect(await screen.findByText("Ex-factory is late")).toBeInTheDocument();
    expect(lateButtons()).toEqual(["Record late reason for Ex-factory"]);
    fireEvent.click(screen.getByRole("button", { name: "Record late reason for Ex-factory" }));
    expect(await screen.findByRole("dialog", { name: "Record late reason: Ex-factory" })).toBeInTheDocument();
    await pickOption("Reason", "Material delay");
    fireEvent.click(screen.getByRole("button", { name: "Save reason" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Record late reason for Ex-factory" })).toHaveTextContent("Change reason"));
    expect((await order()).lateReasons.exFactory).toMatchObject({ reason: "material-delay" });
    const [item] = await attention();
    expect(item!.severity).toBe("critical");
    expect(item!.detail).toBe("Late: Ex-factory · Ex-factory: Material delay");
  });
});

/* ---------------- Stage list without cut ---------------- */

describe("edge: stage list without cut (print, pack)", () => {
  const PRINT: StageDef[] = [
    { name: "print", mode: "job-work" },
    { name: "pack", mode: "in-house" },
  ];
  const PRINT_PLAN = { print: "2026-12-10", pack: "2027-01-04", final: "2027-01-06", exFactory: "2027-01-12" };

  it("rows, default stage and the '<Label> taking in' refusal on the first stage", async () => {
    await setOrder({ stages: PRINT, plan: PRINT_PLAN, reports: [], status: "planned" });
    await detail();
    expect(stageCells()).toEqual(["Print (job work)", "Pack", "Ex-factory"]);
    await openReport();
    expect(screen.getByRole("combobox", { name: "Stage" })).toHaveTextContent("Print");
    expect((await openStageOptions()).map((o) => o.textContent)).toEqual(["Print", "Pack"]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fill({ in: "5000", good: "0", rejected: "0" });
    fireEvent.click(screen.getByRole("button", { name: "Save report" }));
    expect(await screen.findByText(/^Print taking in 5000 pieces is more than the \d+ allowed for this order\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/^Cutting /)).toBeNull();
    expect((await order()).reports).toEqual([]);
  });

  it("the late button and Needs attention use the stage label", async () => {
    await setOrder({ stages: PRINT, plan: PRINT_PLAN, reports: [], status: "planned" });
    await detail();
    expect(lateButtons()).toEqual(["Record late reason for Print"]);
    const [item] = await attention();
    expect(item!.title).toBe("PRD-000001 is running late: print");
    expect(item!.detail).toBe("Late: Print");
    expect(item!.body).toBe("Print is past the planned day. Ask the factory for a new date and record the reason.");
  });
});

/* ---------------- Two-word stage name ---------------- */

describe("edge: two-word stage name ('hand work')", () => {
  const HAND: StageDef[] = [
    { name: "cut", mode: "in-house" },
    { name: "hand work", mode: "job-work" },
    { name: "pack", mode: "in-house" },
  ];

  it("reads 'Hand work' on the row, button, dialog option, list figures and Needs attention", async () => {
    await setOrder({ stages: HAND, plan: { cut: "2026-12-10", "hand work": "2026-12-11", pack: "2027-01-04", final: "2027-01-06", exFactory: "2027-01-12" }, reports: [CUT_DONE] });
    const d = await detail();
    expect(stageCells()).toEqual(["Cut", "Hand work (job work)", "Pack", "Ex-factory"]);
    expect(lateButtons()).toEqual(["Record late reason for Hand work"]);
    await openReport();
    expect(screen.getByRole("combobox", { name: "Stage" })).toHaveTextContent("Hand work");
    expect((await openStageOptions()).map((o) => o.textContent)).toEqual(["Cut", "Hand work", "Pack"]);
    d.unmount();
    renderAs(<ProductionOrderList />, "usr-aditi");
    expect(await listRowText()).toContain("Hand work 0/0/0");
    const [item] = await attention();
    expect(item!.title).toBe("PRD-000001 is running late: hand work");
    expect(item!.detail).toBe("Late: Hand work");
  });
});

/* ---------------- One-stage list ---------------- */

describe("edge: one-stage list", () => {
  it("renders one stage row plus ex-factory; after the stage is marked done no late button shows", async () => {
    await setOrder({ stages: [{ name: "pack", mode: "in-house" }], plan: { pack: "2026-12-10", final: "2027-01-06", exFactory: "2027-01-12" }, reports: [], status: "planned" });
    await detail();
    expect(stageCells()).toEqual(["Pack", "Ex-factory"]);
    expect(wipLine()).toBe("Work in progress: 0 pieces · rejected so far: 0");
    expect(lateButtons()).toEqual(["Record late reason for Pack"]);
    await openReport();
    expect(screen.getByRole("combobox", { name: "Stage" })).toHaveTextContent("Pack");
    expect((await openStageOptions()).map((o) => o.textContent)).toEqual(["Pack"]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fill({ in: "10", good: "10", rejected: "0" });
    fireEvent.click(screen.getByLabelText("This stage is done"));
    fireEvent.click(screen.getByRole("button", { name: "Save report" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(lateButtons()).toEqual([]));
    expect(screen.queryByText(/^Late \d/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Notify sourcing lead/ })).toBeNull();
    expect(within(stageRow("Pack")).getAllByRole("cell").map((c) => c.textContent).slice(2, 6)).toEqual(["10", "10", "0", "Yes"]);
  });
});
