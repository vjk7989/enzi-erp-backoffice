import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { materialRepo } from "./data";
import { MaterialForm } from "./material-form";
import { MaterialsList } from "./materials-list";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);

beforeEach(() => {
  resetAll();
  push.mockClear();
  toast.mockClear();
});

describe("Materials list", () => {
  it("lists materials with sample rule and preferred supplier, and filters by kind", async () => {
    ui(<MaterialsList />);
    expect((await screen.findAllByText("Needs approval")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Shree Textiles Surat").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "New material" })).toHaveAttribute("href", "/buying/materials/new");
    fireEvent.click(screen.getByRole("radio", { name: "Packaging" }));
    await waitFor(() => expect(screen.queryByText("Needs approval")).not.toBeInTheDocument());
    expect(screen.getByText(/of 42 materials/)).toBeInTheDocument();
  });
});

describe("Material form", () => {
  it("saves an edit, clears a blank optional field, and toasts", async () => {
    ui(<MaterialForm id="mat-jer-ember" />);
    expect(await screen.findByDisplayValue("FAB-JER-EMB")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Weight in GSM"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save material" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    expect(toast).toHaveBeenCalledWith("Single jersey 180 gsm is saved.");
    expect((await materialRepo.get("mat-jer-ember"))?.gsm).toBeUndefined();
  });

  it("refuses a negative GSM", async () => {
    ui(<MaterialForm id="mat-jer-ember" />);
    await screen.findByDisplayValue("FAB-JER-EMB");
    fireEvent.change(screen.getByLabelText("Weight in GSM"), { target: { value: "-4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save material" }));
    expect(await screen.findByText(/Too small|greater than/i)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});
