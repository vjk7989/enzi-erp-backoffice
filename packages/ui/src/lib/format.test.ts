import {
  formatDate,
  formatDateTime,
  formatINR,
  formatINRCompact,
  formatMoney,
  formatQty,
} from "./format";

describe("format", () => {
  it("formatINR uses Indian grouping and no decimals", () => {
    expect(formatINR(1112460)).toBe("₹11,12,460");
    expect(formatINR(374400)).toBe("₹3,74,400");
  });

  it("formatINR uses the real minus sign", () => {
    expect(formatINR(-37440)).toBe("−₹37,440");
  });

  it("formatINRCompact uses L and Cr", () => {
    expect(formatINRCompact(3860000)).toBe("₹38.6 L");
    expect(formatINRCompact(5600000)).toBe("₹56 L");
    expect(formatINRCompact(18400000)).toBe("₹1.84 Cr");
    expect(formatINRCompact(24000000)).toBe("₹2.40 Cr");
    expect(formatINRCompact(99999)).toBe("₹99,999");
  });

  it("formatQty groups and keeps the unit", () => {
    expect(formatQty(1080, "m")).toBe("1,080 m");
    expect(formatQty(-120, "m")).toBe("−120 m");
  });

  it("formatMoney uses the ISO code for foreign currency", () => {
    expect(formatMoney(186400, "SGD")).toBe("SGD 186,400");
    expect(formatMoney(1112460, "INR")).toBe("₹11,12,460");
  });

  it("formatDate and formatDateTime", () => {
    const d = new Date(2026, 3, 13, 9, 30);
    expect(formatDate(d)).toBe("13 Apr");
    expect(formatDateTime(d)).toBe("13 Apr 09:30");
  });
});
