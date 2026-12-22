// E7.4 edge cases: split, each R5 refusal under its field with nothing written, ledger refusal on screen,
// numbering without a gap, read-only users, trimmed codes, blank rows and the page kit only.
import { ValidationError } from "@enzi/domain";
import { onHand } from "@enzi/domain/stock/ledger";
import { toast } from "@enzi/ui";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../ledger/data";
import { ConversionDetail } from "./conversion-detail";
import { ConversionForm } from "./conversion-form";
import { ConversionsList } from "./conversions-list";
import { conversionRepo, postConversion, type ConversionDraft } from "./data";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: { success: vi.fn(), error: vi.fn() } }));

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };
const BONE_ID = "sku-pace-tee-bone-m";
const EMBER_ID = "sku-pace-tee-ember-m";
const CHARCOAL_ID = "sku-pace-tee-charcoal-m";
const BONE = "ENZ-SS27-PACE-TEE-BONE-M";
const EMBER = "ENZ-SS27-PACE-TEE-EMBER-M";
const BONE_L = "Pace Tee · Bone · M";
const EMBER_L = "Pace Tee · Ember · M";

const draft = (over: Partial<ConversionDraft> = {}): ConversionDraft => ({
  locationId: "loc-bhiwandi",
  from: { skuId: BONE_ID, qty: 2 },
  outputs: [{ skuId: EMBER_ID, qty: 2 }],
  extraCost: 50,
  note: "",
  by: "Farah Khan",
  ...over,
});
const movements = async () => (await ledgerRepo.list(ALL)).items;
const records = async () => (await conversionRepo.list(ALL)).items;
const ready = async (skuId: string) => onHand(await movements(), { skuId, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in" });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const post = () => fireEvent.click(screen.getByRole("button", { name: "Post conversion" }));

/** Opens the form as finance; picks Bhiwandi unless told not to, then types what is given. */
async function open(v: { place?: boolean; from?: string; qty?: string; rows?: [string, string][]; extra?: string } = {}) {
  renderAs(<ConversionForm />, "usr-farah");
  if (v.place !== false) {
    fireEvent.click(screen.getByRole("combobox", { name: "Place" }));
    fireEvent.click(await screen.findByRole("option", { name: "Bhiwandi warehouse" }));
  }
  if (v.from !== undefined) type("From item code", v.from);
  if (v.qty !== undefined) type("Quantity", v.qty);
  (v.rows ?? []).forEach(([code, qty], i) => {
    if (i > 0) fireEvent.click(screen.getByRole("button", { name: "Add an item to make" }));
    type(`Item code ${i + 1}`, code);
    type(`Quantity ${i + 1}`, qty);
  });
  if (v.extra !== undefined) type("Extra cost (₹)", v.extra);
}

/** Posts, waits for the sentence under the given control, and checks nothing was written. */
async function refused(sentence: string, errorId: string) {
  const before = (await movements()).length;
  post();
  const hits = await screen.findAllByText(sentence);
  expect(hits.map((h) => h.id)).toContain(errorId);
  expect(await records()).toEqual([]);
  expect((await movements()).length).toBe(before);
  expect(toast.success).not.toHaveBeenCalled();
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  vi.clearAllMocks();
});

describe("E7.4 split (AC2)", () => {
  it("a split of 2 items posts, and the detail shows kind Split, the input out and both outputs in", async () => {
    const bone = await ready(BONE_ID);
    await open({ from: BONE, qty: "2", rows: [[EMBER, "1"], [CHARCOAL_ID, "1"]], extra: "30" });
    post();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Conversion CNV-000001 posted."));
    const [rec] = await records();
    expect(rec!.outputs).toEqual([
      { skuId: EMBER_ID, qty: 1 },
      { skuId: CHARCOAL_ID, qty: 1 },
    ]);
    expect(push).toHaveBeenCalledWith(`/stock/conversions/view?id=${encodeURIComponent(rec!.id)}`);
    expect(await ready(BONE_ID)).toBe(bone - 2);

    renderAs(<ConversionDetail id={rec!.id} />, "usr-farah");
    const table = await screen.findByRole("table", { name: "Stock moved" });
    await waitFor(() => expect(within(table).getByText("Pace Tee · Charcoal · M")).toBeInTheDocument());
    expect(screen.getByText("Split")).toBeInTheDocument();
    const rowOf = (label: string) => within(table).getAllByText(label).map((c) => c.closest("tr")!);
    expect(rowOf(EMBER_L).map((r) => within(r).getByText(/^[+-]\d+$/).textContent)).toEqual(["+1"]);
    expect(rowOf("Pace Tee · Charcoal · M").map((r) => within(r).getByText(/^[+-]\d+$/).textContent)).toEqual(["+1"]);
    const out = rowOf(BONE_L).reduce((s, r) => s + Number(within(r).getByText(/^[+-]\d+$/).textContent), 0);
    expect(out).toBe(-2);
  });

  it("the list reads Convert for one output and Split for two", async () => {
    await postConversion(draft());
    await postConversion(draft({ from: { skuId: BONE_ID, qty: 2 }, outputs: [{ skuId: EMBER_ID, qty: 1 }, { skuId: CHARCOAL_ID, qty: 1 }] }));
    renderAs(<ConversionsList />, "usr-farah");
    const one = (await screen.findByRole("link", { name: "CNV-000001" })).closest("tr")!;
    const two = screen.getByRole("link", { name: "CNV-000002" }).closest("tr")!;
    expect(within(one).getByText("Convert")).toBeInTheDocument();
    expect(within(two).getByText("Split")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New conversion" })).toHaveAttribute("href", "/stock/conversions/new");
  });

  it("a 6-output draft is refused by the post itself and writes nothing", async () => {
    const outs = ["ember-m", "charcoal-m", "ember-s", "charcoal-s", "ember-l", "charcoal-l"].map((s) => ({ skuId: `sku-pace-tee-${s}`, qty: 1 }));
    const before = (await movements()).length;
    const err = await postConversion(draft({ outputs: outs })).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ValidationError);
    expect(Object.values((err as ValidationError).fieldErrors).flat()).toContain("Split into at most 5 items.");
    expect(await records()).toEqual([]);
    expect((await movements()).length).toBe(before);
  });
});

describe("E7.4 refusals under the field, nothing written (AC3, R9)", () => {
  it("30 Bone M at Bhiwandi gives the exact Only 29 sentence under Quantity", async () => {
    await open({ from: BONE, qty: "30", rows: [[EMBER, "30"]] });
    await screen.findByText("Ready here: 29");
    await refused(`Only 29 ${BONE_L} are ready at Bhiwandi warehouse. Convert at most that.`, "cv-qty-error");
  });

  it("29 Bone M (the boundary) posts and leaves none ready", async () => {
    await postConversion(draft({ from: { skuId: BONE_ID, qty: 29 }, outputs: [{ skuId: EMBER_ID, qty: 29 }] }));
    expect(await ready(BONE_ID)).toBe(0);
  });

  it.each([["0"], ["1.5"], ["-2"]])("from quantity %s is refused under Quantity", async (qty) => {
    await open({ from: BONE, qty, rows: [[EMBER, "2"]] });
    await refused("Convert a whole number of pieces above zero.", "cv-qty-error");
  });

  it.each([["0"], ["1.5"], [""]])("output quantity %j is refused under that line's quantity", async (q) => {
    await open({ from: BONE, qty: "2", rows: [[EMBER, q]] });
    await refused(`Make a whole number of pieces above zero of ${EMBER_L}.`, "cv-out-qty-0-error");
  });

  it("an output equal to the input is refused under its item code", async () => {
    await open({ from: BONE, qty: "2", rows: [[BONE_ID, "2"]] });
    await refused(`${BONE_L} cannot be made from itself.`, "cv-out-0-error");
  });

  it("an output listed twice is refused under its lines", async () => {
    await open({ from: BONE, qty: "2", rows: [[EMBER, "1"], [EMBER_ID, "1"]] });
    await refused(`${EMBER_L} is listed twice. Raise its quantity instead.`, "cv-out-1-error");
  });

  it("an unknown from code and an unknown output code are refused under their own fields", async () => {
    await open({ from: "NOPE-1", qty: "2", rows: [["NOPE-9", "2"]] });
    await refused("NOPE-1 is not a SKU in the style catalogue.", "cv-from-error");
    expect(screen.getByText("NOPE-9 is not a SKU in the style catalogue.")).toHaveAttribute("id", "cv-out-0-error");
  });

  it.each([["-1"], ["0.001"], ["abc"]])("extra cost %s is refused under Extra cost", async (extra) => {
    await open({ from: BONE, qty: "2", rows: [[EMBER, "2"]], extra });
    await refused("Enter the extra cost in rupees and paise, zero or more.", "cv-extra-error");
  });

  it("a place that is not a warehouse or store is refused by the post and is not offered on the form", async () => {
    await expect(postConversion(draft({ locationId: "loc-hq" }))).rejects.toThrow(ValidationError);
    expect(await records()).toEqual([]);
    renderAs(<ConversionForm />, "usr-farah");
    fireEvent.click(screen.getByRole("combobox", { name: "Place" }));
    await screen.findByRole("option", { name: "Bhiwandi warehouse" });
    expect(screen.getByRole("option", { name: "Mumbai Bandra store" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "ENZI head office Mumbai" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Kavya Apparels Tiruppur" })).not.toBeInTheDocument();
  });

  it("no place gives Choose a place. and a blank from code gives Enter an item code.", async () => {
    await open({ place: false, from: "   ", qty: "2", rows: [[EMBER, "2"]] });
    await refused("Choose a place.", "cv-place-error");
    expect(screen.getByText("Enter an item code.")).toHaveAttribute("id", "cv-from-error");
  });

  it("a Makes line with a quantity but no code gives Enter an item code. under it", async () => {
    await open({ from: BONE, qty: "2", rows: [["  ", "2"]] });
    await refused("Enter an item code.", "cv-out-0-error");
  });

  it("all Makes lines blank gives Add at least one item to make.", async () => {
    await open({ from: BONE, qty: "2", rows: [["", ""]] });
    const before = (await movements()).length;
    post();
    expect(await screen.findByText("Add at least one item to make.")).toBeInTheDocument();
    expect(await records()).toEqual([]);
    expect((await movements()).length).toBe(before);
  });
});

describe("E7.4 codes and blank rows", () => {
  it("codes with spaces and lower case resolve, a blank Makes row is ignored, a blank extra cost is zero", async () => {
    await open({ from: `  ${BONE.toLowerCase()}  `, qty: " 2 ", rows: [[` ${EMBER.toLowerCase()} `, "2"], ["", ""]] });
    post();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Conversion CNV-000001 posted."));
    const [rec] = await records();
    expect(rec!.from).toEqual({ skuId: BONE_ID, qty: 2 });
    expect(rec!.outputs).toEqual([{ skuId: EMBER_ID, qty: 2 }]);
    expect(rec!.extraCost).toBe(0);
  });
});

describe("E7.4 ledger refuses (AC4)", () => {
  it("on screen: the record is removed, no movement is written and the sentence is shown", async () => {
    const sentence = `${BONE_L} would go below zero at Bhiwandi warehouse.`;
    const spy = vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new ValidationError({ _: [sentence] }));
    const before = (await movements()).length;
    await open({ from: BONE, qty: "2", rows: [[EMBER, "2"]] });
    post();
    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect(await records()).toEqual([]);
    expect((await movements()).length).toBe(before);
    expect(toast.success).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("an unexpected ledger failure also removes the record and says nothing was posted", async () => {
    const spy = vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new Error("disk full"));
    await open({ from: BONE, qty: "2", rows: [[EMBER, "2"]] });
    post();
    expect(await screen.findByText("Something went wrong. Nothing was posted.")).toBeInTheDocument();
    expect(await records()).toEqual([]);
    spy.mockRestore();
  });
});

describe("E7.4 numbering (AC5)", () => {
  it("a refused post between two good ones leaves no gap; the second screen post is CNV-000002", async () => {
    expect((await postConversion(draft())).number).toBe("CNV-000001");
    const spy = vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new ValidationError({ _: ["No."] }));
    await expect(postConversion(draft())).rejects.toThrow();
    spy.mockRestore();
    await open({ from: BONE, qty: "1", rows: [[EMBER, "1"]] });
    post();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Conversion CNV-000002 posted."));
    expect((await records()).map((r) => r.number).sort()).toEqual(["CNV-000001", "CNV-000002"]);
  });

  it("three posts fired together get 1, 2, 3 even when the middle one is refused by R5", async () => {
    const [a, b, c] = await Promise.allSettled([postConversion(draft()), postConversion(draft({ extraCost: -1 })), postConversion(draft())]);
    expect(a.status === "fulfilled" && a.value.number).toBe("CNV-000001");
    expect(b.status).toBe("rejected");
    expect(c.status === "fulfilled" && c.value.number).toBe("CNV-000002");
  });
});

describe("E7.4 read-only users (AC6) and the Money line (AC7)", () => {
  it.each([["store", "usr-priya"], ["warehouse", "usr-rajesh"]])("a %s user sees list and detail, no New conversion, and /new is read-only", async (_, user) => {
    const rec = await postConversion(draft());
    renderAs(<ConversionsList />, user);
    await screen.findByRole("link", { name: "CNV-000001" });
    expect(screen.queryByRole("link", { name: "New conversion" })).not.toBeInTheDocument();
    renderAs(<ConversionDetail id={rec.id} />, user);
    expect(await screen.findByText("Waiting for the next Money posting run.")).toBeInTheDocument();
    renderAs(<ConversionForm />, user);
    expect(screen.queryByRole("button", { name: "Post conversion" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("From item code")).not.toBeInTheDocument();
    expect(screen.getByText("Head office converts stock; the warehouse and stores count it.")).toBeInTheDocument();
  });

  it("the detail of an unposted conversion shows its facts and the waiting Money line", async () => {
    const rec = await postConversion(draft({ note: "  relabel for Bandra  " }));
    renderAs(<ConversionDetail id={rec.id} />, "usr-farah");
    expect(await screen.findByText("Waiting for the next Money posting run.")).toBeInTheDocument();
    expect(screen.getByText("Convert")).toBeInTheDocument();
    expect(screen.getByText("relabel for Bandra")).toBeInTheDocument();
    expect(screen.getByText("₹50.00")).toBeInTheDocument();
    expect(screen.getByText("Farah Khan")).toBeInTheDocument();
  });
});

describe("E7.4 page kit only", () => {
  const root = join(__dirname, "../../../..");
  const files = [
    "src/modules/stock/conversions/data.ts",
    "src/modules/stock/conversions/conversion-form.tsx",
    "src/modules/stock/conversions/conversions-list.tsx",
    "src/modules/stock/conversions/conversion-detail.tsx",
    "app/(console)/stock/conversions/page.tsx",
    "app/(console)/stock/conversions/new/page.tsx",
    "app/(console)/stock/conversions/view/page.tsx",
  ];
  it.each(files)("%s has no raw table, button, input or select", (file) => {
    const src = readFileSync(join(root, file), "utf8");
    expect(src).not.toMatch(/<(table|button|input|select|textarea)[\s>/]/);
  });
});
