// E19.4 edges: Cost sheet "Price" block - HSN missing or without a rate today, input refusals, recompute on input, no alert role, existing facts unchanged, the style MRP never written.
import { localToday } from "@enzi/domain/dates";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { styleRepo } from "../../stock/styles/data";
import { hsnRepo } from "../../stock/tax/data";
import { techPackRepo } from "./data";
import { TechPackDetail } from "./detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const fact = (label: string) => screen.queryByText(label, { selector: "dt" })?.nextElementSibling?.textContent ?? null;
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const longDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
};

async function open() {
  localStorage.setItem(SESSION_KEY, "usr-kabir");
  render((<TechPackDetail id="tp-pace-tee-v1" />) as ReactElement, { wrapper: AppProviders });
  await screen.findByRole("heading", { level: 1 });
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Cost sheet" }), { button: 0 });
  await screen.findByRole("table", { name: "Cost of materials per garment" });
}
const ready = () => waitFor(() => expect(fact("Suggested MRP")).toBe("₹1,199.00"));
const noMrp = () => {
  expect(fact("Suggested MRP")).toBeNull();
  expect(fact("Full cost")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
};

beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.scrollIntoView = vi.fn();
});
beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("Cost sheet Price block: layout and defaults (§4.3)", () => {
  it("inputs carry the R17 defaults and the block sits below the unchanged facts", async () => {
    await open();
    await ready();
    expect(screen.getByLabelText("Job work per garment (₹)")).toHaveValue(0);
    expect(screen.getByLabelText("Overhead %")).toHaveValue(10);
    expect(screen.getByLabelText("Landed cost %")).toHaveValue(0);
    expect(screen.getByLabelText("Target margin %")).toHaveValue(75);
    expect(screen.getByLabelText("Job work per garment (₹)").id).toBe("cs-jobwork");
    expect(screen.getByLabelText("Overhead %").id).toBe("cs-overhead");
    expect(screen.getByLabelText("Landed cost %").id).toBe("cs-landed");
    expect(screen.getByLabelText("Target margin %").id).toBe("cs-margin");
    // existing facts still there, and before the Price block
    const pctOfMrp = screen.getByText("% of MRP", { selector: "dt" });
    expect(fact("Gap to style cost")).not.toBeNull();
    const suggested = screen.getByText("Suggested MRP", { selector: "dt" });
    expect(pctOfMrp.compareDocumentPosition(suggested) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Cost sheet Price block: HSN problems (R20)", () => {
  it("HSN code missing from the tax master shows the sentence and no MRP", async () => {
    await hsnRepo.remove("hsn-6109");
    await open();
    await screen.findByText("Pace Tee has no HSN code, so GST cannot be worked out.");
    noMrp();
  });

  it("a blank (spaces only) HSN on the style reads as missing", async () => {
    await styleRepo.update("sty-pace-tee", { hsn: "   " });
    await open();
    await screen.findByText("Pace Tee has no HSN code, so GST cannot be worked out.");
    noMrp();
  });

  it("an HSN whose only rate starts in the future shows the ruleOn sentence and no MRP", async () => {
    const rec = await hsnRepo.get("hsn-6109");
    await hsnRepo.update("hsn-6109", { rates: [{ from: "2099-01-01", rule: rec!.rates[0].rule }] });
    await open();
    await screen.findByText(`HSN 6109 has no GST rate on ${longDate(localToday())}.`);
    noMrp();
  });
});

describe("Cost sheet Price block: inputs recompute and refuse (R18, R20)", () => {
  it("a blank job work is refused; typing 0 brings the 1,199 back", async () => {
    await open();
    await ready();
    type("Job work per garment (₹)", "");
    expect(screen.getByText("Enter job work in rupees, zero or more.")).toBeInTheDocument();
    noMrp();
    type("Job work per garment (₹)", "0");
    await ready();
    expect(screen.queryByText("Enter job work in rupees, zero or more.")).toBeNull();
  });

  it("overhead 101 is refused; overhead 100 is accepted", async () => {
    await open();
    await ready();
    type("Overhead %", "101");
    expect(screen.getByText("Enter overhead as a percent, 0 to 100.")).toBeInTheDocument();
    noMrp();
    type("Overhead %", "100");
    // base 253.56 + 253.56 = 507.12; net 2,028.48; × 1.05 = 2,129.90 → 2,199
    await waitFor(() => expect(fact("Full cost")).toBe("₹507.12"));
    expect(fact("Suggested MRP")).toBe("₹2,199.00");
  });

  it("landed 100 is taken on the base, with the default overhead alongside", async () => {
    await open();
    await ready();
    type("Landed cost %", "100");
    // base 253.56 + overhead 25.36 + landed 253.56 = 532.48; net 2,129.92; × 1.05 = 2,236.42 → 2,299
    await waitFor(() => expect(fact("Full cost")).toBe("₹532.48"));
    expect(fact("Suggested MRP")).toBe("₹2,299.00");
    expect(fact("GST in MRP")).toMatch(/^5% · /);
  });

  it("a high margin crosses the band and the block shows 18 %", async () => {
    await open();
    await ready();
    type("Landed cost %", "100");
    type("Target margin %", "90");
    // full 532.48; net 5,324.80; 5 % → 5,599 (past 2,500), 18 % → 6,283.26 → 6,299; net 5,338.14
    await waitFor(() => expect(fact("Suggested MRP")).toBe("₹6,299.00"));
    expect(fact("GST in MRP")).toBe("18% · ₹960.86");
    expect(fact("Margin at suggested MRP")).toBe("90%");
  });

  it("margin 0 gives the cost + GST price; margin 99.5 is refused", async () => {
    await open();
    await ready();
    type("Target margin %", "0");
    await waitFor(() => expect(fact("Suggested MRP")).toBe("₹299.00"));
    expect(fact("Margin at suggested MRP")).toBe("2.1%");
    type("Target margin %", "99.5");
    expect(screen.getByText("Enter a margin of 0 to 99 percent.")).toBeInTheDocument();
    noMrp();
  });
});

describe("Cost sheet Price block: a suggestion only (R21)", () => {
  it("changing inputs never writes the style, the tech pack or the tax master", async () => {
    const writes = [
      vi.spyOn(styleRepo, "update"),
      vi.spyOn(styleRepo, "create"),
      vi.spyOn(techPackRepo, "update"),
      vi.spyOn(hsnRepo, "update"),
    ];
    await open();
    await ready();
    type("Job work per garment (₹)", "6");
    await waitFor(() => expect(fact("Suggested MRP")).toBe("₹1,299.00"));
    type("Target margin %", "50");
    type("Overhead %", "20");
    for (const w of writes) expect(w).not.toHaveBeenCalled();
    expect((await styleRepo.get("sty-pace-tee"))!.mrp).toBe(2499);
  });
});
