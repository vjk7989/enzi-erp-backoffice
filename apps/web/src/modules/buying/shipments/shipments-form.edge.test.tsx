// E33.3 edges: the form, the saves and the page. The pinned day is 15 Dec 2026, 10:00 in India.
// Seed used, by hand: PO-IN-000216 confirmed, 1,400 m at 309, 5% tolerance, so 1,470 at most; PO-IN-000208 part received,
// 600 of 1,000 m left at 310; PO-IN-000214 in production; all three Shree Textiles to Kavya. PO-SG-000001 is from Italy: 200 of 500 kg left, 225 at most.
import type { IncomingInput } from "@enzi/domain/warehouse/incoming";
import { Toaster } from "@enzi/ui";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { PurchaseOrderDetail } from "@/src/modules/buying/purchase-orders/po-detail";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { raiseClaimNow } from "@/src/modules/money/claims/data";
import { ClaimList } from "@/src/modules/money/claims/list";
import { arrivalRepo } from "@/src/modules/warehouse/arrivals/data";
import { createIncomingNow, departIncoming, endIncomingNow, incomingRepo, recordIncomingStep } from "./data";
import { IncomingDetail } from "./detail";
import { IncomingForm } from "./form";

const nav = vi.hoisted(() => ({ search: "", push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/buying/shipments",
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const ALL = { pageSize: 500 };
const TODAY = "2026-12-15";
const [SOURCING, FINANCE, WAREHOUSE, AUDITOR] = ["usr-aditi", "usr-farah", "usr-rajesh", "usr-anil"];
const as = (role: string) => ({ user: { id: "usr-aditi", name: "Aditi Rao", role } as never, at: "2026-12-15T04:30:00.000Z" });
const sourcing = as("sourcing");

const shipments = async () => (await incomingRepo.list(ALL)).items;
const order = async (id: string) => (await poRepo.get(id))!;
/** Everything a refused save could have touched. */
const stored = async () => JSON.stringify([await shipments(), (await poRepo.list(ALL)).items]);

const input = (lines: [string, number][], more: Partial<IncomingInput> = {}): IncomingInput => ({
  mode: "road",
  carrier: "Gati",
  lines: lines.map(([poId, qty]) => ({ poId, poLineId: `${poId}-l1`, qty })),
  planned: { departed: "2026-12-16", arrives: "2026-12-20" },
  ...more,
});
const plan = async (lines: [string, number][], more?: Partial<IncomingInput>) => {
  const r = await createIncomingNow(input(lines, more), sourcing);
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};
const departed = async (lines: [string, number][], more?: Partial<IncomingInput>) => {
  const s = await plan(lines, more);
  const r = await departIncoming(s.id, TODAY, sourcing, TODAY);
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};
/** A stored copy of a seeded order with one line, its line id made from the new id. */
const copy = async (from: string, id: string, number: string, more: object, line: object = {}) => {
  const base = await order(from);
  return poRepo.createWithId(id, { ...base, number, ...more, lines: [{ ...base.lines[0]!, id: `${id}-l1`, ...line }] });
};
/** Another tab records a truck at the gate for this shipment; the open page does not know it. */
const truckArrives = async (shipmentId: string) => {
  const any = (await arrivalRepo.list(ALL)).items.find((a) => !a.shipmentId)!;
  await arrivalRepo.update(any.id, { shipmentId });
};

const form = (search = "", user = SOURCING) => {
  nav.search = search;
  return renderAs(<><IncomingForm /><Toaster /></>, user);
};
const page = (id: string, user = SOURCING) => renderAs(<><IncomingDetail id={id} /><Toaster /></>, user);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const saveForm = () => press("Save shipment");
const chooseSupplier = async (name: string) => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: "Supplier" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name }));
};
const dialog = () => within(screen.getByRole("dialog"));
const step = (name: string) => within(screen.getByRole("group", { name }));
const ticked = () => screen.queryAllByRole("checkbox").filter((c) => (c as HTMLInputElement).checked);

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  nav.push.mockClear();
  nav.search = "";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 15, 10));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the form", () => {
  it("puts two orders of the chosen supplier on one shipment, each quantity filled with what is left (AC 1)", async () => {
    form();
    await chooseSupplier("Shree Textiles Surat");
    expect(ticked()).toEqual([]);
    fireEvent.click(screen.getByRole("checkbox", { name: /PO-IN-000216/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /PO-IN-000208/ }));
    expect(screen.getByLabelText(/^Quantity of PO-IN-000216/)).toHaveValue(1400);
    expect(screen.getByLabelText(/^Quantity of PO-IN-000208/)).toHaveValue(600);
    expect(screen.queryByLabelText("Planned landing")).toBeNull(); // India to India (R3)
    type("Planned departure", "2026-12-16");
    type("Planned arrival", "2026-12-20");
    saveForm(); // the carrier may stay empty while planned
    expect(await screen.findByText("Shipment ISH-000005 is planned.")).toBeInTheDocument();
    const made = (await shipments()).find((s) => s.number === "ISH-000005")!;
    expect(made).toMatchObject({ supplierId: "sup-shree", companyId: "co-in", currency: "INR", deliverToId: "loc-kavya", crossBorder: false, carrier: "", status: "open" });
    expect(made.lines.map((l) => [l.poId, l.qty]).sort()).toEqual([["po-in-000208", 600], ["po-in-000216", 1400]]);
    expect(made.dates.landed).toBeUndefined();
    expect(nav.push).toHaveBeenCalledWith(`/buying/shipments/view?id=${made.id}`);
    expect((await order("po-in-000216")).status).toBe("confirmed"); // planning moves no order
  });

  it("another supplier starts with nothing ticked", async () => {
    form("po=po-in-000216");
    await waitFor(() => expect(ticked()).toHaveLength(1));
    await chooseSupplier("PackCraft Bhiwandi");
    expect(screen.getByRole("checkbox", { name: /PO-IN-000217/ })).toBeInTheDocument();
    expect(ticked()).toEqual([]);
  });

  it("across a border: 226 kg refused, 225 kg with all four dates saved", async () => {
    form("po=po-sg-000001");
    const qty = await screen.findByLabelText(/^Quantity of PO-SG-000001/);
    expect(qty).toHaveValue(200);
    type("Planned departure", "2026-12-16");
    type("Planned arrival", "2026-12-22");
    const before = await stored();
    fireEvent.change(qty, { target: { value: "226" } });
    saveForm();
    expect((await screen.findByRole("alert")).textContent).toBe("226 kg is more than the 225 kg of PO-SG-000001 that can still be shipped.");
    fireEvent.change(qty, { target: { value: "225" } });
    saveForm();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Give the planned landing date."));
    expect(await stored()).toBe(before);
    type("Planned landing", "2026-12-19");
    type("Planned customs clearance", "2026-12-20");
    saveForm();
    await waitFor(async () => expect(await shipments()).toHaveLength(5));
    expect((await shipments()).find((s) => s.number === "ISH-000005")).toMatchObject({
      crossBorder: true,
      lines: [{ poId: "po-sg-000001", qty: 225 }],
      dates: { departed: { planned: "2026-12-16" }, landed: { planned: "2026-12-19" }, cleared: { planned: "2026-12-20" }, arrives: { planned: "2026-12-22" } },
    });
  });

  it("each wrong input shows its sentence and writes nothing; the button works again (AC 4)", async () => {
    await copy("po-in-000216", "po-far", "PO-IN-900009", { deliverToId: "loc-bhiwandi" });
    const before = await stored();
    form("po=po-in-000216");
    const box = await screen.findByLabelText(/^Quantity of PO-IN-000216/);
    const refused = async (text: string | RegExp) => {
      saveForm();
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(text));
      expect(screen.getByRole("button", { name: "Save shipment" })).toBeEnabled();
    };
    await refused("Give the planned departure date.");
    type("Planned departure", "2026-12-20");
    type("Planned arrival", "2026-12-19");
    await refused("The planned arrival date cannot be before the step before it.");
    for (const qty of ["", "0", "-5"]) {
      fireEvent.change(box, { target: { value: qty } });
      await refused("Enter a quantity above zero for every line of PO-IN-000216.");
    }
    fireEvent.change(box, { target: { value: "100" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /PO-IN-900009/ }));
    await refused(/is delivered to another place than/);
    for (const c of ticked()) fireEvent.click(c);
    await refused("Add at least one line from an order.");
    expect(await stored()).toBe(before);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("does not offer an order already fully on its way, also from its own address", async () => {
    form("po=po-sg-000003"); // 250 + 150 of 400 kg are on two shipments
    await chooseSupplier("Tessitura Valbiella");
    expect(screen.getByRole("checkbox", { name: /PO-SG-000001/ })).not.toBeChecked();
    expect(screen.queryByRole("checkbox", { name: /PO-SG-000003/ })).toBeNull();
  });

  it.each([FINANCE, WAREHOUSE, AUDITOR])("%s, without the right, gets no form", async (user) => {
    form("po=po-in-000216", user);
    expect(await screen.findByText("You cannot plan a shipment.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save shipment" })).toBeNull();
  });
});

describe("two saves at once", () => {
  it("the second plan for the same goods is checked against the first: 1,400 of 1,470 m gone leaves 70", async () => {
    const [a, b] = await Promise.all([createIncomingNow(input([["po-in-000216", 1400]]), sourcing), createIncomingNow(input([["po-in-000216", 71]]), sourcing)]);
    expect(a.ok).toBe(true);
    expect(b).toEqual({ ok: false, error: "71 m is more than the 70 m of PO-IN-000216 that can still be shipped." });
    const [c, d] = await Promise.all([createIncomingNow(input([["po-in-000216", 70]]), sourcing), createIncomingNow(input([["po-in-000208", 5]]), sourcing)]);
    expect([a, c, d].map((r) => r.ok && r.patch.number)).toEqual(["ISH-000005", "ISH-000006", "ISH-000007"]);
  });

  it("two departures record one, and the order moves to Shipped once (AC 3)", async () => {
    const s = await plan([["po-in-000214", 1100]]);
    const history = (await order("po-in-000214")).history.length;
    const [a, b] = await Promise.all([departIncoming(s.id, TODAY, sourcing, TODAY), departIncoming(s.id, "2026-12-14", sourcing, TODAY)]);
    expect([a.ok, a.notMoved]).toEqual([true, []]);
    expect(b).toMatchObject({ ok: false, error: "The departure already has its real date." });
    const po = await order("po-in-000214"); // was in production
    expect([po.status, po.history.length]).toEqual(["shipped", history + 1]);
    expect((await incomingRepo.get(s.id))!.dates.departed.actual).toBe(TODAY);
  });

  it("a cancellation saved first stops the departure, and the order stays confirmed", async () => {
    const s = await plan([["po-in-000216", 10]]);
    const [gone, late] = await Promise.all([endIncomingNow(s.id, "cancelled", "Not ready", sourcing), departIncoming(s.id, TODAY, sourcing, TODAY)]);
    expect(gone.ok).toBe(true);
    expect(late).toEqual({ ok: false, error: `${s.number} is cancelled, so it cannot be changed.`, notMoved: [] });
    expect((await order("po-in-000216")).status).toBe("confirmed");
  });
});

describe("the departure and the orders (R9)", () => {
  it("names the work order and the part-received order in the toast and leaves both as they are (AC 3)", async () => {
    await copy("po-in-000213", "po-conf", "PO-IN-900001", { status: "confirmed" });
    await copy("po-in-000213", "po-part", "PO-IN-900002", { status: "partly-received" });
    const s = await plan([["po-conf", 10], ["po-in-000223", 10], ["po-part", 10]]);
    const left = [await order("po-in-000223"), await order("po-part")];
    page(s.id);
    await screen.findByRole("group", { name: "Departure" });
    fireEvent.click(step("Departure").getByRole("button", { name: "Record date" }));
    const save = dialog().getByRole("button", { name: "Save date" });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(await screen.findByText("Departure saved. Orders left as they are: PO-IN-000223, PO-IN-900002.")).toBeInTheDocument();
    await waitFor(() => expect(step("Departure").getByText("Happened 15 Dec")).toBeInTheDocument());
    expect((await order("po-conf")).status).toBe("shipped");
    expect([await order("po-in-000223"), await order("po-part")]).toEqual(left);
    expect((await incomingRepo.get(s.id))!.history).toHaveLength(2);
  });

  it("an order cancelled since the plan stays cancelled and is named; one already Shipped is not written again", async () => {
    const s = await plan([["po-in-000216", 10], ["po-in-000211", 10]]);
    await poRepo.update("po-in-000216", { status: "cancelled" });
    const shipped = await order("po-in-000211");
    const r = await departIncoming(s.id, TODAY, sourcing, TODAY);
    expect(r.ok).toBe(true);
    expect(r.notMoved).toContain("PO-IN-000216");
    expect((await order("po-in-000216")).status).toBe("cancelled");
    expect(await order("po-in-000211")).toEqual(shipped);
  });

  it("tomorrow, no date, or a person without the right: a sentence, and neither shipment nor order changes (AC 4)", async () => {
    const s = await plan([["po-in-000216", 10]]);
    const before = await stored();
    expect(await departIncoming(s.id, TODAY, as("warehouse"), TODAY)).toEqual({ ok: false, error: "Only sourcing or the founder can change a shipment.", notMoved: [] });
    expect(await departIncoming("ish-none", TODAY, sourcing, TODAY)).toEqual({ ok: false, error: "We could not find this shipment.", notMoved: [] });
    page(s.id);
    await screen.findByRole("group", { name: "Departure" });
    fireEvent.click(step("Departure").getByRole("button", { name: "Record date" }));
    expect(dialog().getByLabelText("Date it happened")).toHaveValue(TODAY);
    for (const [value, text] of [["2026-12-16", "The departure date cannot be in the future."], ["", "Give the departure date."]] as const) {
      fireEvent.change(dialog().getByLabelText("Date it happened"), { target: { value } });
      fireEvent.click(dialog().getByRole("button", { name: "Save date" }));
      await waitFor(() => expect(dialog().getByRole("alert").textContent).toBe(text));
    }
    expect(await stored()).toBe(before);
  });
});

describe("the page: dates and papers", () => {
  it("moves the planned arrival with from and to in the history; refuses once a truck came that the page does not know (AC 5, R5)", async () => {
    const s = await departed([["po-in-000216", 10]]);
    page(s.id);
    await screen.findByRole("group", { name: "Arrival" });
    const move = async (value: string) => {
      fireEvent.click(step("Arrival").getByRole("button", { name: "Move date" }));
      fireEvent.change(dialog().getByLabelText("New planned date"), { target: { value } });
    };
    await move("2026-12-22");
    fireEvent.click(dialog().getByRole("button", { name: "Move date" }));
    expect(await screen.findByText(/moved the planned arrival date from 20 Dec 2026 to 22 Dec 2026\./)).toBeInTheDocument();
    expect(step("Arrival").getByText("Planned 22 Dec")).toBeInTheDocument();
    await move("2026-12-24");
    await truckArrives(s.id);
    const before = await stored();
    fireEvent.click(dialog().getByRole("button", { name: "Move date" }));
    expect((await dialog().findByRole("alert")).textContent).toBe(`Goods of ${s.number} have reached the gate, so its planned arrival date can no longer be moved.`);
    expect(await stored()).toBe(before);
  });

  it("customs: refused without the bill of entry, or ticked without its number; then cleared, and the number must stay (R8)", async () => {
    expect((await recordIncomingStep("ish-seed-2", "landed", "2026-12-14", sourcing, TODAY)).ok).toBe(true);
    page("ish-seed-2");
    await screen.findByRole("group", { name: "Customs clearance" });
    const clear = () => {
      fireEvent.click(step("Customs clearance").getByRole("button", { name: "Record date" }));
      fireEvent.click(dialog().getByRole("button", { name: "Save date" }));
    };
    const refusal = "Tick the bill of entry and enter its number before customs can be marked cleared.";
    clear();
    expect((await dialog().findByRole("alert")).textContent).toBe(refusal);
    fireEvent.click(dialog().getByRole("button", { name: "Not yet" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /bill of entry/i }));
    press("Save papers");
    await waitFor(async () => expect((await incomingRepo.get("ish-seed-2"))!.documents.billOfEntry).toBe(true));
    clear();
    expect((await dialog().findByRole("alert")).textContent).toBe(refusal);
    fireEvent.click(dialog().getByRole("button", { name: "Not yet" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/^Missing: [^,]+\.$/)); // only the inspection certificate
    type("Bill of entry number", "  BE-77 ");
    press("Save papers");
    await waitFor(async () => expect((await incomingRepo.get("ish-seed-2"))!.billOfEntryNo).toBe("BE-77"));
    clear();
    expect(await screen.findByText("Customs cleared")).toBeInTheDocument();
    type("Bill of entry number", " ");
    press("Save papers");
    expect(await screen.findByText("Customs is cleared, so the bill of entry and its number must stay.")).toBeInTheDocument();
    expect((await incomingRepo.get("ish-seed-2"))!.billOfEntryNo).toBe("BE-77");
  });

  it("a double click on Save papers writes one line in the history (AC 2)", async () => {
    page("ish-seed-1");
    const save = await screen.findByRole("button", { name: "Save papers" });
    const before = (await incomingRepo.get("ish-seed-1"))!.history.length;
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(async () => expect((await incomingRepo.get("ish-seed-1"))!.history.length).toBeGreaterThan(before));
    // A third, queued save is the fence: whatever the clicks queued is written before it answers.
    await recordIncomingStep("ish-none", "landed", TODAY, sourcing, TODAY);
    expect((await incomingRepo.get("ish-seed-1"))!.history).toHaveLength(before + 1);
  });

  it("at the gate and received: no Mark lost, no Cancel, no moving the arrival, but papers can be completed; quantities follow the receipt", async () => {
    const first = page("ish-seed-1");
    expect(await screen.findByText("At the gate")).toBeInTheDocument();
    const cells = () => within(screen.getByRole("link", { name: "PO-IN-000213" }).closest("tr")!).getAllByRole("cell").map((c) => c.textContent);
    expect(cells().slice(2)).toEqual(["500 m", "0 m", "500 m"]);
    first.unmount();
    // Shipped 500 m, 480 received: 20 short, nothing still coming.
    const draft = await receiptRepo.get("rcp-000017");
    await receiptRepo.update("rcp-000017", { status: "posted", arrivalId: "arr-seed-2", lines: [{ ...draft!.lines[0]!, qty: 480 }] });
    page("ish-seed-1");
    expect(await screen.findByRole("link", { name: "PO-IN-000213" })).toBeInTheDocument();
    expect(cells().slice(2)).toEqual(["500 m", "480 m", "0 m"]);
    for (const name of ["Mark lost", "Cancel", "Move date"]) expect(screen.queryByRole("button", { name }), name).toBeNull();
    expect(step("Arrival").getByText("Happened 10 Dec")).toBeInTheDocument();
    type("Transport number", "LR-9");
    press("Save papers");
    await waitFor(async () => expect((await incomingRepo.get("ish-seed-1"))!.transportNo).toBe("LR-9"));
  });

  it("finance and the auditor read everything and change nothing", async () => {
    for (const user of [FINANCE, AUDITOR]) {
      page("ish-seed-2", user);
      await screen.findByRole("group", { name: "Landing" });
      for (const name of ["Mark lost", "Record date", "Move date", "Save papers"]) expect(screen.queryByRole("button", { name }), name).toBeNull();
      for (const box of screen.getAllByRole("checkbox")) expect(box).toBeDisabled();
      cleanup();
    }
  });
});

describe("lost and cancelled (R11)", () => {
  it("a lost shipment claims everything at the rate after discount, and its goods can be shipped again", async () => {
    // 1,000 m × 309 = 309,000 and 600 m × 310 less 10% = 167,400: together 476,400.
    await copy("po-in-000208", "po-disc", "PO-IN-900003", {}, { discountPct: 10 });
    const s = await departed([["po-in-000216", 1000], ["po-disc", 600]]);
    page(s.id);
    fireEvent.click(await screen.findByRole("button", { name: "Mark lost" }));
    fireEvent.change(dialog().getByLabelText("Reason"), { target: { value: "Truck fire" } });
    const confirm = dialog().getByRole("button", { name: "Mark lost" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    fireEvent.click(await screen.findByRole("button", { name: "Raise a claim" }));
    expect(dialog().getByLabelText("Value claimed (INR)")).toHaveValue(476400);
    expect(dialog().getByLabelText(/^Against/)).toHaveValue("Gati");
    fireEvent.click(dialog().getByRole("button", { name: "Not yet" }));
    for (const name of ["Mark lost", "Record date", "Move date", "Save papers"]) expect(screen.queryByRole("button", { name }), name).toBeNull();
    expect((await incomingRepo.get(s.id))!.history).toHaveLength(3); // created, departed, lost once
    expect((await createIncomingNow(input([["po-in-000216", 1400]]), sourcing)).ok).toBe(true);
  });

  it("before departure it is Cancel, not Mark lost; blanks are no reason; cancelled shows no claim", async () => {
    const s = await plan([["po-in-000216", 1470]]);
    page(s.id);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Mark lost" })).toBeNull();
    fireEvent.change(dialog().getByLabelText("Reason"), { target: { value: "   " } });
    fireEvent.click(dialog().getByRole("button", { name: "Cancel shipment" }));
    expect((await dialog().findByRole("alert")).textContent).toBe("Give a reason.");
    expect((await incomingRepo.get(s.id))!.status).toBe("open");
    fireEvent.change(dialog().getByLabelText("Reason"), { target: { value: "Mill is late" } });
    fireEvent.click(dialog().getByRole("button", { name: "Cancel shipment" }));
    expect(await screen.findByText("Cancelled")).toBeInTheDocument();
    expect(screen.getByText(/cancelled the shipment: Mill is late/)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Claim" })).toBeNull();
    expect((await createIncomingNow(input([["po-in-000216", 1470]]), sourcing)).ok).toBe(true);
  });

  it("Mark lost on a page that missed the truck at the gate is refused and writes nothing", async () => {
    const s = await departed([["po-in-000216", 10]]);
    page(s.id);
    fireEvent.click(await screen.findByRole("button", { name: "Mark lost" }));
    fireEvent.change(dialog().getByLabelText("Reason"), { target: { value: "No news" } });
    await truckArrives(s.id);
    fireEvent.click(dialog().getByRole("button", { name: "Mark lost" }));
    expect((await dialog().findByRole("alert")).textContent).toBe(`Goods of ${s.number} have already arrived, so it cannot be marked lost.`);
    expect((await incomingRepo.get(s.id))!.status).toBe("open");
  });
});

describe("links to a shipment", () => {
  it("the order page links its shipments, and offers a plan only to who may and while the order can take goods", async () => {
    const planLink = () => screen.queryByRole("link", { name: "Plan a shipment" });
    renderAs(<PurchaseOrderDetail id="po-in-000213" />, SOURCING);
    expect(await screen.findByRole("link", { name: "ISH-000001" })).toHaveAttribute("href", "/buying/shipments/view?id=ish-seed-1");
    expect(planLink()).toHaveAttribute("href", "/buying/shipments/new?po=po-in-000213");
    cleanup();
    renderAs(<PurchaseOrderDetail id="po-in-000213" />, FINANCE);
    expect(await screen.findByRole("link", { name: "ISH-000001" })).toBeInTheDocument();
    expect(planLink()).toBeNull();
    cleanup();
    await poRepo.update("po-in-000213", { status: "cancelled" });
    renderAs(<PurchaseOrderDetail id="po-in-000213" />, SOURCING);
    expect(await screen.findByRole("link", { name: "ISH-000001" })).toBeInTheDocument();
    expect(planLink()).toBeNull();
  });

  it("the Claims page names the shipment; an unknown shipment address says so", async () => {
    await endIncomingNow("ish-seed-2", "lost", "Ship sank", sourcing);
    const claim = { source: { type: "incoming-shipment" as const, id: "ish-seed-2" }, companyId: "co-sg", against: "Maersk", about: "Sank", currency: "EUR", value: 7750 };
    expect((await raiseClaimNow(claim, as("founder"))).ok).toBe(true);
    renderAs(<ClaimList />, FINANCE);
    expect(await screen.findByRole("link", { name: "Shipment ISH-000002" })).toHaveAttribute("href", "/buying/shipments/view?id=ish-seed-2");
    cleanup();
    page("ish-none");
    expect(await screen.findByText("We could not find this shipment.")).toBeInTheDocument();
  });
});

describe("the page: history", () => {
  it("shows the newest entry first, also when all were saved in the same minute", async () => {
    const s = await departed([["po-in-000216", 10]]); // planned and departed at 10:00
    page(s.id);
    const list = (await screen.findByRole("heading", { name: "History" })).parentElement!;
    const shown = within(list).getAllByRole("listitem").map((li) => li.textContent);
    expect(shown).toHaveLength(2);
    expect(shown[0]).toContain("recorded the departure on 15 Dec 2026.");
    expect(shown[1]).toContain(s.history[0]!.text);
  });
});
