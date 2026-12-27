// E33.5: late and landed-without-papers shipments, and the carrier claim item once a claim exists.
import type { IncomingShipment } from "@enzi/domain/warehouse/incoming";
import { describe, expect, it } from "vitest";
import { buildAttention, type AttentionData, type Person } from "./engine";

const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const src: Person = { id: "u-s", name: "Aditi", role: "sourcing" };
const base = (over: Partial<AttentionData>): AttentionData => ({
  pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users: [founder, src], supplierName: () => "Mill", materialName: () => "m", ...over,
});
const off = { commercialInvoice: false, packingList: false, transportDocument: false, certificateOfOrigin: false, billOfEntry: false, insurance: false, inspectionCertificate: false };
const ship = (over: Partial<IncomingShipment> = {}) =>
  ({
    id: "ish-1", number: "ISH-000001", supplierId: "s1", deliverToId: "l1", crossBorder: false, status: "open", documents: off,
    lines: [{ poId: "po1", poLineId: "l1", qty: 5 }],
    dates: { departed: { planned: "2026-12-01", actual: "2026-12-01" }, arrives: { planned: "2026-12-10" } },
    ...over,
  }) as IncomingShipment;
const items = (over: Partial<AttentionData>, today: string) => buildAttention(base(over), founder, today);

describe("incoming shipment items", () => {
  it("a late shipment shows once, and goes when the arrival is recorded", () => {
    const found = items({ incoming: [ship()] }, "2026-12-12");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "incoming-shipment", title: "Shipment ISH-000001 from Mill is 2 days late", ownerId: src.id });
    expect(items({ incoming: [ship()], arrivals: [{ id: "a1", poId: "po1", shipmentId: "ish-1", arrivedAt: "2026-12-12", documents: {} } as never] }, "2026-12-12").filter((i) => i.kind === "incoming-shipment")).toHaveLength(0);
  });
  it("a shipment due today is not late", () => expect(items({ incoming: [ship()] }, "2026-12-10")).toHaveLength(0));
  it("a landed shipment with papers missing shows", () => {
    const landed = ship({ crossBorder: true, dates: { departed: { planned: "2026-12-01", actual: "2026-12-01" }, landed: { planned: "2026-12-05", actual: "2026-12-05" }, cleared: { planned: "2026-12-06" }, arrives: { planned: "2026-12-10" } } });
    const [i] = items({ incoming: [landed] }, "2026-12-06");
    expect(i).toMatchObject({ pill: "Papers missing", dueAt: "2026-12-07" });
  });
});

describe("claim from the carrier", () => {
  const receipt = { id: "r1", number: "GRN-000001", status: "posted", receivedOn: "2026-12-01", lines: [{ poLineId: "l1", qty: 8, shippedQty: 10, damagedQty: 0 }] } as never;
  const claims = (over: Partial<AttentionData>) => items({ receipts: [receipt], ...over }, "2026-12-02").filter((i) => i.kind === "receipt-claim");

  it("goes once a claim exists, also one closed without money", () => {
    expect(claims({})).toHaveLength(1);
    for (const status of ["open", "closed"]) expect(claims({ claims: [{ source: { type: "receipt", id: "r1" }, status } as never] })).toHaveLength(0);
  });
});
