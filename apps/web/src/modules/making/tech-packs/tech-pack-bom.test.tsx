import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { materialRepo } from "../../buying/materials/data";
import { techPackRepo } from "./data";
import { TechPackDetail } from "./detail";
import { TechPackForm } from "./form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const as = (ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, "usr-kabir");
  return render(ui, { wrapper: AppProviders });
};
const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
const PACK = "tp-pace-tee-v2";

/** A semi-finished panel made from the bone or ember jersey, used by an uncoloured line with 2 % shrinkage. */
async function givePackAPanel() {
  const panel = await materialRepo.create({
    kind: "semi-finished",
    code: "SF-TEST-PANEL",
    name: "Test panel",
    uom: "pcs",
    needsSample: false,
    bom: [
      { materialId: "mat-jer-bone", qtyPerGarment: 0.5, uom: "kg", colourCode: "bone" },
      { materialId: "mat-jer-ember", qtyPerGarment: 0.5, uom: "kg", colourCode: "ember" },
    ],
  } as never);
  await techPackRepo.update(PACK, {
    bom: [{ materialId: panel.id, qtyPerGarment: 1, uom: "pcs", shrinkagePct: 2 }],
  });
}

beforeEach(() => localStorage.clear());

describe("Tech pack form shrinkage", () => {
  it.each([
    ["abc", "Shrinkage must be 0 or more and below 100 %."],
    ["-1", "Shrinkage must be 0 or more and below 100 %."],
    ["100", "Shrinkage must be 0 or more and below 100 %."],
  ])("refuses shrinkage %s", async (value, sentence) => {
    as(<TechPackForm id={PACK} />);
    fireEvent.change(await screen.findByLabelText("Shrinkage %", { selector: "#bom-shr-0" }), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Save the draft" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(sentence);
  });

  it("saves a valid shrinkage and keeps blank as none", async () => {
    as(<TechPackForm id={PACK} />);
    fireEvent.change(await screen.findByLabelText("Shrinkage %", { selector: "#bom-shr-0" }), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the draft" }));
    await waitFor(async () => expect((await techPackRepo.get(PACK))?.bom[0].shrinkagePct).toBe(3));
    expect((await techPackRepo.get(PACK))?.bom[1].shrinkagePct).toBeUndefined();
  });

  it("shows a semi-finished line with its suffix and keeps the old ids", async () => {
    await givePackAPanel();
    as(<TechPackForm id={PACK} />);
    expect(await screen.findByLabelText("Shrinkage %", { selector: "#bom-shr-0" })).toHaveValue("2");
    for (const id of ["bom-mat-0", "bom-qty-0", "bom-uom-0", "bom-col-0"]) expect(document.getElementById(id)).not.toBeNull();
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Material" })).toHaveTextContent("Test panel · semi-finished"));
  });
});

describe("Tech pack BOM tab and cost sheet with a semi-finished line", () => {
  it("shows the Shrinkage column and the suffix", async () => {
    await givePackAPanel();
    as(<TechPackDetail id={PACK} />);
    await screen.findByRole("heading", { level: 1 });
    openTab("BOM");
    const table = await screen.findByRole("table", { name: /materials per garment/i });
    expect(within(table).getByRole("columnheader", { name: "Shrinkage" })).toBeInTheDocument();
    expect(within(table).getByText("Test panel · semi-finished")).toBeInTheDocument();
    expect(within(table).getByText("2 %")).toBeInTheDocument();
    expect(within(table).getByText("All colours")).toBeInTheDocument();
  });

  it("costs the raw materials of the picked colour, not the panel", async () => {
    await givePackAPanel();
    as(<TechPackDetail id={PACK} />);
    await screen.findByRole("heading", { level: 1 });
    openTab("Cost sheet");
    const table = await screen.findByRole("table", { name: "Cost of materials per garment" });
    expect(screen.getByText("Semi-finished items are shown as the raw materials they are made from.")).toBeInTheDocument();
    expect(within(table).queryByText(/Test panel/)).toBeNull();
    // Ember is the style's first colour.
    expect(within(table).getByText("Single jersey 180 gsm · Ember")).toBeInTheDocument();
    expect(within(table).getByText("0.51")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Bone" }), { button: 0 });
    expect(await within(table).findByText("Single jersey 180 gsm · Bone")).toBeInTheDocument();
    expect(within(table).queryByText("Single jersey 180 gsm · Ember")).toBeNull();
  });

  it("shows no semi-finished note for a flat BOM", async () => {
    as(<TechPackDetail id={PACK} />);
    await screen.findByRole("heading", { level: 1 });
    openTab("Cost sheet");
    await screen.findByRole("table", { name: "Cost of materials per garment" });
    expect(screen.queryByText(/Semi-finished items are shown/)).toBeNull();
  });
});

describe("Tech pack rows use the material's own unit", () => {
  it("shows the unit as text, says so for a row saved in another one, and saves the material's", async () => {
    const cloth = await materialRepo.create({ kind: "fabric", code: "FB-TEST", name: "Test cloth", uom: "kg", needsSample: false } as never);
    await techPackRepo.update(PACK, { bom: [{ materialId: cloth.id, qtyPerGarment: 0.3, uom: "m" }] });
    as(<TechPackForm id={PACK} />);
    expect(await screen.findByText("Quantity is per garment in kg")).toBeInTheDocument();
    expect(screen.getByLabelText("Unit", { selector: "#bom-uom-0" })).toHaveTextContent("kg");
    fireEvent.click(screen.getByRole("button", { name: "Save the draft" }));
    await waitFor(async () => expect((await techPackRepo.get(PACK))?.bom[0].uom).toBe("kg"));
  });
});
