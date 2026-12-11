import { describe, expect, it } from "vitest";
import { nextNumber } from "../masters";
import { ARRIVAL_DOCUMENTS, ArrivalSchema, arrivalStatus, missingDocuments, type Arrival } from "./arrival";

const none = Object.fromEntries(ARRIVAL_DOCUMENTS.map((d) => [d.key, false])) as Arrival["documents"];
const arrival: Arrival = {
  id: "arr-1", createdAt: "t", updatedAt: "t", number: "ARR-0001", poId: "po-1", arrivedAt: "2026-12-11T09:00:00Z",
  vehicleNo: "MH04 AB 1234", carrier: "VRL", lrAwbNo: "LR-9", cartons: 4, documents: none,
};

describe("ArrivalSchema", () => {
  it("accepts a valid arrival and an optional bill of entry number and note", () => {
    expect(ArrivalSchema.safeParse(arrival).success).toBe(true);
    expect(ArrivalSchema.safeParse({ ...arrival, billOfEntryNo: "BE-1", note: "x" }).success).toBe(true);
  });
  it("needs at least one whole carton", () => {
    for (const cartons of [0, -1, 1.5]) expect(ArrivalSchema.safeParse({ ...arrival, cartons }).success).toBe(false);
  });
  it("needs vehicle, carrier and LR/AWB, not blank", () => {
    for (const k of ["vehicleNo", "carrier", "lrAwbNo"]) expect(ArrivalSchema.safeParse({ ...arrival, [k]: "  " }).success).toBe(false);
  });
  it("needs an ISO arrival time and a document flag for all seven documents", () => {
    expect(ArrivalSchema.safeParse({ ...arrival, arrivedAt: "yesterday" }).success).toBe(false);
    const { insurance: _i, ...six } = none;
    expect(ArrivalSchema.safeParse({ ...arrival, documents: six }).success).toBe(false);
  });
  it("numbers come from nextNumber", () => {
    expect(ArrivalSchema.shape.number.safeParse(nextNumber("ARR", ["ARR-000007"])).success).toBe(true);
  });
});

describe("arrivalStatus", () => {
  it("is arrived with no receipt, or a draft or other arrival's receipt", () => {
    expect(arrivalStatus(arrival, [])).toBe("arrived");
    expect(arrivalStatus(arrival, [{ arrivalId: "arr-1", status: "draft" }, { arrivalId: "arr-2", status: "posted" }, { status: "posted" }])).toBe("arrived");
  });
  it("is received once a posted receipt links it", () => {
    expect(arrivalStatus(arrival, [{ arrivalId: "arr-1", status: "posted" }])).toBe("received");
  });
});

describe("missingDocuments", () => {
  it("lists all seven in the fixed order when none are in hand", () => {
    expect(missingDocuments(arrival)).toEqual([
      "Commercial invoice", "Packing list", "Bill of lading / airway bill", "Certificate of origin",
      "Customs bill of entry", "Insurance certificate", "Inspection certificate",
    ]);
  });
  it("leaves out the ones in hand, and is empty when all are", () => {
    expect(missingDocuments({ documents: { ...none, packingList: true, insurance: true } })).toEqual([
      "Commercial invoice", "Bill of lading / airway bill", "Certificate of origin", "Customs bill of entry", "Inspection certificate",
    ]);
    const all = Object.fromEntries(ARRIVAL_DOCUMENTS.map((d) => [d.key, true])) as Arrival["documents"];
    expect(missingDocuments({ documents: all })).toEqual([]);
  });
});
