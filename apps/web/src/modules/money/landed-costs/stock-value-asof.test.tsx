import { valuation, type ValuationInputs } from "./data";

const day = (at: string) => ({ skuId: "mat-x", state: "ready", ownerId: "co-in", qty: 1, at });
const journal = (date: string, debit: number) => ({ companyId: "co-in", date, lines: [{ account: "1300", debit, credit: 0 }] });
const inputs = {
  receipts: [],
  pos: [],
  materials: [],
  landedCosts: [],
  rates: [],
  styles: [],
  books: [{ companyId: "co-in", currency: "INR" }],
  movements: [day("2026-06-09T12:00:00"), day("2026-06-10T12:00:00")],
  journals: [journal("2026-06-09", 100), journal("2026-06-10", 50)],
} as unknown as ValuationInputs;

const at = (asOf: string) => {
  const v = valuation(inputs, "co-in", asOf);
  if (!v.ok) throw new Error(v.error);
  return v.patch;
};

describe("valuation as of a date", () => {
  it("leaves out later journals, and a future date equals the last day", () => {
    expect(at("2026-06-09").glMinor).toBe(100);
    expect(at("2026-06-10").glMinor).toBe(150);
    expect(at("2027-01-01")).toEqual(at("2026-06-10"));
  });
});
