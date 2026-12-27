import { configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { priceListRepo } from "../price-lists/data";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { SuggestedBuys } from "./suggested-buys";

/* Edge cases for E34.2 on Suggested buys. Seed: FAB-JER-EMB, 1,967 kg from Shree (800 m on order counts as 173.913 kg). */

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

const JER = "FAB-JER-EMB";
const SHREE_ROW = "pl-shree-jer-ember";

beforeEach(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  resetAll();
  vi.mocked(toast).mockClear();
});

const ready = async (user = "usr-aditi") => {
  renderAs(<SuggestedBuys />, user);
  await screen.findByText(/lines to buy/);
};
const setQty = (v: string) => fireEvent.change(screen.getByLabelText(`Buy quantity for ${JER}`), { target: { value: v } });
const whyBox = () => screen.queryByLabelText(`Why change ${JER}`);
const hints = () => screen.queryAllByText(/^Below the supplier's smallest order/).map((x) => x.textContent);
const tick = () => fireEvent.click(screen.getByRole("checkbox", { name: `Select ${JER} for Bhiwandi warehouse` }));
const create = () => fireEvent.click(screen.getByRole("button", { name: "Create POs" }));
const pickSupplier = async (option: RegExp) => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name: `Supplier for ${JER}` }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const drafts = async () => (await poRepo.list({ pageSize: 10_000 })).items.filter((p) => p.purpose.startsWith("Suggested buys"));

describe("edge: smallest order on Suggested buys", () => {
  it("lowered by hand: warns just below, not at the limit or for an empty box, and the reason rule is as before", async () => {
    await priceListRepo.update(SHREE_ROW, { moq: 2000.5 });
    await ready();
    expect(screen.getByLabelText(`Buy quantity for ${JER}`)).toHaveValue(2000.5);
    for (const v of ["2000.5", "2001", "", "0"]) {
      setQty(v);
      expect(hints(), v).toEqual([]);
    }
    setQty("2000.4");
    expect(hints()).toEqual(["Below the supplier's smallest order of 2,000.5 kg"]);
    tick();
    create();
    expect(await screen.findByText(`Say why you changed ${JER}.`)).toBeInTheDocument();
    expect(await drafts()).toEqual([]);
    fireEvent.change(whyBox()!, { target: { value: "Trial" } });
    create();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    const [po] = await drafts();
    expect(po.lines.map((l) => l.qty)).toEqual([2000.4]);
    expect(po.notes).toContain("Changed from 2,000.5 to 2,000.4 kg: Trial. Below the supplier's smallest order of 2,000.5 kg.");
  });

  it("another supplier with a larger smallest order: warns at the suggested quantity, and the draft's note says so", async () => {
    await priceListRepo.create({ supplierId: "sup-metro", materialId: "mat-jer-ember", rate: 300, currency: "INR", validFrom: "2026-01-01", moq: 2100 });
    await ready();
    expect(hints()).toEqual([]);
    expect(whyBox()).toBeNull();
    await pickSupplier(/Metro/);
    expect(hints()).toEqual(["Below the supplier's smallest order of 2,100 kg"]);
    fireEvent.change(whyBox()!, { target: { value: "Faster" } });
    tick();
    create();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    const [po] = await drafts();
    expect(po).toMatchObject({ supplierId: "sup-metro", status: "draft", lines: [{ qty: 1967, rate: 300 }] });
    expect(po.notes).toContain("Supplier changed from Shree Textiles Surat to Metro Trims: Faster. Below the supplier's smallest order of 2,100 kg.");
  });

  it("back to the first supplier, or no smallest order anywhere: no warning and no reason asked", async () => {
    await ready();
    setQty("1");
    expect(hints()).toEqual([]);
    setQty("1967");
    await pickSupplier(/Metro/);
    expect(hints()).toEqual([]);
    await pickSupplier(/Shree/);
    expect(whyBox()).toBeNull();
    tick();
    create();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    expect((await drafts())[0].notes).not.toContain("Below the supplier");
  });

  it("who only sees gets the raised quantity, with no warning and nothing to change", async () => {
    await priceListRepo.update(SHREE_ROW, { moq: 2000 });
    await ready("usr-kabir");
    expect(screen.getByText(/supplier's smallest order of 2,000 kg/)).toBeInTheDocument(); // the Why sentence
    expect(hints()).toEqual([]);
    expect(screen.queryByLabelText(/^(Buy quantity for|Why change)/)).toBeNull();
  });
});
