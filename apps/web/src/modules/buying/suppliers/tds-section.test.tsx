import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { SupplierSchema } from "@enzi/domain";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/suppliers.json";
import { SupplierDetail } from "./supplier-detail";
import { SupplierForm } from "./supplier-form";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const pick = async (label: string, option: string) => {
  fireEvent.click(screen.getByLabelText(label));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const save = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/is saved/)));
};
const edit = async (id: string) => {
  const view = ui(<SupplierForm id={id} />);
  await screen.findByLabelText("Country");
  return view;
};
const detail = async (id: string, text: string) => {
  ui(<SupplierDetail id={id} />);
  expect(await screen.findByText(text)).toBeInTheDocument();
};

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

beforeEach(() => {
  resetAll();
  toast.mockClear();
});

describe("Supplier TDS section", () => {
  it("saves a section for an Indian supplier and shows it with its rate", async () => {
    const view = await edit("sup-metro");
    await pick("TDS section", "194C Job work and contracts");
    await save();
    view.unmount();
    await detail("sup-metro", "194C Job work and contracts · 2 %");
  });

  it("shows the lower 194C rate for a person's PAN", async () => {
    const view = await edit("sup-shree");
    await pick("TDS section", "194C Job work and contracts");
    await save();
    view.unmount();
    await detail("sup-shree", "194C Job work and contracts · 1 %");
  });

  it("shows the no-PAN rate when the supplier has no PAN", async () => {
    const view = await edit("sup-kavya");
    fireEvent.change(screen.getByLabelText("PAN"), { target: { value: "" } });
    await save();
    view.unmount();
    await detail("sup-kavya", "194C Job work and contracts · 20 %");
  });

  it("removes the section when None is chosen", async () => {
    const view = await edit("sup-kavya");
    await pick("TDS section", "None");
    await save();
    view.unmount();
    await detail("sup-kavya", "Not set");
  });

  it("hides the field and clears the value outside India", async () => {
    const view = await edit("sup-kavya");
    fireEvent.change(screen.getByLabelText("Country"), { target: { value: "Italy" } });
    expect(screen.queryByLabelText("TDS section")).not.toBeInTheDocument();
    await save();
    view.unmount();
    // Back in India the form starts from "None", so the old value was not kept.
    await edit("sup-kavya");
    fireEvent.change(screen.getByLabelText("Country"), { target: { value: "India" } });
    expect(screen.getByLabelText("TDS section")).toHaveTextContent("None");
  });

  it("refuses an unknown code, and the seed sets exactly the five sections", () => {
    expect(SupplierSchema.safeParse({ ...seed[0], createdAt: "", updatedAt: "", tdsSection: "194Z" }).error?.issues.map((i) => i.path[0])).toEqual(["tdsSection"]);
    expect(Object.fromEntries(seed.flatMap((s) => ("tdsSection" in s ? [[s.id, s.tdsSection]] : [])))).toEqual({
      "sup-shree": "194Q",
      "sup-kavya": "194C",
      "sup-metro": "194Q",
      "sup-packcraft": "194Q",
      "sup-threadline": "194C",
    });
  });
});
