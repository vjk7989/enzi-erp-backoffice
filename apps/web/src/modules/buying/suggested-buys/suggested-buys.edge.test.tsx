import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { localToday } from "@enzi/domain/dates";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { toast } from "@enzi/ui";
import { renderAs } from "../purchase-orders/test-utils";
import { poPrefix, poRepo } from "../purchase-orders/data";
import { supplierRepo } from "../suppliers/data";
import { priceListRepo } from "../price-lists/data";
import { SuggestedBuys } from "./suggested-buys";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

// Seed (E11.4, D7): 5 reorder lines at Bhiwandi, no order-shortage line.
const JER = "FAB-JER-EMB"; // kg, sup-shree, 1,967
const TRY = "FAB-TRY-CHA"; // kg, sup-douro (EUR), 970
const LBL = "LBL-WOV-MAIN"; // pcs, sup-metro, 3,500
const POLY = "PKG-POLY-M"; // pcs, sup-packcraft, 3,000
const TEE = "GAR-PACE-TEE"; // pcs, sup-kavya (last PO), 1,563
const SOURCING = "usr-aditi";
const PLACE = "Bhiwandi warehouse";

const box = (code: string) => screen.getByRole("checkbox", { name: `Select ${code} for ${PLACE}` }) as HTMLInputElement;
const queryBox = (code: string) => screen.queryByRole("checkbox", { name: `Select ${code} for ${PLACE}` });
const qty = (code: string) => screen.getByLabelText(`Buy quantity for ${code}`) as HTMLInputElement;
const why = (code: string) => screen.queryByLabelText(`Why change ${code}`) as HTMLInputElement | null;
const createBtn = () => screen.getByRole("button", { name: "Create POs" }) as HTMLButtonElement;
const setQty = (code: string, v: string) => fireEvent.change(qty(code), { target: { value: v } });
const setWhy = (code: string, v: string) => fireEvent.change(why(code)!, { target: { value: v } });
const allPos = async () => (await poRepo.list({ pageSize: 10_000 })).items;
const drafts = async () => (await allPos()).filter((p) => p.purpose.startsWith("Suggested buys"));
const pickSupplier = async (code: string, option: RegExp) => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name: `Supplier for ${code}` }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const ready = async (user = SOURCING) => {
  renderAs(<SuggestedBuys />, user);
  await screen.findByText(/to buy\. Tick lines/);
};
const subtitle = () => screen.getByText(/to buy\. Tick lines/).textContent;
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  resetAll();
  vi.mocked(toast).mockClear();
});

describe("Suggested buys: creating draft POs", () => {
  /** JER (Shree) + LBL (Metro) + POLY moved to Metro with a reason → 2 suppliers. */
  const buyThreeAcrossTwo = async (rendered = false) => {
    if (!rendered) await ready();
    fireEvent.click(box(JER));
    fireEvent.click(box(LBL));
    fireEvent.click(box(POLY));
    await pickSupplier(POLY, /^Metro Trims$/);
    setWhy(POLY, "Metro ships labels and mailers together");
    fireEvent.click(createBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("2 draft purchase orders are ready."));
  };

  it("3 ticks across 2 suppliers give exactly 2 draft POs, one per supplier and place, company co-in", async () => {
    const before = (await allPos()).length;
    await buyThreeAcrossTwo();
    const made = await drafts();
    expect(made).toHaveLength(2);
    expect((await allPos()).length).toBe(before + 2);
    expect(made.map((p) => p.status)).toEqual(["draft", "draft"]);
    expect(made.map((p) => p.supplierId).sort()).toEqual(["sup-metro", "sup-shree"]);
    for (const p of made) {
      expect(p.deliverToId).toBe("loc-bhiwandi");
      expect(p.companyId).toBe("co-in");
      expect(p.currency).toBe("INR");
      expect(p.fxRate).toBe(1);
    }
    const metro = made.find((p) => p.supplierId === "sup-metro")!;
    expect(metro.lines.map((l) => l.materialId)).toEqual(["mat-lbl-wov-main", "mat-pkg-polymailer"]);
    expect(metro.history.at(-1)?.text).toBe("Created from Suggested buys (2 lines).");
  });

  it("numbers run on from the seeded PO-IN numbers with the company prefix, no clash", async () => {
    const seeded = (await allPos()).map((p) => p.number);
    await buyThreeAcrossTwo();
    expect(poPrefix("co-in")).toBe("PO-IN");
    const numbers = (await drafts()).map((p) => p.number).sort();
    expect(numbers).toEqual(["PO-IN-000226", "PO-IN-000227"]);
    for (const n of numbers) expect(seeded).not.toContain(n);
    const all = (await allPos()).map((p) => p.number);
    expect(new Set(all).size).toBe(all.length);
  });

  it("each PO line has the qty, uom, rate, tax 5 %, tolerance 5 % and due today + the price list's lead days", async () => {
    await ready();
    const jerPrice = within(box(JER).closest("tr")!).getAllByRole("cell").map((c) => c.textContent);
    await buyThreeAcrossTwo(true);
    const today = localToday();
    const lines = (await drafts()).flatMap((p) => p.lines);
    // JER from Shree (pl-shree-jer-ember, 30) · LBL from Metro (pl-metro-lbl-wov, 10) · POLY moved to Metro, which
    // has no polymailer row, so it keeps 21 (§7 item 3). PackCraft's own 7 is checked in the next test.
    expect(lines.map((l) => [l.materialId, l.qty, l.uom, l.taxPct, l.tolerancePct, l.dueDate, l.receivedQty, l.invoicedQty])).toEqual(
      expect.arrayContaining([
        ["mat-jer-ember", 1967, "kg", 5, 5, addDays(today, 30), 0, 0],
        ["mat-lbl-wov-main", 3500, "pcs", 5, 5, addDays(today, 10), 0, 0],
        ["mat-pkg-polymailer", 3000, "pcs", 5, 5, addDays(today, 21), 0, 0],
      ]),
    );
    expect(lines).toHaveLength(3);
    const jer = lines.find((l) => l.materialId === "mat-jer-ember")!;
    expect(jer.rate).toBeGreaterThan(0);
    expect(jerPrice).toContain(jer.rate.toLocaleString("en-IN"));
    for (const l of lines) expect(l.rate).toBeGreaterThanOrEqual(0);
  });

  it("polymailers left with PackCraft are due today + 7 (pl-packcraft-polymailer)", async () => {
    await ready();
    fireEvent.click(box(POLY));
    fireEvent.click(createBtn());
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const [po] = await drafts();
    expect(po.supplierId).toBe("sup-packcraft");
    expect(po.lines.map((l) => [l.materialId, l.dueDate])).toEqual([["mat-pkg-polymailer", addDays(localToday(), 7)]]);
  });

  it("the notes carry each line's why and the override reason", async () => {
    await buyThreeAcrossTwo();
    const made = await drafts();
    const s = made.find((p) => p.supplierId === "sup-shree")!;
    const m = made.find((p) => p.supplierId === "sup-metro")!;
    expect(s.notes).toMatch(new RegExp(`^${JER}: Below reorder level`));
    expect(s.notes).not.toContain("Changed from");
    expect(m.notes).toContain(`${POLY}: Below reorder level`);
    expect(m.notes).toContain("Supplier changed from PackCraft Bhiwandi to Metro Trims: Metro ships labels and mailers together.");
    expect(m.purpose).toBe(`Suggested buys, ${localToday()}`);
  });

  it("bought lines leave the list, unticked lines stay, and the subtitle count follows", async () => {
    await buyThreeAcrossTwo();
    await waitFor(() => expect(subtitle()).toMatch(/^2 lines to buy\./));
    expect(queryBox(JER)).toBeNull();
    expect(queryBox(LBL)).toBeNull();
    expect(queryBox(POLY)).toBeNull();
    expect(box(TRY).checked).toBe(false);
    expect(box(TEE).checked).toBe(false);
    expect(createBtn().disabled).toBe(true);
  });

  it("subtitle goes singular at 1 line", async () => {
    await ready();
    expect(subtitle()).toBe("5 lines to buy. Tick lines and create draft purchase orders, one per supplier.");
    for (const c of [JER, TRY, LBL, POLY]) fireEvent.click(box(c));
    fireEvent.click(createBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("4 draft purchase orders are ready."));
    await waitFor(() => expect(subtitle()).toBe("1 line to buy. Tick lines and create draft purchase orders, one per supplier."));
    const eur = (await drafts()).find((p) => p.supplierId === "sup-douro")!;
    expect(eur.currency).toBe("EUR");
    expect(eur.fxRate).toBeGreaterThan(1);
  });

  it("the created card links to each PO by id with number and supplier", async () => {
    await buyThreeAcrossTwo();
    const made = await drafts();
    const card = await screen.findByRole("status");
    expect(within(card).getByText("Draft purchase orders:")).toBeTruthy();
    const links = within(card).getAllByRole("link");
    expect(links).toHaveLength(2);
    for (const p of made) {
      const name = p.supplierId === "sup-shree" ? "Shree Textiles Surat" : "Metro Trims";
      const a = within(card).getByRole("link", { name: `${p.number} · ${name}` });
      expect(a.getAttribute("href")).toBe(`/buying/purchase-orders/view?id=${encodeURIComponent(p.id)}`);
    }
  });

  it("toast says '1 draft purchase order is ready.' for one PO", async () => {
    await ready();
    fireEvent.click(box(LBL));
    fireEvent.click(createBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready.");
  });
});

describe("Suggested buys: rate from the last order (E40.4)", () => {
  it("with no agreed price the draft PO, in kilos, carries the kilo rate the list shows, not the last order's metre rate", async () => {
    for (const r of (await priceListRepo.list({ pageSize: 10_000 })).items.filter((x) => x.materialId === "mat-jer-ember")) await priceListRepo.remove(r.id);
    await ready();
    // Shree's last order, PO-IN-000212: 312 a metre x 4.6 m/kg = 1,435.20 a kilo.
    expect(within(box(JER).closest("tr")!).getAllByRole("cell").map((c) => c.textContent)).toContain("1,435.2");
    fireEvent.click(box(JER));
    fireEvent.click(createBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    const [po] = await drafts();
    expect(po.lines.map((l) => [l.qty, l.uom, l.rate])).toEqual([[1967, "kg", 1435.2]]);
  });
});

describe("Suggested buys: Create button", () => {
  it("is disabled with no ticks, enabled with one, disabled again after unticking", async () => {
    await ready();
    expect(createBtn().disabled).toBe(true);
    fireEvent.click(box(JER));
    expect(createBtn().disabled).toBe(false);
    fireEvent.click(box(JER));
    expect(createBtn().disabled).toBe(true);
  });

  it("a double click with 3 ticks across 2 suppliers creates the 2 POs once and toasts once", async () => {
    await ready();
    fireEvent.click(box(JER));
    fireEvent.click(box(LBL));
    fireEvent.click(box(TEE));
    const b = createBtn();
    fireEvent.click(b);
    fireEvent.click(b);
    fireEvent.click(b);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    await screen.findByRole("status");
    expect(toast).toHaveBeenCalledTimes(1);
    expect(await drafts()).toHaveLength(3);
  });
});

describe("Suggested buys: overrides", () => {
  it("changing Buy back to the suggested value removes the reason input and the need for a reason", async () => {
    await ready();
    expect(why(JER)).toBeNull();
    setQty(JER, "1000");
    expect(why(JER)).not.toBeNull();
    setQty(JER, "1967");
    expect(why(JER)).toBeNull();
    fireEvent.click(box(JER));
    fireEvent.click(createBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    const [po] = await drafts();
    expect(po.lines[0].qty).toBe(1967);
    expect(po.notes).not.toContain("Changed from");
  });

  it("changing the supplier back to the default removes the reason input", async () => {
    await ready();
    await pickSupplier(POLY, /^Metro Trims$/);
    expect(why(POLY)).not.toBeNull();
    await pickSupplier(POLY, /^PackCraft Bhiwandi$/);
    expect(why(POLY)).toBeNull();
  });

  it("a changed supplier without a reason is refused and nothing is saved", async () => {
    await ready();
    fireEvent.click(box(POLY));
    await pickSupplier(POLY, /^Metro Trims$/);
    fireEvent.click(createBtn());
    expect((await screen.findByRole("alert")).textContent).toBe(`Say why you changed ${POLY}.`);
    expect(await drafts()).toHaveLength(0);
  });

  it("a whitespace-only reason is refused", async () => {
    await ready();
    fireEvent.click(box(JER));
    setQty(JER, "1000");
    setWhy(JER, "   ");
    fireEvent.click(createBtn());
    expect((await screen.findByRole("alert")).textContent).toBe(`Say why you changed ${JER}.`);
    expect(await drafts()).toHaveLength(0);
  });

  it.each([
    ["zero", "0"],
    ["negative", "-5"],
    ["blank", ""],
    ["non-numeric", "abc"],
  ])("a %s kg quantity is refused with a reason given, nothing saved", async (_, v) => {
    await ready();
    fireEvent.click(box(JER));
    setQty(JER, v);
    if (why(JER)) setWhy(JER, "Testing");
    fireEvent.click(createBtn());
    expect((await screen.findByRole("alert")).textContent).toBe(`Enter a quantity above zero for ${JER}.`);
    expect(await drafts()).toHaveLength(0);
    expect(toast).not.toHaveBeenCalled();
  });

  it("a fractional pcs quantity is refused (pcs must be whole)", async () => {
    await ready();
    fireEvent.click(box(LBL));
    setQty(LBL, "3500.5");
    setWhy(LBL, "Half a label");
    fireEvent.click(createBtn());
    expect((await screen.findByRole("alert")).textContent).toBe(`Enter a whole number of pieces above zero for ${LBL}.`);
    expect(await drafts()).toHaveLength(0);
  });

  it("a fractional kg quantity is accepted with a reason and kept exactly", async () => {
    await ready();
    fireEvent.click(box(JER));
    setQty(JER, "1260.5");
    setWhy(JER, "Round to the roll");
    fireEvent.click(createBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    const [po] = await drafts();
    expect(po.lines[0].qty).toBe(1260.5);
    expect(po.notes).toContain("Changed from 1,967 to 1,260.5 kg: Round to the roll.");
  });

  it("an invalid qty on an unticked line does not block a ticked good line", async () => {
    await ready();
    setQty(LBL, "0");
    fireEvent.click(box(JER));
    fireEvent.click(createBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    expect((await drafts()).map((p) => p.supplierId)).toEqual(["sup-shree"]);
  });
});

describe("Suggested buys: refusals", () => {
  it("one bad line among good ones saves no PO at all and shows the FieldError sentence", async () => {
    const before = (await allPos()).length;
    await ready();
    fireEvent.click(box(JER));
    fireEvent.click(box(TRY));
    fireEvent.click(box(LBL));
    setQty(LBL, "0");
    setWhy(LBL, "Testing");
    fireEvent.click(createBtn());
    expect((await screen.findByRole("alert")).textContent).toBe(`Enter a whole number of pieces above zero for ${LBL}.`);
    expect((await allPos()).length).toBe(before);
    expect(toast).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
    expect(subtitle()).toMatch(/^5 lines to buy\./);
    expect(box(JER).checked).toBe(true);
  });

  it("a supplier picked from the list that is on hold is refused with its sentence", async () => {
    await ready();
    fireEvent.click(box(POLY));
    await pickSupplier(POLY, /^Padma Garments Dhaka \(on hold\)$/);
    setWhy(POLY, "Testing");
    fireEvent.click(createBtn());
    expect((await screen.findByRole("alert")).textContent).toBe(`Padma Garments Dhaka is on hold: pick another supplier for ${POLY}.`);
    expect(await drafts()).toHaveLength(0);
  });

  it("the error clears after a later successful create", async () => {
    await ready();
    fireEvent.click(box(JER));
    setQty(JER, "1000");
    fireEvent.click(createBtn());
    await screen.findByRole("alert");
    setWhy(JER, "Cash is tight");
    fireEvent.click(createBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Suggested buys: supplier list", () => {
  it("each line's default supplier is preselected, including the last-PO one", async () => {
    await ready();
    expect(screen.getByRole("combobox", { name: `Supplier for ${JER}` }).textContent).toContain("Shree Textiles Surat");
    expect(screen.getByRole("combobox", { name: `Supplier for ${LBL}` }).textContent).toContain("Metro Trims");
    expect(screen.getByRole("combobox", { name: `Supplier for ${TEE}` }).textContent).toContain("Kavya Apparels Tiruppur");
  });

  it("an on-hold supplier carries the (on hold) suffix in the list; active ones do not", async () => {
    await ready();
    fireEvent.pointerDown(screen.getByRole("combobox", { name: `Supplier for ${LBL}` }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await screen.findByRole("option", { name: "Padma Garments Dhaka (on hold)" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Metro Trims" })).toBeTruthy();
  });

  it("without po.raise an on-hold default supplier shows as text with the suffix", async () => {
    const s = (await supplierRepo.list({ pageSize: 1000 })).items.find((x) => x.id === "sup-shree")!;
    await supplierRepo.update(s.id, { status: "on-hold" });
    await ready("usr-kabir");
    expect(screen.getByText("Shree Textiles Surat (on hold)")).toBeTruthy();
  });
});

describe("Suggested buys: permissions", () => {
  it.each([
    ["designer", "usr-kabir"],
    ["qc", "usr-meera"],
    ["finance", "usr-farah"],
    ["warehouse", "usr-rajesh"],
    ["auditor", "usr-anil"],
  ])("%s (Buying area, no po.raise) sees the list read-only", async (_, user) => {
    await ready(user);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryAllByRole("combobox", { name: /^Supplier for/ })).toHaveLength(0);
    expect(screen.queryByLabelText(/^Buy quantity for/)).toBeNull();
    expect(screen.queryByLabelText(/^Why change/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Create POs" })).toBeNull();
    expect(subtitle()).toBe(
      "5 lines to buy. Tick lines and create draft purchase orders, one per supplier. You can view this but not raise purchase orders.",
    );
    expect(screen.getByRole("link", { name: "Reorder levels" })).toBeTruthy();
  });

  it.each([
    ["founder", "usr-sujith"],
    ["sourcing", SOURCING],
  ])("%s (po.raise) gets checkboxes, inputs and Create POs, and no read-only sentence", async (_, user) => {
    await ready(user);
    expect(screen.getAllByRole("checkbox")).toHaveLength(5);
    expect(screen.getAllByLabelText(/^Buy quantity for/)).toHaveLength(5);
    expect(createBtn()).toBeTruthy();
    expect(subtitle()).not.toContain("You can view this");
  });
});
