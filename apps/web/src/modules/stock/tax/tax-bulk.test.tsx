import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { toast } from "@enzi/ui";

import { TaxPage } from "./tax-page";
import { hsnRepo } from "./data";
import { styleRepo } from "../styles/data";
import { departmentRepo } from "../product-setup/data";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});
const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<TaxPage />, { wrapper: AppProviders });
};
const fill = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
const pick = async (label: string, option: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const tick = async (...codes: string[]) => {
  for (const c of codes) fireEvent.click(await screen.findByRole("checkbox", { name: `Select ${c}` }));
};
const history = async (code: string) => (await hsnRepo.list({ pageSize: 100 })).items.find((c) => c.code === code)!.rates;

describe("Bulk rate change", () => {
  it("shows the action for ticked codes and a preview, then applies with the toast", async () => {
    as("usr-farah");
    await tick("6109", "6110");
    fireEvent.click(screen.getByRole("button", { name: "Change rate for 2 codes" }));
    fill("Starts on", "2027-04-01");
    await pick("GST rate", "5%");
    const preview = screen.getByRole("table", { name: "Rate change preview" });
    expect(within(preview).getAllByRole("row")).toHaveLength(3);
    expect(within(preview).getByText("6110")).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Rate change preview" })).getAllByText("5%")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("2 HSN codes change to 5% from 1 Apr 2027."));
    expect(await screen.findAllByText("5% from 1 Apr 2027")).toHaveLength(2);
    expect(await history("6109")).toHaveLength(2);
  });

  it("refuses today and replaces the same date", async () => {
    as("usr-farah");
    await tick("6109", "6110");
    fireEvent.click(screen.getByRole("button", { name: "Change rate for 2 codes" }));
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    fill("Starts on", iso);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText(/A new rate starts tomorrow at the earliest/)).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(await history("6109")).toHaveLength(1);

    fill("Starts on", "2027-04-01");
    await pick("GST rate", "5%");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole("button", { name: "Change rate for 2 codes" }));
    fill("Starts on", "2027-04-01");
    await pick("GST rate", "18%");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(2));
    const rates = await history("6109");
    expect(rates).toHaveLength(2);
    expect(rates[1].rule).toEqual({ kind: "flat", rate: 18 });
  });

  it("shows no ticks and no actions to a store user", async () => {
    as("usr-anil");
    await screen.findByText("6109");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Move styles" })).toBeNull();
  });
});

describe("Move styles", () => {
  const open = async () => {
    as("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Move styles" }));
    await screen.findByRole("dialog");
  };

  it("previews and moves 6109 to 6105 in Men tops; the material keeps 6109", async () => {
    await open();
    await pick("From HSN code", /^6109/);
    await pick("To HSN code", /^6105/);
    await pick("Department", "Men tops");
    const preview = screen.getByRole("table", { name: "Move preview" });
    expect(within(preview).getAllByRole("row")).toHaveLength(5);
    expect(within(preview).getAllByText("6109 → 6105")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("3 styles and 1 department now use HSN 6105."));
    const styles = (await styleRepo.list({ pageSize: 100 })).items;
    expect(styles.filter((s) => ["sty-pulse-tank", "sty-stride-long-sleeve", "sty-classic-tee"].includes(s.id) && s.hsn === "6105")).toHaveLength(3);
    expect(styles.filter((s) => s.hsn === "6109")).toHaveLength(4);
    const dep = (await departmentRepo.list({ pageSize: 100 })).items.find((d) => d.id === "dep-men-tops")!;
    expect(dep.hsn).toBe("6105");
  });

  it("refuses the same code and an empty plan", async () => {
    await open();
    await pick("From HSN code", /^6109/);
    await pick("To HSN code", /^6109/);
    expect(await screen.findByText("Pick a different HSN code to move to.")).toBeInTheDocument();
    await pick("To HSN code", /^6114|^4202/);
    await pick("From HSN code", /^4202/);
    await pick("To HSN code", /^6109/);
    await pick("Department", "Men tops");
    expect(await screen.findByText("Nothing uses HSN 4202 in this choice.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(toast).not.toHaveBeenCalled();
  });
});
