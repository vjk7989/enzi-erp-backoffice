import { describe, expect, it } from "vitest";
import { nextNumber } from "../masters";
import { ARRIVAL_DOCUMENTS, ArrivalSchema, arrivalStatus, missingDocuments, type Arrival } from "./arrival";

type Docs = Arrival["documents"];
const docs = (v: boolean): Docs => Object.fromEntries(ARRIVAL_DOCUMENTS.map((d) => [d.key, v])) as Docs;
const base: Arrival = {
  id: "arr-1", createdAt: "t", updatedAt: "t", number: "ARR-0001", poId: "po-1", arrivedAt: "2026-12-11T09:00:00Z",
  vehicleNo: "MH04 AB 1234", carrier: "VRL", lrAwbNo: "LR-9", cartons: 4, documents: docs(false),
};
const ok = (o: Record<string, unknown>) => ArrivalSchema.safeParse({ ...base, ...o }).success;

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object") {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}

describe("ARRIVAL_DOCUMENTS", () => {
  it("has the seven 5.5 keys in order, with unique keys and labels", () => {
    expect(ARRIVAL_DOCUMENTS.map((d) => d.key)).toEqual([
      "commercialInvoice", "packingList", "transportDocument", "certificateOfOrigin", "billOfEntry", "insurance", "inspectionCertificate",
    ]);
    expect(new Set(ARRIVAL_DOCUMENTS.map((d) => d.label)).size).toBe(7);
    expect(ARRIVAL_DOCUMENTS.every((d) => d.label.trim().length > 0)).toBe(true);
  });
  it("matches the schema's document keys exactly", () => {
    expect(Object.keys(ArrivalSchema.shape.documents.shape).sort()).toEqual(ARRIVAL_DOCUMENTS.map((d) => d.key).sort());
  });
});

describe("ArrivalSchema edges", () => {
  it("cartons: 1 accepted; 0, negative, fractional, NaN, string refused", () => {
    expect(ok({ cartons: 1 })).toBe(true);
    expect(ok({ cartons: 10_000 })).toBe(true);
    for (const cartons of [0, -1, -0.5, 1.5, 0.999, Number.NaN, "4", null]) expect(ok({ cartons })).toBe(false);
  });
  it("cartons missing is refused", () => {
    const { cartons: _c, ...rest } = base;
    expect(ArrivalSchema.safeParse(rest).success).toBe(false);
  });

  it("arrivedAt: ISO date and date-time forms accepted", () => {
    for (const arrivedAt of ["2026-12-11", "2026-12-11T09:00:00Z", "2026-12-11T09:00:00.000Z", "2026-12-11T09:00:00+05:30"]) {
      expect(ok({ arrivedAt })).toBe(true);
    }
  });
  it("arrivedAt: non-ISO strings refused", () => {
    for (const arrivedAt of ["", "yesterday", "11/12/2026", "Dec 11 2026", "2026-13-01", "2026-12-11T25:00:00Z", "2026-12-11xyz", "26-12-11"]) {
      expect(ok({ arrivedAt })).toBe(false);
    }
  });
  it("arrivedAt: impossible calendar date 2026-02-30 is ACCEPTED (recorded; Date.parse rolls it to 2 Mar)", () => {
    // Recorded behaviour, not desired: the refine only checks Date.parse + a YYYY-MM-DD prefix.
    expect(ok({ arrivedAt: "2026-02-30" })).toBe(true);
    expect(ok({ arrivedAt: "2026-02-31T10:00:00Z" })).toBe(true);
  });
  it("arrivedAt: a non-string is refused", () => {
    expect(ok({ arrivedAt: Date.parse("2026-12-11") })).toBe(false);
    expect(ok({ arrivedAt: undefined })).toBe(false);
  });

  it("blank or whitespace vehicle/carrier/LR-AWB refused; empty string too", () => {
    for (const k of ["vehicleNo", "carrier", "lrAwbNo"]) {
      for (const v of ["", " ", "\t\n"]) expect(ok({ [k]: v })).toBe(false);
      expect(ok({ [k]: undefined })).toBe(false);
    }
  });
  it("a single non-blank character is enough for vehicle/carrier/LR-AWB", () => {
    for (const k of ["vehicleNo", "carrier", "lrAwbNo"]) expect(ok({ [k]: "X" })).toBe(true);
  });
  it("vehicle/carrier/LR-AWB are stored trimmed", () => {
    const r = ArrivalSchema.parse({ ...base, vehicleNo: "  MH04  ", carrier: " VRL ", lrAwbNo: " LR-9 " });
    expect([r.vehicleNo, r.carrier, r.lrAwbNo]).toEqual(["MH04", "VRL", "LR-9"]);
  });
  it("billOfEntryNo: optional, but blank refused when given", () => {
    expect(ok({ billOfEntryNo: undefined })).toBe(true);
    expect(ok({ billOfEntryNo: "BE-1" })).toBe(true);
    expect(ok({ billOfEntryNo: "" })).toBe(false);
    expect(ok({ billOfEntryNo: "   " })).toBe(false);
  });
  it("poId blank refused", () => {
    expect(ok({ poId: "" })).toBe(false);
  });
  it("note optional; empty note accepted; non-string refused", () => {
    expect(ok({ note: "" })).toBe(true);
    expect(ok({ note: 5 })).toBe(false);
  });

  it("documents: every key missing in turn is refused", () => {
    for (const d of ARRIVAL_DOCUMENTS) {
      const { [d.key]: _x, ...six } = docs(true);
      expect(ok({ documents: six })).toBe(false);
    }
  });
  it("documents: non-boolean values refused", () => {
    for (const v of ["yes", 1, 0, null, "true"]) expect(ok({ documents: { ...docs(true), packingList: v } })).toBe(false);
  });
  it("documents: an extra key is accepted and stripped (recorded)", () => {
    const r = ArrivalSchema.safeParse({ ...base, documents: { ...docs(true), customsPermit: true } });
    expect(r.success).toBe(true);
    if (r.success) expect(Object.keys(r.data.documents).sort()).toEqual(ARRIVAL_DOCUMENTS.map((d) => d.key).sort());
  });
  it("documents missing entirely or not an object is refused", () => {
    expect(ok({ documents: undefined })).toBe(false);
    expect(ok({ documents: [] })).toBe(false);
    expect(ok({ documents: true })).toBe(false);
  });

  it("number formats", () => {
    for (const number of ["ARR-0001", "ARR-000001", "ARR-1234567"]) expect(ok({ number })).toBe(true);
    for (const number of ["ARR-1", "ARR-123", "arr-0001", "ARR0001", "ARR-00a1", " ARR-0001", "ARR-0001 ", "XARR-0001", "ARR-", ""]) {
      expect(ok({ number })).toBe(false);
    }
  });
  it("nextNumber output is accepted on an empty list and after a large number", () => {
    expect(nextNumber("ARR", [])).toBe("ARR-000001");
    expect(ok({ number: nextNumber("ARR", []) })).toBe(true);
    expect(ok({ number: nextNumber("ARR", ["ARR-999999"]) })).toBe(true);
  });
  it("record fields are still required", () => {
    const { id: _i, ...noId } = base;
    expect(ArrivalSchema.safeParse(noId).success).toBe(false);
  });
});

describe("arrivalStatus edges", () => {
  const a = { id: "arr-1" };
  it("empty receipts → arrived", () => {
    expect(arrivalStatus(a, [])).toBe("arrived");
  });
  it("a draft receipt for this arrival → arrived", () => {
    expect(arrivalStatus(a, [{ arrivalId: "arr-1", status: "draft" }])).toBe("arrived");
  });
  it("a posted receipt for another arrival → arrived", () => {
    expect(arrivalStatus(a, [{ arrivalId: "arr-2", status: "posted" }])).toBe("arrived");
  });
  it("a posted receipt without arrivalId → arrived", () => {
    expect(arrivalStatus(a, [{ status: "posted" }])).toBe("arrived");
  });
  it("status match is exact (Posted / cancelled do not count)", () => {
    expect(arrivalStatus(a, [{ arrivalId: "arr-1", status: "Posted" }, { arrivalId: "arr-1", status: "cancelled" }])).toBe("arrived");
  });
  it("several receipts: one posted link among drafts and others → received, regardless of position", () => {
    const rs = [
      { arrivalId: "arr-1", status: "draft" },
      { arrivalId: "arr-2", status: "posted" },
      { status: "posted" },
      { arrivalId: "arr-1", status: "posted" },
    ];
    expect(arrivalStatus(a, rs)).toBe("received");
    expect(arrivalStatus(a, [...rs].reverse())).toBe("received");
  });
  it("does not mutate deep-frozen inputs", () => {
    const rs = deepFreeze([{ arrivalId: "arr-1", status: "posted" }]);
    expect(arrivalStatus(deepFreeze({ ...base }), rs)).toBe("received");
  });
});

describe("missingDocuments edges", () => {
  it("all present → empty", () => {
    expect(missingDocuments({ documents: docs(true) })).toEqual([]);
  });
  it("none present → all seven labels in list order", () => {
    expect(missingDocuments({ documents: docs(false) })).toEqual(ARRIVAL_DOCUMENTS.map((d) => d.label));
  });
  it("order is the fixed list order, not the object's key order", () => {
    const reversed = Object.fromEntries([...ARRIVAL_DOCUMENTS].reverse().map((d) => [d.key, false])) as Docs;
    expect(missingDocuments({ documents: reversed })).toEqual(ARRIVAL_DOCUMENTS.map((d) => d.label));
  });
  it("a single missing document yields just its label, for each position", () => {
    for (const d of ARRIVAL_DOCUMENTS) {
      expect(missingDocuments({ documents: { ...docs(true), [d.key]: false } })).toEqual([d.label]);
    }
  });
  it("first and last missing keep order", () => {
    const r = missingDocuments({ documents: { ...docs(true), commercialInvoice: false, inspectionCertificate: false } });
    expect(r).toEqual([ARRIVAL_DOCUMENTS[0].label, ARRIVAL_DOCUMENTS[6].label]);
  });
  it("does not mutate a deep-frozen arrival and returns a fresh array", () => {
    const a = deepFreeze({ ...base, documents: docs(false) });
    const r1 = missingDocuments(a);
    r1.push("x");
    expect(missingDocuments(a)).toHaveLength(7);
  });
});
