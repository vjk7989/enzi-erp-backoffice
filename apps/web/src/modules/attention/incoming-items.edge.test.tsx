// E33.5 edges: late and landed-without-papers shipments on Needs attention, who owns them, when they clear, and "claim from the carrier".
// Expected values are worked out by hand from docs/bmad/epics/e33-incoming-shipments.md, the orchestrator's rulings and the seed.
import type { Claim } from "@enzi/domain/finance/claim";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Arrival } from "@enzi/domain/warehouse/arrival";
import type { IncomingShipment } from "@enzi/domain/warehouse/incoming";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { incomingRepo } from "@/src/modules/buying/shipments/data";
import { claimRepo, closeClaimNow, raiseClaimNow } from "@/src/modules/money/claims/data";
import { arrivalRepo } from "@/src/modules/warehouse/arrivals/data";

import { buildAttention, itemsFor, type AttentionData, type Person } from "./engine";
import { NeedsAttention } from "./needs-attention";

vi.mock("next/navigation", () => ({ usePathname: () => "/needs-attention", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const aditi: Person = { id: "u-s", name: "Aditi", role: "sourcing" };
const ravi: Person = { id: "u-s2", name: "Ravi", role: "sourcing" };
const farah: Person = { id: "u-fa", name: "Farah", role: "finance" };
const papers = (on: (keyof IncomingShipment["documents"])[] = []): IncomingShipment["documents"] => ({
  commercialInvoice: on.includes("commercialInvoice"), packingList: on.includes("packingList"), transportDocument: on.includes("transportDocument"),
  certificateOfOrigin: on.includes("certificateOfOrigin"), billOfEntry: on.includes("billOfEntry"), insurance: on.includes("insurance"), inspectionCertificate: on.includes("inspectionCertificate"),
});
const ALL_SEVEN = Object.keys(papers()) as (keyof IncomingShipment["documents"])[];

/** Across a border, left on 1 Dec, planned at our gate on 10 Dec. */
const ship = (over: Partial<IncomingShipment> = {}, dates: Partial<IncomingShipment["dates"]> = {}) =>
  ({
    id: "ish-1", number: "ISH-000001", supplierId: "s1", deliverToId: "w1", crossBorder: true, status: "open", documents: papers(),
    lines: [{ poId: "po1", poLineId: "l1", qty: 5 }],
    dates: { departed: { planned: "2026-12-01", actual: "2026-12-01" }, landed: { planned: "2026-12-05" }, cleared: { planned: "2026-12-06" }, arrives: { planned: "2026-12-10" }, ...dates },
    ...over,
  }) as IncomingShipment;
const LANDED = { landed: { planned: "2026-12-05", actual: "2026-12-05" } };
const CLEARED = { ...LANDED, cleared: { planned: "2026-12-06", actual: "2026-12-07" } };
/** The order itself stays out of the list: a draft has no reminder of its own. */
const order = (id: string, ownerId: string) => ({ id, number: id, status: "draft", ownerId, lines: [], history: [] }) as unknown as PurchaseOrder;
const truck = (id: string, poId = "po1", shipmentId: string | undefined = "ish-1") =>
  ({ id, number: `ARR-${id}`, poId, shipmentId, crossBorder: true, arrivedAt: "2026-12-11", documents: papers(ALL_SEVEN) }) as unknown as Arrival;
const receiptFrom = (arrivalId: string, status = "posted") => ({ id: `r-${arrivalId}`, number: "GRN-1", status, arrivalId, receivedOn: "2026-12-11", lines: [] }) as unknown as Receipt;

const build = (over: Partial<AttentionData>, today: string) =>
  buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users: [founder, farah, aditi, ravi], supplierName: () => "Mill", materialName: () => "m", ...over }, founder, today);
const incoming = (over: Partial<AttentionData>, today: string) => build(over, today).filter((i) => i.kind === "incoming-shipment");
const pills = (over: Partial<AttentionData>, today: string) => incoming(over, today).map((i) => i.pill).sort();

describe("a late shipment", () => {
  it("due today is not late, one day after is '1 day', two days '2 days' (AC 4)", () => {
    expect(incoming({ incoming: [ship()] }, "2026-12-10")).toEqual([]);
    expect(incoming({ incoming: [ship()] }, "2026-12-11").map((i) => i.title)).toEqual(["Shipment ISH-000001 from Mill is 1 day late"]);
    expect(incoming({ incoming: [ship()] }, "2026-12-12").map((i) => i.title)).toEqual(["Shipment ISH-000001 from Mill is 2 days late"]);
  });

  it("counts days over the end of the year", () => {
    const s = ship({}, { arrives: { planned: "2026-12-31" } });
    expect(incoming({ incoming: [s] }, "2026-12-31")).toEqual([]);
    expect(incoming({ incoming: [s] }, "2027-01-02")[0]!.title).toMatch(/ is 2 days late$/);
  });

  it("shows although it never left, and moving the planned date clears it", () => {
    const planned = ship({}, { departed: { planned: "2026-12-01" } });
    expect(pills({ incoming: [planned] }, "2026-12-11")).toEqual(["Late"]);
    expect(pills({ incoming: [ship({}, { arrives: { planned: "2026-12-11" } })] }, "2026-12-11")).toEqual([]);
  });

  it("lost or cancelled asks for nothing, also when landed with papers missing (R11)", () => {
    for (const status of ["lost", "cancelled"] as const) expect(incoming({ incoming: [ship({ status }, LANDED)] }, "2026-12-20"), status).toEqual([]);
  });

  it("goes with its own arrival only, and stays away after the receipt (AC 1, R10)", () => {
    const late = (arrivals: Arrival[], receipts: Receipt[] = []) => incoming({ incoming: [ship()], arrivals, receipts }, "2026-12-12");
    expect(late([truck("a", "po1", "ish-2")])).toHaveLength(1);
    expect(late([{ ...truck("a"), shipmentId: undefined }])).toHaveLength(1);
    expect(late([truck("a")])).toEqual([]);
    expect(late([truck("a")], [receiptFrom("a", "draft")])).toEqual([]);
    expect(late([truck("a")], [receiptFrom("a")])).toEqual([]);
  });

  it("two orders, one truck received: the rest is late again until its own truck comes (R10)", () => {
    const s = ship({ lines: [{ poId: "po1", poLineId: "l1", qty: 5 }, { poId: "po2", poLineId: "l2", qty: 5 }] });
    const data = { incoming: [s], arrivals: [truck("a")], receipts: [receiptFrom("a")] };
    expect(pills(data, "2026-12-12")).toEqual(["Late"]);
    expect(pills({ ...data, arrivals: [truck("a"), truck("b", "po2")] }, "2026-12-12")).toEqual([]);
  });
});

describe("landed with papers missing", () => {
  it("is not asked before landing; from landing on it names the papers and is due two days later", () => {
    const documents = papers(["commercialInvoice", "packingList", "transportDocument", "certificateOfOrigin", "insurance"]);
    expect(incoming({ incoming: [ship({ documents })] }, "2026-12-05")).toEqual([]);
    const [item, ...more] = incoming({ incoming: [ship({ documents }, LANDED)] }, "2026-12-05");
    expect(more).toEqual([]);
    expect(item).toMatchObject({ pill: "Papers missing", dueAt: "2026-12-07", recordHref: "/buying/shipments/view?id=ish-1" });
    expect(item!.title).toBe("Shipment ISH-000001 from Mill has landed and is missing: Customs bill of entry, Inspection certificate");
  });

  it("stays after customs cleared, goes with the last of the seven papers (R7, R8)", () => {
    expect(pills({ incoming: [ship({ documents: papers(["billOfEntry"]) }, CLEARED)] }, "2026-12-08")).toEqual(["Papers missing"]);
    expect(pills({ incoming: [ship({ documents: papers(ALL_SEVEN) }, CLEARED)] }, "2026-12-08")).toEqual([]);
  });

  it("at the gate the shipment is silent and the arrival asks, once", () => {
    const arrival = { ...truck("a"), documents: papers() };
    const found = build({ incoming: [ship({}, LANDED)], arrivals: [arrival] }, "2026-12-12").filter((i) => /missing/i.test(`${i.title} ${i.pill}`));
    expect(found.map((i) => i.recordHref)).toEqual(["/warehouse/arrivals/view?id=a"]);
  });

  it("late and missing papers are two items with their own ids and the same shipment to open", () => {
    const found = incoming({ incoming: [ship({}, LANDED)] }, "2026-12-12");
    expect(found.map((i) => i.pill).sort()).toEqual(["Late", "Papers missing"]);
    expect(new Set(found.map((i) => i.id)).size).toBe(2);
    for (const i of found) expect(i.actions).toEqual([{ label: "Open the shipment", variant: "primary", href: "/buying/shipments/view?id=ish-1" }]);
  });
});

describe("who gets it", () => {
  const two = ship({ lines: [{ poId: "po1", poLineId: "l1", qty: 5 }, { poId: "po2", poLineId: "l2", qty: 5 }] });
  const pos = [order("po2", "u-s"), order("po1", "u-s2")];

  it("the owner of its first order, once, and not the owner of the second", () => {
    const found = incoming({ incoming: [two], pos }, "2026-12-12");
    expect(found.map((i) => i.ownerId)).toEqual(["u-s2"]);
    expect(itemsFor(found, ravi)).toHaveLength(1);
    expect(itemsFor(found, aditi)).toEqual([]);
    expect(itemsFor(found, founder)).toHaveLength(1);
  });

  it("an unknown owner or a missing order goes to sourcing, never to nobody", () => {
    expect(incoming({ incoming: [ship()], pos: [order("po1", "u-left")] }, "2026-12-12")[0]!.ownerId).toBe("u-s");
    expect(incoming({ incoming: [ship()] }, "2026-12-12")[0]!.ownerId).toBe("u-s");
  });
});

describe("claim from the carrier", () => {
  const short = { id: "x1", number: "GRN-000001", status: "posted", receivedOn: "2026-12-09", lines: [{ poLineId: "l1", qty: 8, shippedQty: 10, damagedQty: 0 }] } as unknown as Receipt;
  const claim = (type: Claim["source"]["type"], id: string, status: Claim["status"] = "open") => ({ id: "c", source: { type, id }, status }) as Claim;
  const left = (claims: Claim[], receipt = short) => build({ receipts: [receipt], claims }, "2026-12-10").filter((i) => i.kind === "receipt-claim");

  it("ends with a claim on this receipt in any status, or an old claim status (AC 3)", () => {
    expect(left([])).toHaveLength(1);
    for (const status of ["open", "recovered", "closed"] as const) expect(left([claim("receipt", "x1", status)]), status).toEqual([]);
    expect(left([], { ...short, claim: "written-off" })).toEqual([]);
  });

  it("a claim on another receipt, or on a parcel or shipment with the same id, does not end it", () => {
    expect(left([claim("receipt", "x2"), claim("parcel", "x1"), claim("incoming-shipment", "x1")])).toHaveLength(1);
  });
});

describe("Needs attention with stored rows", () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn();
    Element.prototype.hasPointerCapture = vi.fn(() => false);
    Element.prototype.releasePointerCapture = vi.fn();
  });
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  /** Opens the page afresh with one kind chosen; gives the rows' text once they are loaded. */
  const rowsOf = async (kind: string) => {
    cleanup();
    render(<NeedsAttention />, { wrapper: AppProviders });
    await waitFor(() => expect(screen.getAllByRole("link").length).toBeGreaterThan(0));
    fireEvent.keyDown(screen.getByRole("combobox", { name: "What" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: kind }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "What" })).toHaveTextContent(kind));
    return screen.queryAllByRole("link").map((l) => l.textContent ?? "");
  };
  const CHASE = "Incoming shipments to chase";
  const CLAIM = "Carrier claims to raise";

  it("the seeded ISH-000002, planned for 19 Dec, shows once on the 20th for Sujith and goes when its arrival is recorded (AC 1)", async () => {
    vi.setSystemTime(new Date(2026, 11, 20, 10));
    const rows = await rowsOf(CHASE);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain("Shipment ISH-000002 from Tessitura Valbiella is 1 day late");
    expect(rows[0]).toContain("Sujith");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/buying/shipments/view?id=ish-seed-2");
    await arrivalRepo.create({
      number: "ARR-000099", poId: "po-sg-000003", shipmentId: "ish-seed-2", crossBorder: true, arrivedAt: "2026-12-20", vehicleNo: "TN01", carrier: "Maersk", lrAwbNo: "M-1", cartons: 1, documents: papers(ALL_SEVEN),
    });
    expect(await rowsOf(CHASE)).toEqual([]);
  });

  it("landed on the 16th without two papers it is asked for, and ticking them clears it", async () => {
    vi.setSystemTime(new Date(2026, 11, 17, 10));
    expect(await rowsOf(CHASE)).toEqual([]);
    const s = (await incomingRepo.get("ish-seed-2"))!;
    await incomingRepo.update(s.id, { dates: { ...s.dates, landed: { planned: "2026-12-16", actual: "2026-12-16" } } });
    const rows = await rowsOf(CHASE);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain("is missing: Customs bill of entry, Inspection certificate");
    await incomingRepo.update(s.id, { documents: papers(ALL_SEVEN) });
    expect(await rowsOf(CHASE)).toEqual([]);
  });

  it("GRN-000018: raising the claim ends the reminder, and closing it without money does not bring it back; stock figures stay (AC 3, R16)", async () => {
    vi.setSystemTime(new Date(2026, 11, 10, 10));
    const claimRows = async () => (await rowsOf(CLAIM)).filter((t) => t.includes("GRN-000018"));
    const before = (await receiptRepo.get("rcp-000018"))!;
    const ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" as const }, at: "2026-12-10T10:00:00.000Z" };
    expect(await claimRows()).toHaveLength(1);
    const raised = await raiseClaimNow({ source: { type: "receipt", id: "rcp-000018" }, companyId: "co-in", against: "VRL", about: "Short", currency: "INR", value: 100 }, ctx);
    if (!raised.ok) throw new Error(raised.error);
    expect(await claimRows()).toEqual([]);
    expect((await closeClaimNow(raised.claim.id, "The carrier refused.", ctx)).ok).toBe(true);
    expect((await claimRepo.get(raised.claim.id))!.status).toBe("closed");
    expect(await claimRows()).toEqual([]);
    expect((await receiptRepo.get("rcp-000018"))!.lines).toEqual(before.lines);
  });
});
