import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { supplierRepo } from "../suppliers/data";
import { materialRepo } from "./data";
import { MaterialForm } from "./material-form";
import { MaterialsList } from "./materials-list";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);

beforeEach(() => {
  resetAll();
  push.mockClear();
  toast.mockClear();
});

const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save material" }));
const choose = (label: string, option: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
};
const editEmber = async () => {
  ui(<MaterialForm id="mat-jer-ember" />);
  await screen.findByDisplayValue("FAB-JER-EMB");
};

describe("Material conversions must be positive", () => {
  it.each([
    ["Metres in one kilo", "0"],
    ["Metres in one kilo", "-2"],
    ["Metres in one kilo", "abc"],
    ["Metres in one roll", "0"],
    ["Metres in one roll", "-50"],
    ["Weight in GSM", "0"],
  ])("%s = %j is refused", async (label, value) => {
    await editEmber();
    fill(label, value);
    save();
    await waitFor(() => expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true"));
    expect(push).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("a small positive conversion is accepted and stored as a number", async () => {
    await editEmber();
    fill("Metres in one kilo", "0.5");
    fill("Metres in one roll", "50");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    expect(await materialRepo.get("mat-jer-ember")).toMatchObject({ mPerKg: 0.5, mPerRoll: 50 });
  });

  it("blank conversions are cleared, not stored as zero", async () => {
    await editEmber();
    fill("Metres in one kilo", "");
    fill("Metres in one roll", "  ");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const m = await materialRepo.get("mat-jer-ember");
    expect(m?.mPerKg).toBeUndefined();
    expect(m?.mPerRoll).toBeUndefined();
  });
});

describe("Material required fields and codes", () => {
  it("a new material needs a name and a code", async () => {
    ui(<MaterialForm />);
    await screen.findByRole("button", { name: "Save material" });
    save();
    await waitFor(() => expect(screen.getByLabelText("Material name")).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByLabelText("Code")).toHaveAttribute("aria-invalid", "true");
    expect(push).not.toHaveBeenCalled();
  });

  it("refuses a new material with a code that is already used", async () => {
    const before = (await materialRepo.list({ pageSize: 10_000 })).total;
    ui(<MaterialForm />);
    await screen.findByRole("button", { name: "Save material" });
    fill("Material name", "Copy of jersey");
    fill("Code", "FAB-JER-EMB");
    save();
    await waitFor(() => expect(screen.getByLabelText("Code")).toHaveAttribute("aria-invalid", "true"));
    expect(push).not.toHaveBeenCalled();
    expect((await materialRepo.list({ pageSize: 10_000 })).total).toBe(before);
  });

  it("refuses changing a code to another material's code", async () => {
    await editEmber();
    fill("Code", "FAB-JER-BON");
    save();
    await waitFor(() => expect(screen.getByLabelText("Code")).toHaveAttribute("aria-invalid", "true"));
    expect(push).not.toHaveBeenCalled();
    expect((await materialRepo.get("mat-jer-ember"))?.code).toBe("FAB-JER-EMB");
  });

  it("saving a material with its own unchanged code is fine", async () => {
    await editEmber();
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
  });

  it("an unknown material id shows an empty state", async () => {
    ui(<MaterialForm id="mat-nope" />);
    expect(await screen.findByText("We could not find this material.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save material" })).not.toBeInTheDocument();
  });
});

describe("needsSample flag", () => {
  it("turning it on persists and shows on the list and when reopened", async () => {
    expect((await materialRepo.get("mat-jer-ember"))?.needsSample).toBeFalsy();
    const { unmount } = ui(<MaterialForm id="mat-jer-ember" />);
    await screen.findByDisplayValue("FAB-JER-EMB");
    choose("Needs an approved sample before we order", "Yes");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await materialRepo.get("mat-jer-ember"))?.needsSample).toBe(true);
    unmount();

    ui(<MaterialForm id="mat-jer-ember" />);
    await screen.findByDisplayValue("FAB-JER-EMB");
    expect(screen.getByRole("combobox", { name: "Needs an approved sample before we order" })).toHaveTextContent("Yes");
  });

  it("turning it off persists as false", async () => {
    await materialRepo.update("mat-jer-ember", { needsSample: true });
    await editEmber();
    choose("Needs an approved sample before we order", "No");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await materialRepo.get("mat-jer-ember"))?.needsSample).toBe(false);
  });
});

describe("Preferred supplier that no longer exists", () => {
  beforeEach(async () => {
    await supplierRepo.remove("sup-zipline");
  });

  it("the list still renders the material and shows no raw id", async () => {
    ui(<MaterialsList />);
    await screen.findAllByText("Needs approval");
    fireEvent.click(screen.getByRole("radio", { name: "Trims" }));
    expect(await screen.findByRole("link", { name: /Metal zip 18 cm/ })).toBeInTheDocument();
    expect(screen.queryByText("sup-zipline")).not.toBeInTheDocument();
    expect(screen.queryByText("Zipline Accessories Guangzhou")).not.toBeInTheDocument();
  });

  it("the form opens and saving drops or keeps the reference without crashing", async () => {
    ui(<MaterialForm id="mat-zip-met-18" />);
    await screen.findByDisplayValue("ZIP-MET-18");
    const picker = screen.getByRole("combobox", { name: "Preferred supplier" });
    expect(picker).not.toHaveTextContent("sup-zipline");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
  });

  it("choosing No preference clears it", async () => {
    ui(<MaterialForm id="mat-zip-met-18" />);
    await screen.findByDisplayValue("ZIP-MET-18");
    choose("Preferred supplier", "No preference");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await materialRepo.get("mat-zip-met-18"))?.preferredSupplierId).toBeUndefined();
  });

  it("the picker does not offer the deleted supplier", async () => {
    ui(<MaterialForm id="mat-zip-met-18" />);
    await screen.findByDisplayValue("ZIP-MET-18");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Preferred supplier" }), { key: "Enter" });
    const list = await screen.findByRole("listbox");
    expect(within(list).queryByRole("option", { name: "Zipline Accessories Guangzhou" })).not.toBeInTheDocument();
    expect(within(list).getByRole("option", { name: "Shree Textiles Surat" })).toBeInTheDocument();
  });
});

describe("Materials list edges", () => {
  it("a kind with no materials shows the empty sentence", async () => {
    for (const m of (await materialRepo.list({ pageSize: 10_000, filters: { kind: "garment" } })).items) await materialRepo.remove(m.id);
    ui(<MaterialsList />);
    await screen.findAllByText("Needs approval");
    fireEvent.click(screen.getByRole("radio", { name: "Garments" }));
    expect(await screen.findByText("No material matches this filter.")).toBeInTheDocument();
  });

  it("a new material gets a toast and appears in the store", async () => {
    ui(<MaterialForm />);
    await screen.findByRole("button", { name: "Save material" });
    fill("Material name", "Cotton tape");
    fill("Code", "TRM-TAPE-01");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Cotton tape is added to your materials."));
    expect((await materialRepo.list({ pageSize: 10_000, filters: { code: "TRM-TAPE-01" } })).items).toHaveLength(1);
  });
});
