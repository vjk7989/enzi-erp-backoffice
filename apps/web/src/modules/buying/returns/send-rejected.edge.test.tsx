// E32.6 edges: rejected goods from the Inspection page to the goods return and out of stock.
import { onHand, type NewMovement, type StockState } from "@enzi/domain/stock/ledger";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InspectionQueue } from "@/src/modules/stock/inspection/inspection-queue";
import { giveReason } from "@/src/modules/stock/inspection/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { transferRepo } from "@/src/modules/stock/transfers/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "../receipts/data";
import { ReceiptDetail } from "../receipts/receipt-detail";
import { returnRepo } from "./data";
import { ReturnDetail } from "./return-detail";
import { ReturnForm } from "./return-form";

const nav = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const QC = "usr-meera";
const SOURCING = "usr-aditi";
const SKU = "sku-flex-jogger-charcoal-m";
const PLACE = "loc-bhiwandi";
const AT = "2026-12-20T09:00:00.000Z";
const FABRIC = "rcp-000007"; // 600 m of navy twill at Bhiwandi, 40 m already returned
const KNIT = "rcp-000012"; // 300 kg of merino at Kavya, owned by ENZI Singapore

beforeEach(() => {
  localStorage.clear();
  nav.query = "";
});

const row = (qty: number, o: Partial<NewMovement> = {}): NewMovement => ({ at: AT, by: "Meera", skuId: SKU, locationId: PLACE, ownerId: "co-in", state: "rejected", kind: "state-change", refType: "receipt", qty, ...o });

/** A posted delivery of 10 joggers in M, waiting for inspection. */
const delivery = async () => {
  const { id: _, createdAt: _c, updatedAt: _u, ...like } = (await receiptRepo.get("rcp-000018"))!;
  const r = await receiptRepo.create({ ...like, number: "GRN-009001", lines: [{ poLineId: "po-in-000225-l1", materialId: "mat-gar-drift-jogger", uom: "pcs", qty: 10, qc: "awaiting-inspection", sizes: [{ size: "M", qty: 10 }] }] });
  await ledgerRepo.append([row(10, { kind: "receipt", state: "awaiting-inspection", refId: r.id })]);
  return r;
};
/** The same delivery with pieces rejected, once per reason given. */
const rejected = async (...why: [qty: number, defectTypeId?: string][]) => {
  const r = await delivery();
  await ledgerRepo.append(why.flatMap(([qty, defectTypeId]) => [row(-qty, { state: "awaiting-inspection", refId: r.id }), row(qty, { refId: r.id, defectTypeId })]));
  return r;
};
const stock = async (state: StockState) => onHand((await ledgerRepo.list({ pageSize: 1_000_000 })).items, { skuId: SKU, locationId: PLACE, state });
const newReturn = async (receiptId: string) => (await returnRepo.list({ pageSize: 500 })).items.find((n) => n.receiptId === receiptId && n.type === "goods-return");

/** The row of one document in "Rejected, still here". */
const rejectedRow = async (number: string) => within((await within(await screen.findByRole("table", { name: "Rejected, still here" })).findByRole("rowheader", { name: number })).closest("tr")!);
const openForm = async (receiptId: string, user = SOURCING) => {
  nav.query = `receipt=${receiptId}&kind=rejected`;
  const view = renderAs(<ReturnForm />, user);
  await screen.findByLabelText("Why is this being raised?");
  return view;
};
const quantity = () => screen.getByRole("textbox", { name: /^Quantity for / });
const reason = () => screen.getByLabelText("Why is this being raised?");
const raise = () => fireEvent.click(screen.getByRole("button", { name: "Raise goods return" }));

describe("edge: the whole path", () => {
  it("3 rejected of 10 are offered, raised and sent; the ready pieces stay and the row goes", async () => {
    const r = await delivery();
    const before = { ready: await stock("ready"), rejected: await stock("rejected") };

    let view = renderAs(<InspectionQueue />, QC);
    const waiting = within(await screen.findByRole("table", { name: `Stock waiting on ${r.number}` }));
    fireEvent.change(await waiting.findByRole("textbox"), { target: { value: "3" } });
    fireEvent.click(waiting.getByRole("button", { name: /^Reject / }));
    await giveReason("Skipped stitch");
    await waitFor(() => expect(waiting.getByRole("textbox")).toHaveValue("7"));
    fireEvent.click(waiting.getByRole("button", { name: /^Pass / }));
    await waitFor(async () => expect(await stock("ready")).toBe(before.ready + 7));
    view.unmount();

    view = renderAs(<InspectionQueue />, SOURCING);
    const line = await rejectedRow(r.number);
    expect(line.getByRole("cell", { name: "3 pcs" })).toBeInTheDocument();
    const href = (await line.findByRole("link", { name: `Send back ${r.number}` })).getAttribute("href")!;
    view.unmount();

    view = await openForm(new URLSearchParams(href.split("?")[1]).get("receipt")!);
    expect([quantity(), reason()].map((e) => (e as HTMLInputElement).value)).toEqual(["3", "Skipped stitch"]);
    raise();
    await waitFor(async () => expect(await newReturn(r.id)).toMatchObject({ status: "raised", reason: "Skipped stitch", lines: [{ qty: 3 }] }));
    const note = (await newReturn(r.id))!;
    view.unmount();

    // Raised but not sent: still here, nothing more to send.
    view = renderAs(<InspectionQueue />, SOURCING);
    expect((await rejectedRow(r.number)).queryByRole("link", { name: /^Send back/ })).toBeNull();
    view.unmount();

    view = renderAs(<ReturnDetail id={note.id} />, SOURCING);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as sent" }));
    const dialog = within(await screen.findByRole("dialog"));
    await dialog.findByText("3 of 3 raised");
    fireEvent.click(dialog.getByRole("button", { name: "Send" }));
    await waitFor(async () => expect((await returnRepo.get(note.id))!.status).toBe("sent"));
    expect({ ready: await stock("ready"), rejected: await stock("rejected") }).toEqual({ ready: before.ready + 7, rejected: before.rejected });
    view.unmount();

    renderAs(<InspectionQueue />, SOURCING);
    await screen.findByRole("table", { name: "Stock waiting on GRN-000018" });
    expect(screen.queryByRole("rowheader", { name: r.number })).toBeNull();
  });
});

describe("edge: the inspection page", () => {
  it.each([["usr-rajesh", true], ["usr-farah", true], [QC, false], ["usr-anil", false]] as const)("%s sees the row; the button follows the right to raise a return", async (user, may) => {
    const r = await rejected([3, "def-stain"]);
    renderAs(<InspectionQueue />, user);
    const line = await rejectedRow(r.number);
    await line.findByRole("cell", { name: "Stain or dirt mark" });
    expect(!!line.queryByRole("link", { name: `Send back ${r.number}` })).toBe(may);
  });

  it("rejects that came on a transfer show with their reason and no button", async () => {
    const t = await transferRepo.create({
      number: "TR-009001", fromLocationId: "loc-store-bandra", toLocationId: PLACE, ownerId: "co-in", lines: [{ skuId: SKU, qty: 2 }],
      status: "received", requestedBy: "x", requestedAt: AT, receivedAt: AT, history: [],
    });
    await ledgerRepo.append([row(2, { kind: "opening", refType: "transfer", refId: t.id, defectTypeId: "def-stain" })]);
    renderAs(<InspectionQueue />, SOURCING);
    const line = await rejectedRow("TR-009001");
    expect(line.getByRole("cell", { name: "2 pcs" })).toBeInTheDocument();
    await line.findByRole("cell", { name: "Stain or dirt mark" });
    expect(line.queryByRole("link", { name: /^Send back/ })).toBeNull();
  });

  it("fabric counted in kilograms is not shown in metres", async () => {
    await ledgerRepo.append([row(25, { kind: "opening", skuId: "mat-mrn-charcoal", locationId: "loc-kavya", ownerId: "co-sg", lotId: "R-1", refId: KNIT })]);
    renderAs(<InspectionQueue />, SOURCING);
    expect((await rejectedRow("GRN-000012")).getAllByRole("cell")[0]).toHaveTextContent(/^25 kg$/);
  });
});

describe("edge: the form for rejected goods", () => {
  it("no reason recorded: it can be sent back, the reason starts empty and has to be filled in", async () => {
    const r = await rejected([3]);
    const view = renderAs(<InspectionQueue />, SOURCING);
    const line = await rejectedRow(r.number);
    expect(line.getByRole("cell", { name: "No reason recorded" })).toBeInTheDocument();
    expect(line.getByRole("link", { name: `Send back ${r.number}` })).toBeInTheDocument();
    view.unmount();

    await openForm(r.id);
    expect(reason()).toHaveValue("");
    raise();
    expect(await screen.findByText("Say why")).toBeInTheDocument();
    expect(await newReturn(r.id)).toBeUndefined();
    fireEvent.change(reason(), { target: { value: "Agreed by phone" } });
    raise();
    await waitFor(async () => expect(await newReturn(r.id)).toMatchObject({ reason: "Agreed by phone" }));
  });

  it("names each defect once, and the text can be changed", async () => {
    const r = await rejected([1, "def-uneven-hem"], [1, "def-stain"], [1, "def-uneven-hem"]);
    await openForm(r.id);
    expect(reason()).toHaveValue("Uneven hem, Stain or dirt mark");
    expect(quantity()).toHaveValue("3");
    fireEvent.change(reason(), { target: { value: "Uneven hem on both legs" } });
    raise();
    await waitFor(async () => expect(await newReturn(r.id)).toMatchObject({ reason: "Uneven hem on both legs", lines: [{ qty: 3 }] }));
  });

  it("a rejected roll fills in its metres with decimals", async () => {
    await ledgerRepo.append([row(12.345, { kind: "opening", skuId: "mat-twl-navy", lotId: "R-1", refId: FABRIC, defectTypeId: "def-weave-fault" })]);
    await openForm(FABRIC);
    expect(quantity()).toHaveValue("12.345");
    raise();
    await waitFor(async () => expect((await returnRepo.list({ pageSize: 500 })).items.find((n) => n.receiptId === FABRIC && n.status === "raised")).toMatchObject({ lines: [{ qty: 12.345, uom: "m" }] }));
  });

  it("does not raise more than is rejected: the rest would leave from good stock", async () => {
    const r = await rejected([3, "def-stain"]);
    await openForm(r.id);
    fireEvent.change(quantity(), { target: { value: "4" } });
    raise();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(await newReturn(r.id)).toBeUndefined();
  });

  it("an old link with nothing left says so and cannot be saved", async () => {
    const r = await delivery();
    await openForm(r.id);
    expect(screen.getByText("No goods are left to send back on this order.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /^Quantity for / })).toBeNull();
    expect(screen.getByRole("button", { name: "Raise goods return" })).toBeDisabled();
  });
});

describe("edge: the receipt page", () => {
  it("adds the rejected link only while there is something to send, and keeps the plain one", async () => {
    const r = await rejected([3, "def-stain"]);
    let view = renderAs(<ReceiptDetail id={r.id} />, SOURCING);
    expect(await screen.findByRole("link", { name: "Send rejected goods back" })).toHaveAttribute("href", `/buying/returns/new?receipt=${r.id}&kind=rejected`);
    expect(screen.getByRole("link", { name: "Send goods back" })).toHaveAttribute("href", `/buying/returns/new?receipt=${r.id}`);
    view.unmount();

    view = await openForm(r.id);
    raise();
    await waitFor(async () => expect(await newReturn(r.id)).toBeDefined());
    view.unmount();

    renderAs(<ReceiptDetail id={r.id} />, SOURCING);
    await screen.findByRole("link", { name: "Send goods back" });
    // The stock on the line is on screen, so the ledger has been read.
    await screen.findAllByText(/3 rejected/i);
    // The returns may load a moment after the ledger.
    await waitFor(() => expect(screen.queryByRole("link", { name: "Send rejected goods back" })).toBeNull());
  });
});
