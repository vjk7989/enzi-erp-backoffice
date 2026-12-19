// E18.3 edge cases: the Stage board, the send and receive dialogs, from the diff and §2.3 / §4.2 / §6 E18.3 only.
import type { StageReport } from "@enzi/domain/production/order";
import type { StageDef, StageJob } from "@enzi/domain/production/stages";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { supplierRepo } from "@/src/modules/buying/suppliers/data";
import { productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));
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
const CUT_1200: StageReport = { stage: "cut", on: "2026-12-09", in: 1200, good: 1190, rejected: 10, done: true, note: "", by: "Aditi Rao", at: "2026-12-09T16:00:00.000Z" };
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

const stored = async () => (await productionOrderRepo.get(PRD))!;
const board = () => screen.getByRole("region", { name: "Stage board" });
const card = (label: string) => within(board()).getByLabelText(`${label} stage`);
const jobRow = (challan: string) => within(card("Embroidery")).getByRole("link", { name: challan }).closest("tr")!;
/** Sent, Good, Rejected, Lost, Out of a job row. */
const figures = (challan: string) => within(jobRow(challan)).getAllByRole("cell").slice(3, 8).map((c) => c.textContent);

const openJobberList = async () => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name: "Jobber" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  return (await screen.findAllByRole("option")).map((o) => o.textContent);
};
const pickJobber = async (name: string) => {
  await openJobberList();
  fireEvent.click(screen.getAllByRole("option").find((o) => o.textContent === name)!);
};
const openSend = async () => {
  fireEvent.click(within(board()).getByRole("button", { name: "Send embroidery pieces to a jobber" }));
  return screen.findByRole("dialog", { name: "Send embroidery pieces" });
};
const send = async (jobber: string, qty: string, rate: string) => {
  await openSend();
  await pickJobber(jobber);
  fireEvent.change(screen.getByLabelText("Pieces to send"), { target: { value: qty } });
  fireEvent.change(screen.getByLabelText("Rate per piece (₹)"), { target: { value: rate } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
};
const openReceive = async (challan: string) => {
  fireEvent.click(within(board()).getByRole("button", { name: `Receive ${challan}` }));
  return screen.findByRole("dialog", { name: `Receive ${challan}` });
};
const fillReceive = (good: string, rejected: string) => {
  fireEvent.change(screen.getByLabelText("Good pieces"), { target: { value: good } });
  fireEvent.change(screen.getByLabelText("Rejected pieces"), { target: { value: rejected } });
};
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const dialogGone = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

beforeEach(async () => {
  localStorage.clear();
  toast.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-13T06:30:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  const o = await stored();
  await productionOrderRepo.update(PRD, { stages: ALT, reports: o.reports.filter((r) => r.stage === "cut") });
});
afterEach(() => vi.useRealTimers());

const open = async (user = "usr-aditi") => {
  renderAs(<ProductionOrderDetail id={PRD} />, user);
  await screen.findByRole("heading", { name: "PRD-000001" });
  return screen.findByRole("region", { name: "Stage board" });
};

describe("E18.3 edge: the §2.3 worked example through the UI (AC 1, 2)", () => {
  it("cut 1,200/1,190/10; 700 to Threadline @6; 491 to Kavya refused; 490 @6.50; receive 690/8; close short; stitch ready 690", async () => {
    await productionOrderRepo.update(PRD, { reports: [CUT_1200] });
    await open();
    expect(card("Embroidery")).toHaveTextContent("Ready: 1,190");
    expect(card("Embroidery")).toHaveTextContent("Out with jobbers: 0");

    await send("Threadline Embroidery Tiruppur", "700", "6");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("JWC-000001: 700 pieces sent to Threadline Embroidery Tiruppur."));
    await dialogGone();
    await waitFor(() => expect(card("Embroidery")).toHaveTextContent("Ready: 490"));
    expect(card("Embroidery")).toHaveTextContent("Out with jobbers: 700");

    await send("Kavya Apparels Tiruppur", "491", "6.50");
    expect(await screen.findByText("Only 490 pieces are ready for embroidery, so 491 cannot be sent.")).toBeInTheDocument();
    expect((await stored()).jobs).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Pieces to send"), { target: { value: "490" } });
    expect(screen.queryByText(/cannot be sent/)).toBeNull(); // editing clears the refusal
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("JWC-000002: 490 pieces sent to Kavya Apparels Tiruppur."));
    await dialogGone();
    await waitFor(() => expect(card("Embroidery")).toHaveTextContent("Ready: 0"));
    expect(card("Embroidery")).toHaveTextContent("Out with jobbers: 1,190");
    expect(within(jobRow("JWC-000002")).getByRole("cell", { name: "₹6.5" })).toBeInTheDocument();

    await openReceive("JWC-000001");
    fillReceive("690", "8");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Received 690 good and 8 rejected on JWC-000001."));
    await dialogGone();
    await waitFor(() => expect(figures("JWC-000001")).toEqual(["700", "690", "8", "0", "2"]));
    expect(card("Embroidery")).toHaveTextContent("Out with jobbers: 492");

    await openReceive("JWC-000001");
    fireEvent.click(screen.getByLabelText("Close this job; pieces not received are lost"));
    fireEvent.change(screen.getByLabelText("Why are pieces missing?"), { target: { value: "Lost in transit" } });
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("JWC-000001 is closed: 2 pieces lost."));
    await dialogGone();
    await waitFor(() => expect(figures("JWC-000001")).toEqual(["700", "690", "8", "2", "0"]));
    expect(within(board()).queryByRole("button", { name: "Receive JWC-000001" })).toBeNull();
    expect(within(board()).getByRole("button", { name: "Receive JWC-000002" })).toBeInTheDocument();
    expect(card("Embroidery")).toHaveTextContent("Out with jobbers: 490");
    expect(card("Stitch")).toHaveTextContent("Ready: 690");

    const emb = (await stored()).reports.filter((r) => r.stage === "embroidery");
    expect([emb.reduce((s, r) => s + r.in, 0), emb.reduce((s, r) => s + r.good, 0), emb.reduce((s, r) => s + r.rejected, 0)]).toEqual([700, 690, 10]);
    expect(toast).toHaveBeenCalledTimes(4);
  });
});

describe("E18.3 edge: job rows and buttons (AC 1, 5)", () => {
  it("a fully received job shows Out 0 and no Receive button; a closed job shows its Lost", async () => {
    await productionOrderRepo.update(PRD, {
      jobs: [
        job({ receipts: [{ on: "2026-12-12", good: 95, rejected: 5, by: "Aditi", at: "2026-12-12T06:00:00.000Z" }] }),
        job({ id: "job-2", challan: "JWC-000002", qty: 40, receipts: [{ on: "2026-12-12", good: 30, rejected: 0, by: "Aditi", at: "2026-12-12T06:00:00.000Z" }], closed: { lost: 10, reason: "Lost" } }),
      ],
    });
    await open();
    expect(figures("JWC-000001")).toEqual(["100", "95", "5", "0", "0"]);
    expect(figures("JWC-000002")).toEqual(["40", "30", "0", "10", "0"]);
    expect(within(board()).queryByRole("button", { name: /^Receive / })).toBeNull();
    expect(card("Embroidery")).toHaveTextContent("Out with jobbers: 0");
    expect(within(board()).getByRole("button", { name: "Send embroidery pieces to a jobber" })).toBeInTheDocument();
  });

  it("a closed order shows its jobs but no Send or Receive button, even for the founder", async () => {
    await productionOrderRepo.update(PRD, { status: "closed", jobs: [job()] });
    await open("usr-sujith");
    expect(within(board()).getByRole("table", { name: "Jobs for embroidery" })).toBeInTheDocument();
    expect(within(board()).queryByRole("button", { name: /^(Send|Receive)/ })).toBeNull();
  });

  it("the challan link of the second job carries its own order and job ids", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job(), job({ id: "job-2", challan: "JWC-000002" })] });
    await open();
    expect(within(card("Embroidery")).getByRole("link", { name: "JWC-000002" })).toHaveAttribute("href", `/making/job-work/challan?order=${PRD}&job=job-2`);
  });
});

describe("E18.3 edge: Send dialog (AC 1, 7)", () => {
  it("offers only active INR factories: an on-hold INR factory, Padma, a mill and a USD factory are left out", async () => {
    await supplierRepo.update("sup-kavya", { status: "on-hold" });
    await open();
    await openSend();
    expect((await openJobberList()).sort()).toEqual(["Threadline Embroidery Tiruppur"]);
  });

  it("offers exactly Kavya and Threadline from the seed", async () => {
    await open();
    await openSend();
    expect((await openJobberList()).sort()).toEqual(["Kavya Apparels Tiruppur", "Threadline Embroidery Tiruppur"]);
  });

  it("defaults the pieces to Ready (net of pieces out) and the day to today, with Cancel closing without a save", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job()] });
    await open();
    const dialog = await openSend();
    expect(dialog).toHaveTextContent("Ready: 392");
    expect(within(dialog).getByLabelText("Pieces to send")).toHaveValue("392");
    expect(within(dialog).getByLabelText("Sent on")).toHaveValue(TODAY);
    expect(within(dialog).getByLabelText("Rate per piece (₹)")).toHaveValue("");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await dialogGone();
    expect((await stored()).jobs).toHaveLength(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it("switches the rate prefill with the jobber, using the last job on any order", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job({ rate: 6.5 })] });
    await productionOrderRepo.update("prd-000002", { jobs: [job({ jobberId: "sup-threadline", challan: "JWC-000002", rate: 6 })] });
    await open();
    await openSend();
    await pickJobber("Threadline Embroidery Tiruppur");
    expect(screen.getByLabelText("Rate per piece (₹)")).toHaveValue("6");
    await pickJobber("Kavya Apparels Tiruppur");
    expect(screen.getByLabelText("Rate per piece (₹)")).toHaveValue("6.5");
    await pickJobber("Threadline Embroidery Tiruppur");
    expect(screen.getByLabelText("Rate per piece (₹)")).toHaveValue("6");
  });

  it("refuses a challan dated tomorrow and saves nothing; today itself is accepted", async () => {
    await open();
    await openSend();
    await pickJobber("Threadline Embroidery Tiruppur");
    fireEvent.change(screen.getByLabelText("Rate per piece (₹)"), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("Sent on"), { target: { value: "2026-12-14" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("A challan cannot be dated in the future.")).toBeInTheDocument();
    expect((await stored()).jobs ?? []).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Sent on"), { target: { value: TODAY } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("JWC-000001: 492 pieces sent to Threadline Embroidery Tiruppur."));
  });

  it("refuses no jobber, then a blank rate, then a fractional quantity", async () => {
    await open();
    await openSend();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Choose a jobber.")).toBeInTheDocument();
    await pickJobber("Threadline Embroidery Tiruppur");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Enter the rate per piece in rupees, above zero.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Rate per piece (₹)"), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("Pieces to send"), { target: { value: "10.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Enter the pieces to send, a whole number above zero.")).toBeInTheDocument();
    expect((await stored()).jobs ?? []).toHaveLength(0);
    expect(toast).not.toHaveBeenCalled();
  });

  it("a send never moves the PO, even on an order with no report yet", async () => {
    const o = await stored();
    await productionOrderRepo.update(PRD, { stages: [{ name: "embroidery", mode: "job-work" }, { name: "stitch", mode: "in-house" }], reports: [], status: "planned" });
    await poRepo.update(o.poId, { status: "materials-issued" });
    await open();
    await send("Threadline Embroidery Tiruppur", "10", "6");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("JWC-000001: 10 pieces sent to Threadline Embroidery Tiruppur."));
    expect((await poRepo.get(o.poId))!.status).toBe("materials-issued");
  });
});

describe("E18.3 edge: Receive dialog (AC 1, 3)", () => {
  it("a double click on Save receives once", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job()] });
    await open();
    await openReceive("JWC-000001");
    fillReceive("10", "0");
    const btn = screen.getByRole("button", { name: "Save" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Received 10 good and 0 rejected on JWC-000001."));
    await dialogGone();
    expect(toast).toHaveBeenCalledTimes(1);
    const o = await stored();
    expect(o.jobs![0].receipts).toHaveLength(1);
    expect(o.reports.filter((r) => r.stage === "embroidery")).toHaveLength(1);
  });

  it("'Embroidery is done' while another job is out is refused with the R14 sentence and saves nothing", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job(), job({ id: "job-2", challan: "JWC-000002", jobberId: "sup-threadline", qty: 50 })] });
    await open();
    await openReceive("JWC-000001");
    fillReceive("100", "0");
    fireEvent.click(screen.getByLabelText("Embroidery is done"));
    save();
    expect(await screen.findByText("JWC-000002 is still out with Threadline Embroidery Tiruppur; receive it before marking embroidery done.")).toBeInTheDocument();
    const o = await stored();
    expect(o.jobs![0].receipts).toHaveLength(0);
    expect(o.reports.filter((r) => r.stage === "embroidery")).toHaveLength(0);
    expect(toast).not.toHaveBeenCalled();
  });

  it("refuses more than is out, nothing received, and a future day", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job({ qty: 2 })] });
    await open();
    await openReceive("JWC-000001");
    fillReceive("2", "1");
    save();
    expect(await screen.findByText("Only 2 pieces are still out on JWC-000001, so 3 cannot come back.")).toBeInTheDocument();
    fillReceive("", "");
    save();
    expect(await screen.findByText("Enter the good or rejected pieces received.")).toBeInTheDocument();
    fillReceive("2", "0");
    fireEvent.change(screen.getByLabelText("Received on"), { target: { value: "2026-12-14" } });
    save();
    expect(await screen.findByText("A report cannot be dated in the future.")).toBeInTheDocument();
    expect((await stored()).jobs![0].receipts).toHaveLength(0);
  });

  it("receive and close in one Save, with a reason: one toast naming the pieces left", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job()] });
    await open();
    await openReceive("JWC-000001");
    fillReceive("90", "8");
    fireEvent.click(screen.getByLabelText("Close this job; pieces not received are lost"));
    fireEvent.change(screen.getByLabelText("Why are pieces missing?"), { target: { value: "Lost in transit" } });
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("JWC-000001 is closed: 2 pieces lost."));
    expect(toast).toHaveBeenCalledTimes(1);
    const j = (await stored()).jobs![0];
    expect(j.receipts.map((r) => [r.good, r.rejected])).toEqual([[90, 8]]);
    expect(j.closed).toEqual({ lost: 2, reason: "Lost in transit" });
  });

  it("receive and close ticked without a reason is refused and saves nothing (§4.2: refusals save nothing)", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job()] });
    await open();
    await openReceive("JWC-000001");
    fillReceive("90", "8");
    fireEvent.click(screen.getByLabelText("Close this job; pieces not received are lost"));
    save();
    expect(await screen.findByText("Say why the pieces are missing.")).toBeInTheDocument();
    const o = await stored();
    expect(o.jobs![0].receipts).toHaveLength(0);
    expect(o.reports.filter((r) => r.stage === "embroidery")).toHaveLength(0);
  });

  it("a receive on an order that already has reports does not touch the PO (only the first report ever moves it)", async () => {
    const o = await stored();
    await productionOrderRepo.update(PRD, { jobs: [job()] });
    await poRepo.update(o.poId, { status: "materials-issued" });
    const before = (await poRepo.get(o.poId))!.history.length;
    await open();
    await openReceive("JWC-000001");
    fillReceive("5", "0");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Received 5 good and 0 rejected on JWC-000001."));
    const po = (await poRepo.get(o.poId))!;
    expect(po.status).toBe("materials-issued");
    expect(po.history).toHaveLength(before);
  });

  it("a first-ever receipt on a PO that cannot move saves, and the toast appends the PO problem", async () => {
    const o = await stored();
    await productionOrderRepo.update(PRD, { stages: [{ name: "embroidery", mode: "job-work" }, { name: "stitch", mode: "in-house" }], reports: [], status: "planned", jobs: [job()] });
    await poRepo.update(o.poId, { status: "sent" });
    await open();
    await openReceive("JWC-000001");
    fillReceive("5", "0");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Received 5 good and 0 rejected on JWC-000001\. PO-IN-000224 could not be moved to in-production/)));
    expect((await stored()).jobs![0].receipts).toHaveLength(1);
    expect((await poRepo.get(o.poId))!.status).toBe("sent");
  });
});

describe("E18.3 edge: manual Stages report with pieces out (R16 + done refusal)", () => {
  it("marking embroidery done by hand while 100 pieces are out shows the refusal and saves nothing", async () => {
    await productionOrderRepo.update(PRD, { jobs: [job()] });
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Report progress" }));
    await screen.findByRole("dialog", { name: "Report progress" });
    expect(screen.getByRole("combobox", { name: "Stage" })).toHaveTextContent("Embroidery");
    fireEvent.change(screen.getByLabelText("In"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Good"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Rejected"), { target: { value: "0" } });
    fireEvent.click(screen.getByLabelText("This stage is done"));
    fireEvent.click(screen.getByRole("button", { name: "Save report" }));
    expect(
      await screen.findByText("100 embroidery pieces are still out with jobbers; receive them or close the jobs short before marking embroidery done."),
    ).toBeInTheDocument();
    expect((await stored()).reports.filter((r) => r.stage === "embroidery")).toHaveLength(0);
  });
});
