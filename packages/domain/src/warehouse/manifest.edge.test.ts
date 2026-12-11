import { describe, expect, it } from "vitest";
import { nextNumber } from "../masters";
import { addShipment, closeManifest, DEMO_COURIERS, ManifestSchema, removeShipment, type Manifest } from "./manifest";

const man = (o: Partial<Manifest> = {}): Manifest => ({
  id: "m1", createdAt: "t", updatedAt: "t", number: "MAN-0001", courier: "Delhivery", shipmentIds: [], status: "open", ...o,
});
const ship = (status: string, id = "s1") => ({ id, status });
const AT = "2026-12-11T10:00:00.000Z";

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object") {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}

describe("ManifestSchema edges", () => {
  it("number formats", () => {
    for (const number of ["MAN-0001", "MAN-000001", nextNumber("MAN", [])]) expect(ManifestSchema.safeParse(man({ number })).success).toBe(true);
    for (const number of ["MAN-1", "MAN-123", "man-0001", "MAN0001", "MAN-0001 ", "ARR-0001", ""]) {
      expect(ManifestSchema.safeParse(man({ number })).success).toBe(false);
    }
  });
  it("every demo courier is accepted", () => {
    for (const courier of DEMO_COURIERS) expect(ManifestSchema.safeParse(man({ courier })).success).toBe(true);
  });
  it("a courier outside DEMO_COURIERS, blank, or wrong case is refused", () => {
    for (const courier of ["FedEx", "", "   ", "delhivery", "Blue Dart "]) {
      expect(ManifestSchema.safeParse(man({ courier: courier as never })).success).toBe(false);
    }
  });
  it("duplicate shipmentIds are refused (adjacent or not); an empty id is refused; distinct ids pass", () => {
    expect(ManifestSchema.safeParse(man({ shipmentIds: ["s1", "s1"] })).success).toBe(false);
    expect(ManifestSchema.safeParse(man({ shipmentIds: ["s1", "s2", "s1"] })).success).toBe(false);
    expect(ManifestSchema.safeParse(man({ shipmentIds: ["s1", "s2"] })).success).toBe(true);
    expect(ManifestSchema.safeParse(man({ shipmentIds: [""] })).success).toBe(false);
  });
  it("status is open|closed only", () => {
    for (const status of ["Open", "CLOSED", "", "draft"]) expect(ManifestSchema.safeParse(man({ status: status as never })).success).toBe(false);
  });
  it("closedAt is required exactly when closed", () => {
    expect(ManifestSchema.safeParse(man({ status: "closed", shipmentIds: ["s1"] })).success).toBe(false);
    expect(ManifestSchema.safeParse(man({ status: "closed", shipmentIds: ["s1"], closedAt: AT })).success).toBe(true);
    expect(ManifestSchema.safeParse(man()).success).toBe(true);
  });
  it("open with closedAt is refused (recorded)", () => {
    expect(ManifestSchema.safeParse(man({ closedAt: AT })).success).toBe(false);
  });
});

describe("addShipment edges", () => {
  it("only packed is accepted across pick, packed, shipped, delivered, rto", () => {
    for (const status of ["pick", "picked", "shipped", "delivered", "rto", "Packed", ""]) {
      const r = addShipment(man(), ship(status), []);
      expect(r).toEqual({ ok: false, error: expect.any(String) });
    }
    expect(addShipment(man(), ship("packed"), [])).toEqual({ ok: true, value: man({ shipmentIds: ["s1"] }) });
  });
  it("closed is checked before status: a closed manifest refuses even a non-packed shipment with the closed error", () => {
    const closed = man({ status: "closed", shipmentIds: ["s0"], closedAt: AT });
    const a = addShipment(closed, ship("shipped"), []);
    const b = addShipment(closed, ship("packed"), []);
    expect(a.ok).toBe(false);
    expect(b.ok).toBe(false);
    if (!a.ok && !b.ok) expect(a.error).toBe(b.error);
  });
  it("closed manifest refuses even a shipment already on it", () => {
    expect(addShipment(man({ status: "closed", shipmentIds: ["s1"] }), ship("packed"), []).ok).toBe(false);
  });
  it("status is checked before the duplicate no-op: an already-listed shipment that is now shipped is refused", () => {
    expect(addShipment(man({ shipmentIds: ["s1"] }), ship("shipped"), []).ok).toBe(false);
  });
  it("already on this manifest → ok and unchanged (same ids, no duplicate)", () => {
    const m = man({ shipmentIds: ["s1", "s2"] });
    const r = addShipment(m, ship("packed"), [m]);
    expect(r).toEqual({ ok: true, value: m });
  });
  it("on another open manifest → refused", () => {
    const other = man({ id: "m2", number: "MAN-0002", shipmentIds: ["s1"] });
    expect(addShipment(man(), ship("packed"), [other])).toEqual({ ok: false, error: expect.any(String) });
  });
  it("on another manifest that is closed → allowed (recorded)", () => {
    const other = man({ id: "m2", number: "MAN-0002", shipmentIds: ["s1"], status: "closed", closedAt: AT });
    expect(addShipment(man(), ship("packed"), [other])).toEqual({ ok: true, value: man({ shipmentIds: ["s1"] }) });
  });
  it("the current manifest included in openManifests (even a stale copy listing the shipment) does not block", () => {
    const stale = man({ shipmentIds: ["s1"] });
    expect(addShipment(man(), ship("packed"), [stale])).toEqual({ ok: true, value: man({ shipmentIds: ["s1"] }) });
  });
  it("other open manifests without the shipment do not block; new id is appended last", () => {
    const others = [man({ id: "m2", shipmentIds: ["s9"] }), man({ id: "m3", shipmentIds: [] })];
    const r = addShipment(man({ shipmentIds: ["s0"] }), ship("packed"), others);
    expect(r).toEqual({ ok: true, value: man({ shipmentIds: ["s0", "s1"] }) });
  });
  it("does not mutate deep-frozen inputs and returns a new object on change", () => {
    const m = deepFreeze(man({ shipmentIds: ["s0"] }));
    const others = deepFreeze([man({ id: "m2", shipmentIds: ["s9"] })]);
    const s = deepFreeze(ship("packed"));
    const r = addShipment(m, s, others);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).not.toBe(m);
      expect(r.value.shipmentIds).toEqual(["s0", "s1"]);
    }
    expect(m.shipmentIds).toEqual(["s0"]);
  });
});

describe("removeShipment edges", () => {
  it("removes only the given id, keeping order", () => {
    expect(removeShipment(man({ shipmentIds: ["a", "b", "c"] }), "b")).toEqual({ ok: true, value: man({ shipmentIds: ["a", "c"] }) });
  });
  it("removing an id not on the manifest → ok, ids unchanged", () => {
    const m = man({ shipmentIds: ["a"] });
    expect(removeShipment(m, "zzz")).toEqual({ ok: true, value: m });
  });
  it("removing from an empty manifest → ok, still empty", () => {
    expect(removeShipment(man(), "a")).toEqual({ ok: true, value: man() });
  });
  it("removing from a closed manifest is refused, even for an id on it", () => {
    const closed = man({ status: "closed", shipmentIds: ["a"], closedAt: AT });
    expect(removeShipment(closed, "a")).toEqual({ ok: false, error: expect.any(String) });
    expect(removeShipment(closed, "zzz").ok).toBe(false);
  });
  it("does not mutate a deep-frozen manifest", () => {
    const m = deepFreeze(man({ shipmentIds: ["a", "b"] }));
    const r = removeShipment(m, "a");
    expect(r.ok && r.value.shipmentIds).toEqual(["b"]);
    expect(m.shipmentIds).toEqual(["a", "b"]);
  });
});

describe("closeManifest edges", () => {
  it("refuses an empty manifest", () => {
    expect(closeManifest(man(), AT)).toEqual({ ok: false, error: expect.any(String) });
  });
  it("closes a one-shipment manifest and sets closedAt to the given ISO time; result passes the schema", () => {
    const r = closeManifest(man({ shipmentIds: ["s1"] }), AT);
    expect(r).toEqual({ ok: true, value: man({ shipmentIds: ["s1"], status: "closed", closedAt: AT }) });
    if (r.ok) {
      expect(new Date(r.value.closedAt!).toISOString()).toBe(AT);
      expect(ManifestSchema.safeParse(r.value).success).toBe(true);
    }
  });
  it("refuses a closing time that is not an ISO date-time; accepts a valid one", () => {
    const m = man({ shipmentIds: ["s1"] });
    for (const at of ["", "   ", "now", "2026-12-11", "11/12/2026 10:00", "2026-12-11T25:00:00Z"]) {
      expect(closeManifest(m, at)).toEqual({ ok: false, error: expect.any(String) });
    }
    for (const at of [AT, "2026-12-11T10:00:00Z", "2026-12-11T10:00:00+05:30"]) expect(closeManifest(m, at).ok).toBe(true);
  });
  it("closing twice is refused the second time", () => {
    const first = closeManifest(man({ shipmentIds: ["s1"] }), AT);
    expect(first.ok).toBe(true);
    if (first.ok) expect(closeManifest(first.value, "2026-12-12T10:00:00.000Z")).toEqual({ ok: false, error: expect.any(String) });
  });
  it("closed manifest then refuses add and remove", () => {
    const r = closeManifest(man({ shipmentIds: ["s1"] }), AT);
    if (!r.ok) throw new Error("expected ok");
    expect(addShipment(r.value, ship("packed", "s2"), []).ok).toBe(false);
    expect(removeShipment(r.value, "s1").ok).toBe(false);
  });
  it("emptied by remove then close is refused", () => {
    const r = removeShipment(man({ shipmentIds: ["s1"] }), "s1");
    if (!r.ok) throw new Error("expected ok");
    expect(closeManifest(r.value, AT).ok).toBe(false);
  });
  it("does not mutate a deep-frozen manifest", () => {
    const m = deepFreeze(man({ shipmentIds: ["s1"] }));
    expect(closeManifest(m, AT).ok).toBe(true);
    expect(m.status).toBe("open");
    expect(m.closedAt).toBeUndefined();
  });
});
