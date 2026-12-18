import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { materialRepo } from "../../buying/materials/data";
import { MaterialForm } from "../../buying/materials/material-form";
import { styleRepo } from "../styles/data";
import { StyleForm } from "../styles/style-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../styles/access", () => ({ canManageStyles: vi.fn(() => true) }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const choose = async (label: string, option: string) => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const HINT = "T-shirts and vests, knitted · 5% up to ₹2,500 a piece, else 18%";
const SENTENCE = "HSN 6111 is not in the tax master. Add it in Tax master first.";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});

beforeEach(() => {
  resetAll();
  push.mockClear();
});

describe("HSN on the material form", () => {
  it("hints a known code and refuses an unknown one without saving", async () => {
    ui(<MaterialForm id="mat-jer-ember" />);
    await screen.findByDisplayValue("FAB-JER-EMB");
    fill("HSN code", "6109");
    expect(await screen.findByText(HINT)).toBeInTheDocument();
    fill("HSN code", "6111");
    fireEvent.click(screen.getByRole("button", { name: "Save material" }));
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("does not check a blank HSN", async () => {
    ui(<MaterialForm id="mat-jer-ember" />);
    await screen.findByDisplayValue("FAB-JER-EMB");
    fill("HSN code", "");
    fireEvent.click(screen.getByRole("button", { name: "Save material" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
  });

  it("opens an old material on Input tax credit allowed, and saves another choice", async () => {
    ui(<MaterialForm id="mat-jer-ember" />);
    await screen.findByDisplayValue("FAB-JER-EMB");
    expect(screen.getByRole("combobox", { name: "ITC eligibility" })).toHaveTextContent("Input tax credit allowed");
    await choose("ITC eligibility", "Capital goods");
    fireEvent.click(screen.getByRole("button", { name: "Save material" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await materialRepo.get("mat-jer-ember"))?.itc).toBe("capital-goods");
  });

  it("saves a new material with itc inputs by default", async () => {
    ui(<MaterialForm />);
    await screen.findByLabelText("Material name");
    fill("Material name", "Test cloth");
    fill("Code", "FAB-TEST");
    fireEvent.click(screen.getByRole("button", { name: "Save material" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const saved = (await materialRepo.list({ pageSize: 10_000 })).items.find((m) => m.code === "FAB-TEST");
    expect(saved?.itc).toBe("inputs");
  });
});

describe("HSN on the style form", () => {
  it("hints a known code and refuses an unknown one without saving", async () => {
    ui(<StyleForm />);
    await choose("Department", "Apparel · Men · Men tops");
    expect(await screen.findByText(HINT)).toBeInTheDocument();
    fill("Style name", "Test Tee");
    fill("Code", "test-tee");
    fill("MRP in rupees", "1999");
    fill("Cost in rupees", "600");
    fill("Colour name", "Ember");
    fill("Colour code", "ember");
    fill("Fabric", "Cotton");
    await choose("Fit", "Slim");
    fill("HSN code", "6111");
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect((await styleRepo.list({ pageSize: 10_000 })).items.some((s) => s.code === "test-tee")).toBe(false);
  });
});
