// S-G.5 edges: counting a receipt line in another unit (m / kg / roll) and converting it to the PO line's unit.
import { configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { claimTotals, shortQty } from "@enzi/domain/procurement/receipt";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { materialRepo } from "../materials/data";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  search = "";
});

// Seed: po-in-000213 twill 500 m, 3% (max 515 m), mat-twl-sage 60 m/roll, no m/kg.
// po-in-000212 jersey 1,200 m with 1,080 in, 5% (120 m left, up to 180 m), 4.6 m/kg, no roll.
// po-sg-000003 merino 400 kg, 5% (max 420 kg), 4.2 m/kg.
const TWILL = "po-in-000213";
const JERSEY = "po-in-000212";
const MERINO = "po-sg-000003";

const open = async (poId: string, user?: string) => {
  search = `po=${poId}`;
  renderAs(<ReceiptForm />, user);
  const input = await screen.findByLabelText("Quantity received, line 1");
  // The form shows before the masters load; wait for the supplier name so "no select" is a real answer.
  await screen.findByRole("heading", { name: /^Record what arrived from (?!the supplier)/ });
  return input;
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const countIn = async (line: number, unit: string) => {
  fireEvent.click(await screen.findByLabelText(`Counted in, line ${line}`));
  fireEvent.click(await screen.findByRole("option", { name: unit }));
};
const unitOptions = async (line: number) => {
  fireEvent.click(await screen.findByLabelText(`Counted in, line ${line}`));
  const opts = (await screen.findAllByRole("option")).map((o) => o.textContent);
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  return opts;
};
/** The "= N unit" readout under a field: Received sits beside the select; Shipped and Damaged under their input. */
const readoutOf = (label: string) => {
  const box = label.startsWith("Quantity received")
    ? screen.getByLabelText(label.replace("Quantity received", "Counted in")).parentElement!
    : screen.getByLabelText(label).parentElement!;
  return Array.from(box.querySelectorAll("span")).find((e) => /^= /.test(e.textContent ?? ""))?.textContent ?? null;
};
const readout = (line = 1) => readoutOf(`Quantity received, line ${line}`);
const postIt = () => fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
/** The receipt this form just saved: the id is in the URL it navigated to. */
const saved = async () => {
  await waitFor(() => expect(push).toHaveBeenCalled());
  const id = new URL(String(push.mock.calls[0][0]), "http://x").searchParams.get("id")!;
  return (await receiptRepo.get(id))!;
};
const postedOk = async (poId: string) => {
  const r = await saved();
  expect([r.poId, r.status]).toEqual([poId, "posted"]);
  return r;
};
const receivedOn = async (poId: string) => (await poRepo.get(poId))!.lines.map((l) => l.receivedQty);
const refused = async (poId: string, message: RegExp) => {
  const before = await receivedOn(poId);
  expect(await screen.findByText(message)).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
  expect(await receivedOn(poId)).toEqual(before);
};

describe("which units a line offers", () => {
  it("a roll-only material offers m then roll, no kg", async () => {
    await open(TWILL);
    expect(await unitOptions(1)).toEqual(["m", "roll"]);
  });

  it("a kilo-only material on a metre order offers m then kg, no roll", async () => {
    await open(JERSEY);
    expect(await unitOptions(1)).toEqual(["m", "kg"]);
  });

  it("a kilo order offers kg then m", async () => {
    await open(MERINO);
    expect(await unitOptions(1)).toEqual(["kg", "m"]);
  });

  it("a material with both factors offers all three units, the order's own first", async () => {
    await materialRepo.update("mat-twl-sage", { mPerKg: 3 });
    await open(TWILL);
    expect(await unitOptions(1)).toEqual(["m", "kg", "roll"]);
  });

  it("a metre trim with no conversion factor gets no select (and the pcs line beside it none either)", async () => {
    await open("po-in-000215"); // drawcord pcs + elastic m, neither converts
    await waitFor(() => expect(screen.queryByText("Unknown material")).not.toBeInTheDocument());
    expect(screen.getByLabelText("Quantity received, line 2")).toBeInTheDocument();
    expect(screen.queryByLabelText("Counted in, line 1")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Counted in, line 2")).not.toBeInTheDocument();
  });

  it("a line whose material is not in the masters gets no select", async () => {
    const po = (await poRepo.get(TWILL))!;
    await poRepo.update(TWILL, { lines: po.lines.map((l) => ({ ...l, materialId: "mat-gone" })) });
    await open(TWILL);
    expect(screen.queryByLabelText("Counted in, line 1")).not.toBeInTheDocument();
  });

  it("starts on the order's unit, with no '= …' readout on any field", async () => {
    await open(TWILL);
    expect(await screen.findByLabelText("Counted in, line 1")).toHaveTextContent("m");
    expect(screen.queryByText(/^= /)).not.toBeInTheDocument();
  });
});

describe("switching the unit carries what is typed", () => {
  it("the prefill of 500 m becomes 8.33 roll in Received and Shipped, damaged stays 0", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    expect(screen.getByLabelText("Quantity received, line 1")).toHaveValue("8.33");
    expect(screen.getByLabelText("Shipped per dispatch note, line 1")).toHaveValue("8.33");
    expect(screen.getByLabelText("Damaged, line 1")).toHaveValue("0");
    expect(readout()).toBe("= 500 m");
    expect(readoutOf("Shipped per dispatch note, line 1")).toBe("= 500 m");
  });

  it("typed 240 m then switched to roll reads 4 roll; back to m reads 240 and hides the readouts", async () => {
    await open(TWILL);
    type("Quantity received, line 1", "240");
    type("Shipped per dispatch note, line 1", "240");
    type("Damaged, line 1", "60");
    await countIn(1, "roll");
    expect(screen.getByLabelText("Quantity received, line 1")).toHaveValue("4");
    expect(screen.getByLabelText("Damaged, line 1")).toHaveValue("1");
    expect(readoutOf("Damaged, line 1")).toBe("= 60 m");
    await countIn(1, "m");
    expect(screen.getByLabelText("Quantity received, line 1")).toHaveValue("240");
    expect(screen.queryByText(/^= /)).not.toBeInTheDocument();
    postIt();
    expect((await postedOk(TWILL)).lines[0]).toMatchObject({ qty: 240, shippedQty: 240, damagedQty: 60 });
  });

  it("text that is not a number is carried as typed, not turned into NaN", async () => {
    await open(TWILL);
    type("Quantity received, line 1", "abc");
    type("Shipped per dispatch note, line 1", "");
    await countIn(1, "roll");
    expect(screen.getByLabelText("Quantity received, line 1")).toHaveValue("abc");
    expect(screen.getByLabelText("Shipped per dispatch note, line 1")).toHaveValue("");
    expect(document.body.textContent).not.toMatch(/NaN|undefined/);
  });

  it("switching with nothing typed keeps the exact prefill: posts 500 m, not 8.33 × 60 = 499.8 m, and the order is fully received", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    postIt();
    const r = await postedOk(TWILL);
    expect(r.lines[0]).toMatchObject({ qty: 500, shippedQty: 500 });
    expect(shortQty(r.lines[0])).toBe(0);
    expect((await poRepo.get(TWILL))!.status).toBe("received");
  });
});

describe("conversion of what was counted", () => {
  it("4 rolls at 60 m per roll shows '= 240 m' under Received", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    expect(readout()).toBe("= 240 m");
  });

  it("kilos counted on a metre order convert by metres per kilo", async () => {
    await open(JERSEY);
    await countIn(1, "kg");
    type("Quantity received, line 1", "25");
    expect(readout()).toBe("= 115 m"); // 25 × 4.6
  });

  it("metres counted on a kilo order convert back to kilos (2 decimals)", async () => {
    await open(MERINO);
    await countIn(1, "m");
    type("Quantity received, line 1", "100");
    expect(readout()).toBe("= 23.81 kg"); // 100 / 4.2 = 23.8095…
  });

  it("kilos to rolls goes through metres when the material has both factors", async () => {
    await materialRepo.update("mat-twl-sage", { mPerKg: 3 });
    const po = (await poRepo.get(TWILL))!;
    await poRepo.update(TWILL, { lines: po.lines.map((l) => ({ ...l, uom: "roll", qty: 10 })) });
    await open(TWILL);
    await countIn(1, "kg");
    type("Quantity received, line 1", "40");
    type("Shipped per dispatch note, line 1", "40");
    expect(readout()).toBe("= 2 roll"); // 40 kg × 3 = 120 m = 2 rolls
    postIt();
    expect((await postedOk(TWILL)).lines[0]).toMatchObject({ qty: 2, shippedQty: 2, uom: "roll" });
  });

  it("rounds half away from zero at .005 (26.0125 kg × 4.6 = 119.6575 m → 119.66 m)", async () => {
    await open(JERSEY);
    await countIn(1, "kg");
    type("Quantity received, line 1", "26.0125");
    type("Shipped per dispatch note, line 1", "26.0125");
    expect(readout()).toBe("= 119.66 m");
    postIt();
    expect((await postedOk(JERSEY)).lines[0]).toMatchObject({ qty: 119.66, shippedQty: 119.66 });
  });

  it("a decimal roll count converts (2.5 rolls = 150 m)", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "2.5");
    type("Shipped per dispatch note, line 1", "2.5");
    expect(readout()).toBe("= 150 m");
    postIt();
    expect((await postedOk(TWILL)).lines[0].qty).toBe(150);
  });
});

describe("bad entries in another unit", () => {
  it("blank shows no Received readout and is refused", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "");
    expect(readout()).toBeNull();
    expect(document.body.textContent).not.toMatch(/NaN|undefined/);
    postIt();
    await refused(TWILL, /Enter a quantity of zero or more\./);
  });

  it("text and a comma decimal are refused, with no 'NaN' on screen", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    for (const v of ["abc", "4,5"]) {
      type("Quantity received, line 1", v);
      expect(readout()).toBeNull();
      expect(document.body.textContent).not.toMatch(/NaN|undefined/);
    }
    postIt();
    await refused(TWILL, /Enter a quantity of zero or more\./);
  });

  it("a negative roll count is refused", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "-1");
    postIt();
    await refused(TWILL, /Enter a quantity of zero or more\./);
  });

  it("zero rolls on the only line is refused as nothing received", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "0");
    type("Shipped per dispatch note, line 1", "0");
    postIt();
    await refused(TWILL, /Enter a quantity on at least one line\./);
  });

  it("a huge roll count is refused by the tolerance, not saved", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "1000000000");
    expect(readout()).toBe("= 60,000,000,000 m");
    postIt();
    await refused(TWILL, /more than the 515 m this line can still take/);
  });

  it("an overflowing number (1e400 rolls = Infinity) is refused as not a quantity", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "1e400");
    expect(readout()).toBeNull();
    postIt();
    await refused(TWILL, /Enter a quantity of zero or more\./);
  });

  it("a negative shipped or damaged roll count is refused", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    type("Damaged, line 1", "-1");
    postIt();
    await refused(TWILL, /Shipped and damaged pieces must be zero or more\./);
  });
});

describe("tolerance after conversion", () => {
  it("exactly at the limit: 8.583333 rolls = 515 m is accepted", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "8.583333");
    type("Shipped per dispatch note, line 1", "8.583333");
    expect(readout()).toBe("= 515 m");
    postIt();
    expect((await postedOk(TWILL)).lines[0].qty).toBe(515);
  });

  it("just over the limit: 8.59 rolls = 515.4 m is refused", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "8.59");
    postIt();
    await refused(TWILL, /more than the 515 m this line can still take/);
  });

  it("one roll over the 8 that fit (9 rolls = 540 m) is refused", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "9");
    postIt();
    await refused(TWILL, /more than the 515 m this line can still take/);
  });

  it("exactly at a kilo limit counted in metres: 1,764 m = 420 kg is accepted", async () => {
    await open(MERINO);
    await countIn(1, "m");
    type("Quantity received, line 1", "1764");
    type("Shipped per dispatch note, line 1", "1764");
    expect(readout()).toBe("= 420 kg");
    postIt();
    expect((await postedOk(MERINO)).lines[0].qty).toBe(420);
  });

  it("one kilo's worth over (1,768.2 m = 421 kg) is refused, the message in kilos", async () => {
    await open(MERINO);
    await countIn(1, "m");
    type("Quantity received, line 1", "1768.2");
    postIt();
    await refused(MERINO, /more than the 420 kg this line can still take/);
  });

  it("respects what was already received: 40 kg (184 m) is over the 180 m left on PO-212", async () => {
    await open(JERSEY);
    await countIn(1, "kg");
    type("Quantity received, line 1", "40");
    postIt();
    await refused(JERSEY, /more than the 180 m this line can still take/);
  });

  it("under-receipt: 4 rolls of 500 m posts 240 m and leaves the order partly received", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    type("Shipped per dispatch note, line 1", "4");
    postIt();
    expect((await postedOk(TWILL)).lines[0].qty).toBe(240);
    const po = (await poRepo.get(TWILL))!;
    expect(po.lines[0].receivedQty).toBe(240);
    expect(po.status).toBe("partly-received");
  });
});

describe("shipped and damaged use the counted-in unit", () => {
  it("received 4 rolls against shipped 4 rolls is no shortfall; Shipped shows its own '= 240 m'", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    type("Shipped per dispatch note, line 1", "4");
    expect(readoutOf("Shipped per dispatch note, line 1")).toBe("= 240 m");
    postIt();
    const r = await postedOk(TWILL);
    expect(shortQty(r.lines[0])).toBe(0);
    expect(claimTotals(r)).toEqual({ short: 0, damaged: 0 });
  });

  it("shipped 5 rolls, received 4 rolls, damaged 0.5 roll: 30 m short and 30 m damaged, in metres", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    type("Shipped per dispatch note, line 1", "5");
    type("Damaged, line 1", "0.5");
    expect(readoutOf("Damaged, line 1")).toBe("= 30 m");
    postIt();
    const r = await postedOk(TWILL);
    expect(r.lines[0]).toMatchObject({ qty: 240, shippedQty: 300, damagedQty: 30, uom: "m" });
    expect(claimTotals(r)).toEqual({ short: 30, damaged: 30 });
  });

  it("the untouched shipped prefill is converted on the switch, so 4 rolls received posts no false 29,760 m shortfall", async () => {
    await open(TWILL); // shipped prefilled "500" (metres)
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    expect(screen.getByLabelText("Shipped per dispatch note, line 1")).toHaveValue("8.33");
    postIt();
    const r = await postedOk(TWILL);
    expect(r.lines[0].shippedQty).toBe(500); // the untouched prefill stays exact
    expect(shortQty(r.lines[0])).toBe(260);
  });

  it("damaged above what the line allows is refused (10 rolls = 600 m, 515 m allowed)", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    type("Shipped per dispatch note, line 1", "14");
    type("Damaged, line 1", "10");
    postIt();
    await refused(TWILL, /^Damaged can't be more than the 515 m this line allows\.$/);
  });

  it("damaged equal to received is allowed (4 rolls damaged of 4 received)", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    type("Shipped per dispatch note, line 1", "8");
    type("Damaged, line 1", "4");
    postIt();
    expect((await postedOk(TWILL)).lines[0]).toMatchObject({ qty: 240, damagedQty: 240 });
  });

  it("each line keeps its own unit: switching line 1 to rolls leaves line 2 in metres and its numbers untouched", async () => {
    const po = (await poRepo.get(TWILL))!;
    await poRepo.update(TWILL, { lines: [...po.lines, { ...po.lines[0], id: `${po.lines[0].id}-b`, materialId: "mat-jer-sage", qty: 100 }] });
    await open(TWILL);
    type("Quantity received, line 2", "50");
    type("Shipped per dispatch note, line 2", "50");
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    type("Shipped per dispatch note, line 1", "4");
    expect(screen.getByLabelText("Counted in, line 2")).toHaveTextContent("m");
    expect(screen.getByLabelText("Quantity received, line 2")).toHaveValue("50");
    expect(readout(2)).toBeNull();
    postIt();
    const r = await postedOk(TWILL);
    expect(r.lines.map((l) => [l.qty, l.shippedQty, l.uom])).toEqual([
      [240, 240, "m"],
      [50, 50, "m"],
    ]);
  });
});

describe("the saved receipt and the GRN view are in the order's unit", () => {
  it("a draft saved in rolls is stored in metres", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    type("Shipped per dispatch note, line 1", "4");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    const r = await saved();
    expect(r.status).toBe("draft");
    expect(r.lines[0]).toMatchObject({ qty: 240, shippedQty: 240, uom: "m" });
    expect((await poRepo.get(TWILL))!.lines[0].receivedQty).toBe(0);
  });

  it("the GRN shows metres and the short / damaged in metres, never rolls", async () => {
    await open(TWILL);
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    type("Shipped per dispatch note, line 1", "5");
    type("Damaged, line 1", "0.5");
    postIt();
    const r = await postedOk(TWILL);
    document.body.innerHTML = "";
    renderAs(<ReceiptDetail id={r.id} />);
    expect(await screen.findByText("30 m short · 30 m damaged")).toBeInTheDocument();
    expect(screen.getAllByText("240 m").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/\broll\b|NaN|undefined/);
  });
});

describe("who can record a receipt", () => {
  it.each([
    ["warehouse", "usr-rajesh"],
    ["sourcing", "usr-aditi"],
  ])("%s gets the counted-in select and posts in the order's unit", async (_role, user) => {
    await open(TWILL, user);
    await countIn(1, "roll");
    type("Quantity received, line 1", "4");
    type("Shipped per dispatch note, line 1", "4");
    postIt();
    expect((await postedOk(TWILL)).lines[0].qty).toBe(240);
  });

  it.each([
    ["store", "usr-priya"],
    ["finance", "usr-farah"],
    ["auditor", "usr-anil"],
    ["qc", "usr-meera"],
  ])("%s sees the read-only notice and no unit select", async (_role, user) => {
    search = `po=${TWILL}`;
    renderAs(<ReceiptForm />, user);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Counted in, line 1")).not.toBeInTheDocument();
  });
});
