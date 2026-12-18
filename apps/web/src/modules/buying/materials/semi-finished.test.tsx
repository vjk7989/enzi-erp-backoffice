import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { materialRepo } from "./data";
import { MaterialForm } from "./material-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

const ui = (id?: string) => render(<MaterialForm id={id} />, { wrapper: AppProviders });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save material" }));
const pick = (trigger: HTMLElement, option: string) => {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
};

const PANEL = {
  kind: "semi-finished",
  code: "SF-TEST-PANEL", // the seed already holds SF-PRT-PANEL (Printed front panel)
  name: "Printed panel",
  uom: "pcs",
  needsSample: false,
  bom: [
    { materialId: "mat-jer-bone", qtyPerGarment: 0.4, uom: "kg", shrinkagePct: 4 },
    { materialId: "mat-rib-bone", qtyPerGarment: 0.1, uom: "kg", shrinkagePct: 4 },
    { materialId: "mat-jer-ember", qtyPerGarment: 0.05, uom: "kg", shrinkagePct: 10 },
  ],
} as never;

beforeEach(() => {
  resetAll();
  push.mockClear();
});

describe("Material form, semi-finished", () => {
  it("shows Made from only for the semi-finished kind", async () => {
    ui("mat-jer-ember");
    await screen.findByDisplayValue("FAB-JER-EMB");
    expect(screen.queryByText("Made from")).not.toBeInTheDocument();
    pick(screen.getByRole("combobox", { name: "Kind" }), "semi-finished");
    expect(screen.getByText("Made from")).toBeInTheDocument();
  });

  it("shows the three lines of an existing panel with their shrinkage", async () => {
    const panel = await materialRepo.create(PANEL);
    ui(panel.id);
    expect(await screen.findByLabelText("Shrinkage %", { selector: "#sf-shr-0" })).toHaveValue("4");
    expect(screen.getByLabelText("Shrinkage %", { selector: "#sf-shr-1" })).toHaveValue("4");
    expect(screen.getByLabelText("Shrinkage %", { selector: "#sf-shr-2" })).toHaveValue("10");
  });

  it("saves an edited line and keeps the other lines", async () => {
    const panel = await materialRepo.create(PANEL);
    ui(panel.id);
    fireEvent.change(await screen.findByLabelText("Shrinkage %", { selector: "#sf-shr-2" }), { target: { value: "12" } });
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    const bom = (await materialRepo.get(panel.id))?.bom;
    expect(bom).toHaveLength(3);
    expect(bom?.[2].shrinkagePct).toBe(12);
  });

  it("refuses a semi-finished item with no lines and writes nothing", async () => {
    const panel = await materialRepo.create(PANEL);
    ui(panel.id);
    for (let i = 0; i < 3; i++) fireEvent.click((await screen.findAllByRole("button", { name: "Remove" }))[0]);
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Printed panel has no materials list yet.");
    expect(push).not.toHaveBeenCalled();
    expect((await materialRepo.get(panel.id))?.bom).toHaveLength(3);
  });

  it("refuses a line that points at the item itself", async () => {
    const panel = await materialRepo.create(PANEL);
    ui(panel.id);
    const row0 = await screen.findByLabelText("Material", { selector: "#sf-mat-0" });
    await waitFor(() => expect(row0.textContent).not.toBe(""));
    pick(row0, "Printed panel · semi-finished");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Printed panel is made from itself (Printed panel → Printed panel).");
    expect(push).not.toHaveBeenCalled();
  });

  it("refuses the same material and colour twice", async () => {
    const panel = await materialRepo.create(PANEL);
    ui(panel.id);
    const row0 = await screen.findByLabelText("Material", { selector: "#sf-mat-0" });
    await waitFor(() => expect(row0.textContent).not.toBe(""));
    const first = row0.textContent ?? "";
    pick(screen.getByLabelText("Material", { selector: "#sf-mat-1" }), first);
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("A material is listed twice in the materials list for the same colour.");
    expect(push).not.toHaveBeenCalled();
  });

  it("drops the lines when the kind is changed away from semi-finished", async () => {
    const panel = await materialRepo.create(PANEL);
    ui(panel.id);
    await screen.findByText("Made from");
    pick(screen.getByRole("combobox", { name: "Kind" }), "trim");
    expect(screen.queryByText("Made from")).not.toBeInTheDocument();
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await materialRepo.get(panel.id))?.bom).toBeUndefined();
  });
});
