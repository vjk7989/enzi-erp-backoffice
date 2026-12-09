import {
  formatDate,
  formatDateTime,
  formatINR,
  formatINRCompact,
  formatMoney,
  formatQty,
} from "./format";

const MINUS = "−";

// process is typed loosely: @types/node is not a dependency of @enzi/ui.
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

function withTZ(tz: string, fn: () => void) {
  const prev = env.TZ;
  env.TZ = tz;
  try {
    fn();
  } finally {
    if (prev === undefined) delete env.TZ;
    else env.TZ = prev;
  }
}

describe("formatINR (spec 2.3)", () => {
  it("uses Indian grouping: ₹11,12,460", () => {
    expect(formatINR(1112460)).toBe("₹11,12,460");
    expect(formatINR(374400)).toBe("₹3,74,400");
    expect(formatINR(18400000)).toBe("₹1,84,00,000");
  });

  it("formats zero as ₹0", () => {
    expect(formatINR(0)).toBe("₹0");
  });

  it("negative zero is plain ₹0", () => {
    expect(formatINR(-0)).toBe("₹0");
  });

  it("uses the real minus sign U+2212, not a hyphen", () => {
    const out = formatINR(-37440);
    expect(out).toBe(`${MINUS}₹37,440`);
    expect(out).not.toContain("-");
  });

  it("rounds paise away: no decimals", () => {
    expect(formatINR(1112460.4)).toBe("₹11,12,460");
    expect(formatINR(1112460.5)).toBe("₹11,12,461");
    expect(formatINR(0.49)).toBe("₹0");
  });

  it("a small negative that rounds to zero does not show a minus sign", () => {
    expect(formatINR(-0.4)).toBe("₹0");
  });

  it("values below 1,000 have no separator", () => {
    expect(formatINR(999)).toBe("₹999");
    expect(formatINR(1000)).toBe("₹1,000");
  });
});

describe("formatINRCompact (spec 2.3)", () => {
  it("spec examples: ₹38.6 L, ₹56 L, ₹1.84 Cr, ₹2.40 Cr", () => {
    expect(formatINRCompact(3860000)).toBe("₹38.6 L");
    expect(formatINRCompact(5600000)).toBe("₹56 L");
    expect(formatINRCompact(18400000)).toBe("₹1.84 Cr");
    expect(formatINRCompact(24000000)).toBe("₹2.40 Cr");
  });

  it("below 1 L shows the full figure", () => {
    expect(formatINRCompact(99999)).toBe("₹99,999");
    expect(formatINRCompact(0)).toBe("₹0");
  });

  it("exactly 1 L is ₹1 L (no trailing zero)", () => {
    expect(formatINRCompact(100000)).toBe("₹1 L");
  });

  it("L has at most one decimal and no trailing zero", () => {
    expect(formatINRCompact(150000)).toBe("₹1.5 L");
    expect(formatINRCompact(104999)).toBe("₹1 L");
    expect(formatINRCompact(3863000)).toBe("₹38.6 L");
  });

  it("just below 1 Cr does not print ₹100 L", () => {
    // 99,99,999 rounds to 100.0 L at one decimal; from ₹1,00,00,000 the unit is Cr.
    expect(formatINRCompact(9999999)).not.toBe("₹100 L");
    expect(formatINRCompact(9950000)).not.toBe("₹100 L");
  });

  it("just below 1 L does not print ₹1,00,000 in full", () => {
    // 99,999.6 rounds to ₹1,00,000; from ₹1,00,000 the spec uses L.
    expect(formatINRCompact(99999.6)).not.toBe("₹1,00,000");
  });

  it("exactly 1 Cr is ₹1.00 Cr (exactly two decimals)", () => {
    expect(formatINRCompact(10000000)).toBe("₹1.00 Cr");
  });

  it("very large values stay in Cr", () => {
    expect(formatINRCompact(1234500000)).toBe("₹123.45 Cr");
  });

  it("negatives use the real minus sign in front", () => {
    expect(formatINRCompact(-3860000)).toBe(`${MINUS}₹38.6 L`);
    expect(formatINRCompact(-18400000)).toBe(`${MINUS}₹1.84 Cr`);
    expect(formatINRCompact(-500)).toBe(`${MINUS}₹500`);
  });

  it("keeps a space before the unit", () => {
    expect(formatINRCompact(3860000)).toMatch(/\d L$/);
    expect(formatINRCompact(18400000)).toMatch(/\d Cr$/);
  });
});

describe("formatMoney", () => {
  it("foreign currencies use ISO code and Western grouping", () => {
    expect(formatMoney(186400, "SGD")).toBe("SGD 186,400");
    expect(formatMoney(186400, "USD")).toBe("USD 186,400");
    expect(formatMoney(1234567, "EUR")).toBe("EUR 1,234,567");
  });

  it("INR delegates to Indian grouping", () => {
    expect(formatMoney(1112460, "INR")).toBe("₹11,12,460");
  });

  it("unknown currency code does not throw and keeps the code", () => {
    expect(() => formatMoney(100, "XYZ")).not.toThrow();
    expect(formatMoney(100, "XYZ")).toBe("XYZ 100");
  });

  it("zero and negatives", () => {
    expect(formatMoney(0, "USD")).toBe("USD 0");
    expect(formatMoney(-120, "USD")).toBe(`${MINUS}USD 120`);
    expect(formatMoney(-120, "INR")).toBe(`${MINUS}₹120`);
  });
});

describe("formatQty", () => {
  it.each([
    [1080, "m", "1,080 m"],
    [12.5, "kg", "12.5 kg"],
    [3, "roll", "3 roll"],
    [1152, "pcs", "1,152 pcs"],
  ])("formatQty(%s, %s) → %s", (q, u, out) => {
    expect(formatQty(q, u)).toBe(out);
  });

  it("zero", () => {
    expect(formatQty(0, "m")).toBe("0 m");
  });

  it("decimals: at most two", () => {
    expect(formatQty(1.234, "kg")).toBe("1.23 kg");
    expect(formatQty(1.5, "m")).toBe("1.5 m");
  });

  it("negative uses the real minus sign: −120 m", () => {
    expect(formatQty(-120, "m")).toBe(`${MINUS}120 m`);
  });
});

describe("formatDate / formatDateTime", () => {
  it("13 Apr and 13 Apr 09:30 (local time)", () => {
    const d = new Date(2026, 3, 13, 9, 30);
    expect(formatDate(d)).toBe("13 Apr");
    expect(formatDateTime(d)).toBe("13 Apr 09:30");
  });

  it("midnight is 00:00, last minute is 23:59", () => {
    expect(formatDateTime(new Date(2026, 3, 13, 0, 0))).toBe("13 Apr 00:00");
    expect(formatDateTime(new Date(2026, 3, 13, 23, 59))).toBe("13 Apr 23:59");
  });

  it("year boundary", () => {
    expect(formatDateTime(new Date(2026, 11, 31, 23, 59))).toBe("31 Dec 23:59");
    expect(formatDateTime(new Date(2027, 0, 1, 0, 0))).toBe("1 Jan 00:00");
  });

  it("accepts a timestamp number and an ISO string", () => {
    const d = new Date(2026, 3, 13, 9, 30);
    expect(formatDateTime(d.getTime())).toBe("13 Apr 09:30");
    expect(formatDateTime(d.toISOString())).toBe("13 Apr 09:30");
  });

  it("UTC instant shown in Asia/Kolkata crosses midnight", () => {
    withTZ("Asia/Kolkata", () => {
      expect(formatDateTime("2026-04-13T04:00:00Z")).toBe("13 Apr 09:30");
      expect(formatDateTime("2026-04-12T19:00:00Z")).toBe("13 Apr 00:30");
    });
    withTZ("UTC", () => {
      expect(formatDateTime("2026-04-12T19:00:00Z")).toBe("12 Apr 19:00");
    });
  });

  it("a date-only string is the same calendar day in a timezone west of UTC", () => {
    withTZ("America/New_York", () => {
      expect(formatDate("2026-04-13")).toBe("13 Apr");
    });
  });

  it("an invalid date does not print NaN or undefined", () => {
    let out = "";
    try {
      out = formatDate("not a date");
    } catch {
      return; // throwing is an acceptable rejection
    }
    expect(out).not.toMatch(/NaN|undefined/);
  });

  it("an invalid date-time does not print NaN or undefined", () => {
    let out = "";
    try {
      out = formatDateTime(Number.NaN);
    } catch {
      return;
    }
    expect(out).not.toMatch(/NaN|undefined/);
  });
});
