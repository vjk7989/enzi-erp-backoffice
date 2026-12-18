// E16.10: the detail, the report dialog and Needs attention follow the order's own stage list.
import type { ProductionOrder } from "@enzi/domain/production/order";
import type { StageDef } from "@enzi/domain/production/stages";
import { configure, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { makingItems } from "@/src/modules/attention/making-items";
import { productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const PRD = "prd-000001";
const TODAY = "2026-12-13";
const ALT: StageDef[] = [
  { name: "cut", mode: "in-house" },
  { name: "embroidery", mode: "job-work" },
  { name: "stitch", mode: "in-house" },
  { name: "finish", mode: "in-house" },
  { name: "pack", mode: "in-house" },
];
// Cut is done (492 good); embroidery is planned before today, so it is late.
const PLAN = { cut: "2026-12-10", embroidery: "2026-12-11", stitch: "2026-12-20", finish: "2026-12-30", pack: "2027-01-04", final: "2027-01-06", exFactory: "2027-01-12" };

beforeEach(async () => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-13T06:30:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  await productionOrderRepo.update(PRD, { stages: ALT, plan: PLAN, reports: (await productionOrderRepo.get(PRD))!.reports.filter((r) => r.stage === "cut") });
});
afterEach(() => vi.useRealTimers());

describe("E16.10 order with an alternate stage list", () => {
  it("shows 5 stage rows and ex-factory, job work marked, late button named by label", async () => {
    renderAs(<ProductionOrderDetail id={PRD} />, "usr-aditi");
    await screen.findByRole("heading", { name: "PRD-000001" });
    const table = screen.getByRole("table", { name: "Stages" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(6);
    expect(within(table).getByRole("cell", { name: "Embroidery (job work)" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "Stitch" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "Ex-factory" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record late reason for Embroidery" })).toBeInTheDocument();
  });

  it("the dialog offers Embroidery and refuses an embroidery report above cut's good with the domain sentence", async () => {
    renderAs(<ProductionOrderDetail id={PRD} />, "usr-aditi");
    fireEvent.click(await screen.findByRole("button", { name: "Report progress" }));
    await screen.findByRole("dialog");
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Stage" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toEqual(["Cut", "Embroidery", "Stitch", "Finish", "Pack"]);
    fireEvent.click(screen.getAllByRole("option").find((o) => o.textContent === "Embroidery")!);
    fireEvent.change(screen.getByLabelText("In"), { target: { value: "493" } });
    fireEvent.change(screen.getByLabelText("Good"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Rejected"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save report" }));
    expect(await screen.findByText("Only 492 good pieces came out of cut, so embroidery cannot take in 493.")).toBeInTheDocument();
  });

  it("Needs attention names late embroidery", async () => {
    const o = (await productionOrderRepo.get(PRD)) as ProductionOrder;
    const items = makingItems(
      { pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users: [{ id: "u-s", name: "Aditi", role: "sourcing" }], supplierName: () => "s", materialName: () => "m", productionOrders: [o] },
      TODAY,
    );
    const late = items.find((i) => i.kind === "production-late")!;
    expect(late.title).toContain("embroidery");
    expect(late.detail).toContain("Embroidery");
  });
});
