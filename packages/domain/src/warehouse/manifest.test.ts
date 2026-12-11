import { describe, expect, it } from "vitest";
import { addShipment, closeManifest, DEMO_COURIERS, ManifestSchema, removeShipment, type Manifest } from "./manifest";

const man = (o: Partial<Manifest> = {}): Manifest => ({ id: "m1", createdAt: "t", updatedAt: "t", number: "MAN-0001", courier: "Delhivery", shipmentIds: [], status: "open", ...o });
const packed = { id: "s1", status: "packed" };

describe("manifest", () => {
  it("has the demo couriers and a valid schema", () => {
    expect(DEMO_COURIERS).toEqual(["Delhivery", "Blue Dart", "DTDC"]);
    expect(ManifestSchema.safeParse(man()).success).toBe(true);
    expect(ManifestSchema.safeParse(man({ status: "paused" as never })).success).toBe(false);
  });

  it("schema: courier from the list, unique shipments, close time only when closed", () => {
    expect(ManifestSchema.safeParse(man({ courier: "FedEx" as never })).success).toBe(false);
    expect(ManifestSchema.safeParse(man({ shipmentIds: ["s1", "s1"] })).success).toBe(false);
    expect(ManifestSchema.safeParse(man({ status: "closed" })).success).toBe(false);
    expect(ManifestSchema.safeParse(man({ closedAt: "2026-12-11T10:00:00Z" })).success).toBe(false);
    expect(ManifestSchema.safeParse(man({ status: "closed", closedAt: "2026-12-11T10:00:00Z" })).success).toBe(true);
  });

  it("adds a packed shipment", () => {
    expect(addShipment(man(), packed, [])).toEqual({ ok: true, value: man({ shipmentIds: ["s1"] }) });
  });
  it("refuses a shipment that is not packed", () => {
    for (const status of ["pick", "picked", "shipped"]) expect(addShipment(man(), { id: "s1", status }, [])).toMatchObject({ ok: false });
  });
  it("adding the same shipment again is a no-op", () => {
    const m = man({ shipmentIds: ["s1"] });
    expect(addShipment(m, packed, [m])).toEqual({ ok: true, value: m });
  });
  it("refuses a shipment already on another open manifest, but not one on a closed manifest", () => {
    const other = man({ id: "m2", shipmentIds: ["s1"] });
    expect(addShipment(man(), packed, [other])).toMatchObject({ ok: false });
    expect(addShipment(man(), packed, [{ ...other, status: "closed" }])).toMatchObject({ ok: true });
  });
  it("refuses a closed manifest", () => {
    expect(addShipment(man({ status: "closed" }), packed, [])).toMatchObject({ ok: false });
  });

  it("removes a shipment while open only", () => {
    expect(removeShipment(man({ shipmentIds: ["s1", "s2"] }), "s1")).toMatchObject({ ok: true, value: { shipmentIds: ["s2"] } });
    expect(removeShipment(man({ status: "closed", shipmentIds: ["s1"] }), "s1")).toMatchObject({ ok: false });
  });

  it("closes with a time, refusing empty and already closed", () => {
    expect(closeManifest(man(), "2026-12-11T10:00:00Z")).toMatchObject({ ok: false });
    expect(closeManifest(man({ shipmentIds: ["s1"] }), "2026-12-11T10:00:00Z")).toMatchObject({ ok: true, value: { status: "closed", closedAt: "2026-12-11T10:00:00Z" } });
    expect(closeManifest(man({ status: "closed", shipmentIds: ["s1"] }), "2026-12-11T10:00:00Z")).toMatchObject({ ok: false });
    for (const at of ["", "x", "2026-12-11"]) expect(closeManifest(man({ shipmentIds: ["s1"] }), at)).toMatchObject({ ok: false });
  });
  it("does not mutate its input", () => {
    const m = man();
    addShipment(m, packed, []);
    expect(m.shipmentIds).toEqual([]);
  });
});
