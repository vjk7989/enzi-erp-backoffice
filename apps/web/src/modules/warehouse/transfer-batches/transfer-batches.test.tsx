import { balances } from "@enzi/domain/stock/ledger";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../../stock/ledger/data";
import { transferRepo } from "../../stock/transfers/data";
import { pickShortRepo } from "../pick-shorts/data";
import { BatchDetail } from "./batch-detail";
import { BatchForm, nextDispatch } from "./batch-form";
import { BatchList } from "./batch-list";
import { confirmBatchPicked, dispatchBatch, saveCartons, transferBatchRepo } from "./data";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const WH = { id: "usr-rajesh", name: "Rajesh Patil", role: "warehouse" as const };
const REQUESTED = ["tr-seed-5", "tr-seed-6", "tr-seed-7", "tr-seed-8"];
const newBatch = (status: "open" | "picked" | "dispatched" = "open", ids = REQUESTED) =>
  transferBatchRepo.create({ number: "TB-000001", transferIds: ids, dispatchDay: "Tue", status } as never);
const stock = async () => (await ledgerRepo.list({ pageSize: 100000 })).items;
const statuses = async () => (await transferRepo.list({ pageSize: 100 })).items.filter((t) => REQUESTED.includes(t.id)).map((t) => t.status);

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});

describe("nextDispatch", () => {
  it("is the next Tuesday or Friday, today included", () => {
    expect(nextDispatch("2026-12-11")).toEqual({ day: "Fri", date: "2026-12-11" }); // Friday
    expect(nextDispatch("2026-12-12")).toEqual({ day: "Tue", date: "2026-12-15" }); // Saturday
    expect(nextDispatch("2026-12-15").day).toBe("Tue");
    expect(nextDispatch("2026-12-16")).toEqual({ day: "Fri", date: "2026-12-18" }); // Wednesday
  });
});

describe("BatchList", () => {
  it("lists batches with status chips and offers New batch to the warehouse only", async () => {
    await newBatch("open", ["tr-seed-5"]);
    await transferBatchRepo.create({ number: "TB-000002", transferIds: ["tr-seed-6"], dispatchDay: "Fri", status: "dispatched" } as never);
    renderAs(<BatchList />, "usr-rajesh");
    expect(await screen.findByRole("link", { name: "TB-000001" })).toHaveAttribute("href", expect.stringMatching(/^\/warehouse\/transfer-batches\/view\?id=/));
    expect(screen.getByRole("link", { name: "New batch" })).toHaveAttribute("href", "/warehouse/transfer-batches/new");
    fireEvent.click(screen.getByRole("radio", { name: "Dispatched" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "TB-000001" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "TB-000002" })).toBeInTheDocument();
  });
  it("hides New batch from others", async () => {
    renderAs(<BatchList />, "usr-priya");
    await screen.findByText("Transfer batches");
    expect(screen.queryByRole("link", { name: "New batch" })).not.toBeInTheDocument();
  });
});

describe("BatchForm", () => {
  it("preselects every requested transfer from Bhiwandi (TR-000004 to TR-000008), shows the next dispatch, and creates the batch", async () => {
    renderAs(<BatchForm />, "usr-rajesh");
    expect(await screen.findByText(/Next dispatch: (Tue|Fri) .* \(demo\)/)).toBeInTheDocument();
    const boxes = await screen.findAllByRole("checkbox");
    expect(boxes).toHaveLength(5);
    expect(boxes.every((b) => (b as HTMLInputElement).checked)).toBe(true);
    fireEvent.click(boxes[4]!);
    fireEvent.click(screen.getByRole("button", { name: "Create batch" }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const [b] = (await transferBatchRepo.list()).items;
    expect(b).toMatchObject({ number: "TB-000001", status: "open", transferIds: ["tr-seed-4", ...REQUESTED.slice(0, 3)] });
    expect(push.mock.calls[0]![0]).toBe(`/warehouse/transfer-batches/view?id=${b!.id}`);
  });
  it("leaves out transfers already in an open batch", async () => {
    await newBatch("open", ["tr-seed-5", "tr-seed-6"]);
    renderAs(<BatchForm />, "usr-rajesh");
    expect(await screen.findAllByRole("checkbox")).toHaveLength(3);
  });
  it("is read-only for a store user", async () => {
    renderAs(<BatchForm />, "usr-priya");
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create batch" })).not.toBeInTheDocument();
  });
});

describe("BatchDetail pick list", () => {
  it("shows the combined list and confirm picks every transfer in one step", async () => {
    const b = await newBatch();
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    expect((await screen.findAllByLabelText(/^Picked /)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked" }));
    await waitFor(async () => expect((await transferBatchRepo.get(b.id))?.status).toBe("picked"));
    expect(await statuses()).toEqual(["picked", "picked", "picked", "picked"]);
    const reserved = balances((await stock()).filter((m) => m.refType === "transfer"), { state: "reserved" });
    expect(reserved.reduce((s, r) => s + r.qty, 0)).toBeGreaterThan(0);
    expect(await screen.findByRole("button", { name: "Dispatch all" })).toBeInTheDocument();
  });
  it("a short row needs a reason, then records a pick short for the batch", async () => {
    const b = await newBatch();
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    const first = (await screen.findAllByLabelText(/^Picked /))[0]!;
    fireEvent.change(first, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Say why fewer than/);
    expect(await statuses()).toEqual(["requested", "requested", "requested", "requested"]);
    expect(await pickShortRepo.list()).toMatchObject({ total: 0 });
    fireEvent.change(screen.getAllByLabelText(/^Why short /)[0]!, { target: { value: "bin was empty" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked" }));
    await waitFor(async () => expect((await transferBatchRepo.get(b.id))?.status).toBe("picked"));
    const shorts = (await pickShortRepo.list()).items;
    expect(shorts).toHaveLength(1);
    expect(shorts[0]).toMatchObject({ refType: "transfer-batch", refId: b.id, reason: "bin was empty" });
  });
  it("is read-only for a user who cannot dispatch", async () => {
    const b = await newBatch();
    renderAs(<BatchDetail id={b.id} />, "usr-priya");
    expect((await screen.findAllByLabelText(/^Picked /))[0]).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Confirm picked" })).not.toBeInTheDocument();
  });
});

describe("confirmBatchPicked", () => {
  it("writes nothing when any transfer is refused", async () => {
    const b = await newBatch();
    await transferRepo.update("tr-seed-8", { status: "cancelled" });
    const before = (await stock()).length;
    const rows = (await import("@enzi/domain/warehouse/transfer-batch")).combinedPickRows(
      (await transferRepo.list({ pageSize: 100 })).items.filter((t) => REQUESTED.includes(t.id)),
      await stock(),
      "loc-bhiwandi",
      "co-in",
    ).rows.map((r) => ({ skuId: r.skuId, binId: r.binId, lotId: r.lotId, needed: r.qty, picked: r.qty }));
    const problem = await confirmBatchPicked({ batchId: b.id, rows: rows as never, sales4w: [], user: WH });
    expect(problem).toMatch(/TR-000008: Only a requested transfer can be picked/);
    expect((await stock()).length).toBe(before);
    expect(await statuses()).toEqual(["requested", "requested", "requested", "cancelled"]);
    expect((await transferBatchRepo.get(b.id))?.status).toBe("open");
    expect((await pickShortRepo.list()).total).toBe(0);
  });
});

describe("cartons and dispatch", () => {
  const picked = async () => {
    const b = await newBatch();
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Confirm picked" }));
    await screen.findByRole("button", { name: "Dispatch all" });
    return b;
  };
  it("adds a carton coded from the transfer number, saves it, and links the labels", async () => {
    await picked();
    fireEvent.click(await screen.findByRole("button", { name: "Add carton to TR-000005" }));
    expect(await screen.findByText("TR-000005-C1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save cartons for TR-000005" }));
    const link = await screen.findByRole("link", { name: "Print carton labels" });
    expect(link).toHaveAttribute("href", "/warehouse/labels/print?cartons=tr-seed-5");
    const t = await transferRepo.get("tr-seed-5");
    expect(t?.cartons?.map((c) => c.code)).toEqual(["TR-000005-C1"]);
    expect(t?.cartons?.[0]!.lines.reduce((s, l) => s + l.qty, 0)).toBe(t!.lines.reduce((s, l) => s + (l.pickedQty ?? 0), 0));
  });
  it("a split that leaves pieces out of cartons is refused at dispatch, and nothing is dispatched", async () => {
    const b = await picked();
    for (const id of REQUESTED) {
      const t = (await transferRepo.get(id))!;
      expect(await saveCartons(id, [{ code: `${t.number}-C1`, lines: t.lines.map((l) => ({ skuId: l.skuId, qty: l.pickedQty! - (id === "tr-seed-7" && l === t.lines[0] ? 1 : 0) })) }])).toBeUndefined();
    }
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toMatch(/TR-000007: Put every picked piece/);
    expect(await statuses()).toEqual(["picked", "picked", "picked", "picked"]);
    expect((await transferBatchRepo.get(b.id))?.status).toBe("picked");
  });
  it("refuses dispatch while a transfer has no cartons, then dispatches all once packed", async () => {
    const b = await picked();
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("Pack TR-000005 into cartons before dispatch.");
    for (const id of REQUESTED) {
      const t = (await transferRepo.get(id))!;
      await saveCartons(id, [{ code: `${t.number}-C1`, lines: t.lines.map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) }]);
    }
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    expect(await statuses()).toEqual(["dispatched", "dispatched", "dispatched", "dispatched"]);
    expect((await transferBatchRepo.get(b.id))?.status).toBe("dispatched");
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("Only a picked batch can be dispatched.");
  });
  it("cartons cannot hold more than was picked", async () => {
    await picked();
    const t = (await transferRepo.get("tr-seed-5"))!;
    const l = t.lines[0]!;
    expect(await saveCartons("tr-seed-5", [{ code: "TR-000005-C1", lines: [{ skuId: l.skuId, qty: l.pickedQty! + 1 }] }])).toMatch(/more .* than the \d+ that were picked/);
  });
  it("Dispatch all in the screen refuses with the sentence when nothing is packed", async () => {
    await picked();
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch all" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Pack TR-000005 into cartons before dispatch.");
  });
});

describe("blank picked count", () => {
  it("is refused, not read as full", async () => {
    const b = await newBatch();
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    fireEvent.change((await screen.findAllByLabelText(/^Picked /))[0]!, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter the picked count for every row.");
    expect(await statuses()).toEqual(["requested", "requested", "requested", "requested"]);
  });
});
