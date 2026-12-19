// E18.3: the Stage board on the production order, the send and receive dialogs, the Threadline seed.
import { SupplierSchema } from "@enzi/domain";
import type { StageDef, StageJob } from "@enzi/domain/production/stages";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import suppliers from "@/src/data/seed/suppliers.json";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

const PRD = "prd-000001";
const ALT: StageDef[] = [
  { name: "cut", mode: "in-house" },
  { name: "embroidery", mode: "job-work" },
  { name: "stitch", mode: "in-house" },
  { name: "finish", mode: "in-house" },
  { name: "pack", mode: "in-house" },
];
const job = (over: Partial<StageJob> = {}): StageJob => ({
  id: "job-1",
  challan: "JWC-000001",
  stage: "embroidery",
  jobberId: "sup-kavya",
  sentOn: "2026-12-12",
  qty: 100,
  rate: 6.5,
  receipts: [],
  by: "Aditi",
  at: "2026-12-12T05:00:00.000Z",
  ...over,
});
const pick = async (name: string, option: string) => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click((await screen.findAllByRole("option")).find((o) => o.textContent === option)!);
};

beforeEach(async () => {
  localStorage.clear();
  toast.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-13T06:30:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  const o = (await productionOrderRepo.get(PRD))!;
  await productionOrderRepo.update(PRD, { stages: ALT, reports: o.reports.filter((r) => r.stage === "cut") });
});
afterEach(() => vi.useRealTimers());

const open = async (user = "usr-aditi") => {
  renderAs(<ProductionOrderDetail id={PRD} />, user);
  await screen.findByRole("heading", { name: "PRD-000001" });
  return screen.findByRole("region", { name: "Stage board" });
};

describe("E18.3 Threadline seed", () => {
  it("passes SupplierSchema as an active INR factory with a generic contact", () => {
    const s = suppliers.find((x) => x.id === "sup-threadline")!;
    expect(SupplierSchema.safeParse({ ...s, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }).success).toBe(true);
    expect([s.kind, s.currency, s.status, s.contacts[0].name]).toEqual(["factory", "INR", "active", "Accounts desk"]);
    expect(s.gstin!.slice(2, 12)).toBe(s.pan);
  });
});

describe("E18.3 Stage board", () => {
  it("shows a card per stage with Ready, and Out with jobbers and the jobs table on job-work cards", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job()] });
    const board = await open();
    expect(within(board).getAllByRole("heading", { level: 3 })).toHaveLength(5);
    const card = within(board).getByLabelText("Embroidery stage");
    expect(card).toHaveTextContent("Ready: 392");
    expect(card).toHaveTextContent("Out with jobbers: 100");
    const table = within(card).getByRole("table", { name: "Jobs for embroidery" });
    expect(within(table).getByRole("link", { name: "JWC-000001" })).toHaveAttribute("href", `/making/job-work/challan?order=${PRD}&job=job-1`);
    expect(within(table).getByRole("cell", { name: "Kavya Apparels Tiruppur" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Send embroidery pieces to a jobber" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Receive JWC-000001" })).toBeInTheDocument();
    expect(within(board).getByLabelText("Stitch stage")).not.toHaveTextContent("Out with jobbers");
  });

  it("a Standard in-house order shows four cards and no job tables", async () => {
    await productionOrderRepo.update(PRD, { stages: undefined });
    const board = await open();
    expect(within(board).getAllByRole("heading", { level: 3 })).toHaveLength(4);
    expect(within(board).queryByRole("table")).toBeNull();
    expect(within(board).queryByRole("button", { name: /^(Send|Receive)/ })).toBeNull();
  });

  it("has no Send or Receive buttons without production.manage", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job()] });
    const board = await open("usr-priya");
    expect(within(board).getByRole("table", { name: "Jobs for embroidery" })).toBeInTheDocument();
    expect(within(board).queryByRole("button", { name: /^(Send|Receive)/ })).toBeNull();
  });

  it("sends once on a double click, with Threadline offered, Padma not, and the toast sentence", async () => {
    const board = await open();
    fireEvent.click(within(board).getByRole("button", { name: "Send embroidery pieces to a jobber" }));
    const dialog = await screen.findByRole("dialog", { name: "Send embroidery pieces" });
    expect(within(dialog).getByLabelText("Pieces to send")).toHaveValue("492");
    expect(dialog).toHaveTextContent("Ready: 492");
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Jobber" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(names).toContain("Threadline Embroidery Tiruppur");
    expect(names).not.toContain("Padma Garments Dhaka");
    fireEvent.click(screen.getAllByRole("option").find((o) => o.textContent === "Threadline Embroidery Tiruppur")!);
    fireEvent.change(screen.getByLabelText("Pieces to send"), { target: { value: "300" } });
    fireEvent.change(screen.getByLabelText("Rate per piece (₹)"), { target: { value: "6" } });
    const send = within(dialog).getByRole("button", { name: "Send" });
    fireEvent.click(send);
    fireEvent.click(send);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("JWC-000001: 300 pieces sent to Threadline Embroidery Tiruppur."));
    expect(toast).toHaveBeenCalledTimes(1);
    expect((await productionOrderRepo.get(PRD))!.jobs).toHaveLength(1);
  });

  it("refuses an over-large send with the domain sentence and saves nothing", async () => {
    const board = await open();
    fireEvent.click(within(board).getByRole("button", { name: "Send embroidery pieces to a jobber" }));
    await screen.findByRole("dialog");
    await pick("Jobber", "Threadline Embroidery Tiruppur");
    fireEvent.change(screen.getByLabelText("Pieces to send"), { target: { value: "493" } });
    fireEvent.change(screen.getByLabelText("Rate per piece (₹)"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Only 492 pieces are ready for embroidery, so 493 cannot be sent.")).toBeInTheDocument();
    expect((await productionOrderRepo.get(PRD))!.jobs ?? []).toHaveLength(0);
  });

  it("pre-fills the rate from the last job of the same jobber and stage", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job({ qty: 10 })] });
    const board = await open();
    fireEvent.click(within(board).getByRole("button", { name: "Send embroidery pieces to a jobber" }));
    await screen.findByRole("dialog");
    await pick("Jobber", "Kavya Apparels Tiruppur");
    expect(screen.getByLabelText("Rate per piece (₹)")).toHaveValue("6.5");
    await pick("Jobber", "Threadline Embroidery Tiruppur");
    expect(screen.getByLabelText("Rate per piece (₹)")).toHaveValue("");
  });

  it("receives pieces, writes the report and shows the toast", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job()] });
    const board = await open();
    fireEvent.click(within(board).getByRole("button", { name: "Receive JWC-000001" }));
    await screen.findByRole("dialog", { name: "Receive JWC-000001" });
    fireEvent.change(screen.getByLabelText("Good pieces"), { target: { value: "90" } });
    fireEvent.change(screen.getByLabelText("Rejected pieces"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Received 90 good and 4 rejected on JWC-000001."));
    const o = (await productionOrderRepo.get(PRD))!;
    expect(o.reports.find((r) => r.stage === "embroidery")).toMatchObject({ in: 94, good: 90, rejected: 4 });
    expect(await screen.findByRole("button", { name: "Receive JWC-000001" })).toBeInTheDocument();
  });

  it("refuses closing short without a reason, then closes with one", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job({ qty: 10 })] });
    const board = await open();
    fireEvent.click(within(board).getByRole("button", { name: "Receive JWC-000001" }));
    await screen.findByRole("dialog");
    expect(screen.queryByLabelText("Why are pieces missing?")).toBeNull();
    fireEvent.click(screen.getByLabelText("Close this job; pieces not received are lost"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Say why the pieces are missing.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Why are pieces missing?"), { target: { value: "Lost in transit" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("JWC-000001 is closed: 10 pieces lost."));
    expect((await productionOrderRepo.get(PRD))!.jobs![0].closed).toEqual({ lost: 10, reason: "Lost in transit" });
  });

  it("the first report ever moves the PO to in-production", async () => {
    const o = (await productionOrderRepo.get(PRD))!;
    await productionOrderRepo.update(PRD, { stages: [{ name: "embroidery", mode: "job-work" }, { name: "stitch", mode: "in-house" }], reports: [], status: "planned", jobs: [job({ qty: 10 })] });
    await poRepo.update(o.poId, { status: "materials-issued" });
    const board = await open();
    fireEvent.click(within(board).getByRole("button", { name: "Receive JWC-000001" }));
    await screen.findByRole("dialog");
    fireEvent.change(screen.getByLabelText("Good pieces"), { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect((await poRepo.get(o.poId))!.status).toBe("in-production");
  });
});

describe("E18.3 receive with close ticked", () => {
  const tick = () => fireEvent.click(screen.getByLabelText("Close this job; pieces not received are lost"));

  it("saves nothing when pieces are typed but the reason is empty, so a second Save cannot receive twice", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job({ qty: 10 })] });
    const board = await open();
    fireEvent.click(within(board).getByRole("button", { name: "Receive JWC-000001" }));
    await screen.findByRole("dialog");
    fireEvent.change(screen.getByLabelText("Good pieces"), { target: { value: "5" } });
    tick();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Say why the pieces are missing.")).toBeInTheDocument();
    const o = (await productionOrderRepo.get(PRD))!;
    expect(o.jobs![0].receipts).toHaveLength(0);
    expect(o.reports.some((r) => r.stage === "embroidery")).toBe(false);
    expect(toast).not.toHaveBeenCalled();
  });

  it("only receives, with the receive toast, when the receipt brings out to 0", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job({ qty: 10 })] });
    const board = await open();
    fireEvent.click(within(board).getByRole("button", { name: "Receive JWC-000001" }));
    await screen.findByRole("dialog");
    fireEvent.change(screen.getByLabelText("Good pieces"), { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("Rejected pieces"), { target: { value: "1" } });
    tick();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Received 9 good and 1 rejected on JWC-000001."));
    const j = (await productionOrderRepo.get(PRD))!.jobs![0];
    expect(j.closed).toBeUndefined();
    expect(j.receipts).toHaveLength(1);
  });

  it("receives and closes in one write when pieces stay out", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job({ qty: 10 })] });
    const board = await open();
    fireEvent.click(within(board).getByRole("button", { name: "Receive JWC-000001" }));
    await screen.findByRole("dialog");
    fireEvent.change(screen.getByLabelText("Good pieces"), { target: { value: "6" } });
    tick();
    fireEvent.change(screen.getByLabelText("Why are pieces missing?"), { target: { value: "Lost in transit" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("JWC-000001 is closed: 4 pieces lost."));
    const o = (await productionOrderRepo.get(PRD))!;
    expect(o.jobs![0].closed).toEqual({ lost: 4, reason: "Lost in transit" });
    expect(o.reports.filter((r) => r.stage === "embroidery")).toHaveLength(2);
  });
});
