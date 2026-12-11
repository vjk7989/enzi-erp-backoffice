// S4.2.6 edges: the gate-entry form (plan S4.2.6 AC "gate entry against an open PO with the documents checklist",
// "receipt.post only"; ADR-035 #7; accepted change: the PO list is canReceive with a line still remaining).
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ArrivalForm } from "./arrival-form";
import { ArrivalsList } from "./arrivals-list";
import { arrivalRepo } from "./data";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  push.mockClear();
  replace.mockClear();
});
afterEach(() => vi.useRealTimers());

const all = async () => (await arrivalRepo.list({ pageSize: 10_000 })).items;

const choosePo = async (name: RegExp) => {
  fireEvent.click(screen.getByRole("combobox", { name: "Purchase order" }));
  fireEvent.click(await screen.findByRole("option", { name }));
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fill = async (o: Partial<Record<"vehicle" | "carrier" | "lr" | "boe" | "cartons" | "note", string>> = {}) => {
  await screen.findByRole("button", { name: "Record arrival" });
  await choosePo(/PO-IN-000211/);
  type("Vehicle number", o.vehicle ?? "MH12 AB 1");
  type("Carrier", o.carrier ?? "VRL");
  type("LR or airway bill number", o.lr ?? "LR-9");
  if (o.boe !== undefined) type("Bill of entry number (optional)", o.boe);
  type("Cartons", o.cartons ?? "3");
  if (o.note !== undefined) type("Note (optional)", o.note);
};
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Record arrival" }));
const refused = async (text: RegExp | string) => {
  expect(await screen.findByRole("alert")).toHaveTextContent(text);
  expect(push).not.toHaveBeenCalled();
  expect(await all()).toHaveLength(3);
};

describe("required text fields: blank or whitespace saves nothing", () => {
  it.each([
    ["vehicle", "", "Enter the vehicle number"],
    ["vehicle", "   ", "Enter the vehicle number"],
    ["carrier", "", "Enter the carrier"],
    ["carrier", "\t ", "Enter the carrier"],
    ["lr", "", "Enter the LR or airway bill number"],
    ["lr", "  ", "Enter the LR or airway bill number"],
  ] as const)("%s = %j is refused", async (field, value, message) => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill({ [field]: value });
    submit();
    await refused(message);
  });

  it("trims the saved vehicle, carrier and AWB", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill({ vehicle: "  MH12 AB 1 ", carrier: " VRL ", lr: " LR-9  " });
    submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect((await all()).find((a) => a.number === "ARR-000004")).toMatchObject({ vehicleNo: "MH12 AB 1", carrier: "VRL", lrAwbNo: "LR-9" });
  });
});

describe("cartons", () => {
  it.each([
    ["", "Enter at least one carton"],
    ["0", "Enter at least one carton"],
    ["-2", "Enter at least one carton"],
    ["1.5", "Cartons must be a whole number"],
    ["   ", "Enter at least one carton"],
  ])("%j is refused", async (cartons, message) => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill({ cartons });
    submit();
    await refused(message);
  });

  it("text that is not a number is refused", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill({ cartons: "ten" });
    submit();
    expect(await screen.findByRole("alert")).not.toBeEmptyDOMElement();
    expect(push).not.toHaveBeenCalled();
    expect(await all()).toHaveLength(3);
  });

  it("1 (the lower limit) is accepted and saved as a number", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill({ cartons: "1" });
    submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect((await all()).find((a) => a.number === "ARR-000004")?.cartons).toBe(1);
  });
});

describe("the order", () => {
  it("no PO chosen: refused with the order message even when every other field is filled", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await screen.findByRole("button", { name: "Record arrival" });
    type("Vehicle number", "MH12 AB 1");
    type("Carrier", "VRL");
    type("LR or airway bill number", "LR-9");
    type("Cartons", "3");
    submit();
    await refused("Choose the order this delivery is for.");
  });

  it("lists exactly the confirmed, in-production, shipped and partly-received orders with something left to receive", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await screen.findByRole("button", { name: "Record arrival" });
    fireEvent.click(screen.getByRole("combobox", { name: "Purchase order" }));
    const listed = (await screen.findAllByRole("option")).map((o) => o.textContent!.split(" · ")[0]).sort();
    expect(listed).toEqual(
      [
        "PO-IN-000208", "PO-IN-000209", "PO-IN-000210", "PO-IN-000211", "PO-IN-000212", "PO-IN-000213", "PO-IN-000214", "PO-IN-000215",
        "PO-IN-000216", "PO-IN-000217", "PO-IN-000223", "PO-IN-000225", "PO-SG-000001", "PO-SG-000003", "PO-SG-000004", "PO-SG-000006",
      ].sort(),
    );
  });

  it.each([
    ["draft", "PO-IN-000219"],
    ["sent", "PO-IN-000218"],
    ["sent (Singapore)", "PO-SG-000005"],
    ["received", "PO-IN-000204"],
    ["cancelled", "PO-IN-000221"],
    ["closed", "PO-IN-000201"],
    ["pending approval", "PO-IN-000220"],
    ["materials issued", "PO-IN-000224"],
  ])("a %s order (%s) is not offered", async (_s, number) => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await screen.findByRole("button", { name: "Record arrival" });
    fireEvent.click(screen.getByRole("combobox", { name: "Purchase order" }));
    await screen.findAllByRole("option");
    expect(screen.queryByRole("option", { name: new RegExp(number) })).toBeNull();
  });

  it("a partly-received order whose lines are all in (or cancelled) is not offered", async () => {
    const po = await poRepo.get("po-in-000212");
    await poRepo.update("po-in-000212", { lines: po!.lines.map((l) => ({ ...l, receivedQty: l.qty })) });
    const po8 = await poRepo.get("po-in-000208");
    await poRepo.update("po-in-000208", { lines: po8!.lines.map((l) => ({ ...l, cancelledQty: l.qty - l.receivedQty })) });
    renderAs(<ArrivalForm />, "usr-rajesh");
    await screen.findByRole("button", { name: "Record arrival" });
    fireEvent.click(screen.getByRole("combobox", { name: "Purchase order" }));
    await screen.findAllByRole("option");
    expect(screen.queryByRole("option", { name: /PO-IN-000212/ })).toBeNull();
    expect(screen.queryByRole("option", { name: /PO-IN-000208/ })).toBeNull();
    expect(screen.getByRole("option", { name: /PO-IN-000210/ })).toBeInTheDocument();
  });
});

describe("documents and optional fields", () => {
  it("shows the 7 documents, all unticked; saving with none ticked records all 7 missing", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill();
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(7);
    for (const b of boxes) expect(b).not.toBeChecked();
    submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const made = (await all()).find((a) => a.number === "ARR-000004")!;
    expect(Object.values(made.documents)).toEqual([false, false, false, false, false, false, false]);
    expect(Object.keys(made.documents)).toHaveLength(7);
  });

  it("ticking then unticking a document saves it as missing", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill();
    const box = screen.getByRole("checkbox", { name: "Insurance certificate" });
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("checkbox", { name: "Commercial invoice" }));
    fireEvent.click(box);
    submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const made = (await all()).find((a) => a.number === "ARR-000004")!;
    expect(made.documents.insurance).toBe(false);
    expect(made.documents.commercialInvoice).toBe(true);
  });

  it("whitespace bill of entry and note are left out; real ones are trimmed", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill({ boe: "   ", note: "  " });
    submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const made = (await all()).find((a) => a.number === "ARR-000004")!;
    expect(made).not.toHaveProperty("billOfEntryNo");
    expect(made).not.toHaveProperty("note");
  });

  it("a bill of entry and note are trimmed", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill({ boe: " BE-1 ", note: " wet box " });
    submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect((await all()).find((a) => a.number === "ARR-000004")).toMatchObject({ billOfEntryNo: "BE-1", note: "wet box" });
  });
});

describe("saving", () => {
  it("a double submit makes exactly one arrival and one redirect to its record", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill();
    submit();
    submit();
    submit();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await all()).filter((a) => a.lrAwbNo === "LR-9");
    expect(made).toHaveLength(1);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(`/warehouse/arrivals/view?id=${encodeURIComponent(made[0].id)}`);
    expect(made[0].id.startsWith("arr-")).toBe(true);
  });

  it("a refused submit does not lock the form: fixing the field then saves once", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill({ cartons: "0" });
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter at least one carton");
    type("Cartons", "2");
    submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(await all()).toHaveLength(4);
  });

  it("numbering continues after the seed: ARR-000004 then ARR-000005", async () => {
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill({ lr: "A" });
    submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    type("LR or airway bill number", "B");
    submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(2));
    const rows = await all();
    expect(rows.find((a) => a.lrAwbNo === "A")?.number).toBe("ARR-000004");
    expect(rows.find((a) => a.lrAwbNo === "B")?.number).toBe("ARR-000005");
    expect(new Set(rows.map((a) => a.number)).size).toBe(rows.length);
  });

  it("numbering follows the highest number, not the count (a gap after a removed arrival)", async () => {
    await arrivalRepo.remove("arr-seed-2");
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill();
    submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect((await all()).map((a) => a.number).sort()).toEqual(["ARR-000001", "ARR-000003", "ARR-000004"]);
  });

  it("arrivedAt is the local date: 00:30 local on 11 Dec saves 2026-12-11 (still 10 Dec in UTC east of Greenwich)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 11, 0, 30));
    renderAs(<ArrivalForm />, "usr-rajesh");
    await fill();
    submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect((await all()).find((a) => a.number === "ARR-000004")?.arrivedAt).toBe("2026-12-11");
  });

  it("the list chip counts update after the arrival is created (same providers)", async () => {
    renderAs(
      <>
        <ArrivalForm />
        <ArrivalsList />
      </>,
      "usr-rajesh",
    );
    expect(await screen.findByRole("radio", { name: "All 3" })).toBeInTheDocument();
    await fill();
    submit();
    expect(await screen.findByRole("radio", { name: "All 4" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Waiting to receive 4" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Documents missing 3" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Received 0" })).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("ARR-000004")).toBeInTheDocument();
  });
});

describe("who may record (receipt.post)", () => {
  it.each([
    ["founder", "usr-sujith"],
    ["sourcing", "usr-aditi"],
    ["warehouse", "usr-rajesh"],
  ])("%s gets the form", async (_r, id) => {
    renderAs(<ArrivalForm />, id);
    expect(await screen.findByRole("button", { name: "Record arrival" })).toBeInTheDocument();
  });

  it.each([
    ["designer", "usr-kabir"],
    ["qc", "usr-meera"],
    ["finance", "usr-farah"],
    ["store", "usr-priya"],
    ["support", "usr-neha"],
    ["auditor", "usr-anil"],
  ])("%s is told they cannot record, with no form and nothing to submit", async (_r, id) => {
    renderAs(<ArrivalForm />, id);
    expect(await screen.findByText("You cannot record an arrival.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record arrival" })).toBeNull();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });
});
