import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { styleRepo } from "@/src/modules/stock/styles/data";

import { productionOrderRepo } from "./data";
import { ProductionOrderForm } from "./form";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const ALT = {
  name: "Embroidered",
  stages: [
    { name: "cut", mode: "in-house" as const },
    { name: "embroidery", mode: "job-work" as const },
    { name: "stitch", mode: "in-house" as const },
    { name: "finish", mode: "in-house" as const },
    { name: "pack", mode: "in-house" as const },
  ],
};

const withAlternate = () => styleRepo.update("sty-pace-tee", { altStages: ALT });
const form = () => {
  localStorage.setItem(SESSION_KEY, "usr-aditi");
  return render(<ProductionOrderForm po="po-in-000222" line="po-in-000222-l1" />, { wrapper: AppProviders });
};
const pickOption = async (combo: string, option: string | RegExp) => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name: combo }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  const hit = (await screen.findAllByRole("option")).find((o) => (typeof option === "string" ? o.textContent === option : option.test(o.textContent ?? "")));
  expect(hit, String(option)).toBeDefined();
  fireEvent.click(hit!);
};
const options = async (combo: string) => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name: combo }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  const all = (await screen.findAllByRole("option")).map((o) => o.textContent);
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  return all;
};

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});

describe("Plan production: stage list and made for", () => {
  it("offers one stage list for a style without an alternate and defaults to Stock", async () => {
    await styleRepo.update("sty-pace-tee", { altStages: undefined }); // the seed gives Pace Tee "With embroidery"
    form();
    expect(await options("Stage list")).toEqual(["Standard (cut, stitch, finish, pack)"]);
    expect(screen.getByRole("combobox", { name: "Made for" })).toHaveTextContent("Stock");
    expect(screen.queryByRole("combobox", { name: "Customer order" })).toBeNull();
  });

  it("offers the alternate list, labels its dates by stage, and resets edited dates on a switch", async () => {
    await withAlternate();
    form();
    expect(await options("Stage list")).toEqual(["Standard (cut, stitch, finish, pack)", "Embroidered (cut, embroidery, stitch, finish, pack)"]);
    fireEvent.change(screen.getByLabelText("Cut"), { target: { value: "2026-12-01" } });
    expect(screen.getByLabelText("Cut")).toHaveValue("2026-12-01");
    expect(screen.queryByLabelText("Embroidery")).toBeNull();
    await pickOption("Stage list", /^Embroidered/);
    expect(await screen.findByLabelText("Embroidery")).toBeInTheDocument();
    expect(screen.getByLabelText("Cut")).not.toHaveValue("2026-12-01");
    expect(screen.getByLabelText("Final inspection")).toBeInTheDocument();
    expect(screen.getByLabelText("Ex-factory")).toHaveValue("2027-01-05");
  });

  it("refuses Customer order with none chosen, then stores the stage list, supply and order, once on a double click", async () => {
    await withAlternate();
    form();
    await pickOption("Stage list", /^Embroidered/);
    await pickOption("Made for", "Customer order");
    const save = screen.getByRole("button", { name: "Plan production" });
    fireEvent.click(save);
    expect(await screen.findByText("Choose the customer order this is made for.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();

    expect((await options("Customer order")).sort()).toEqual(["ENZ-100239", "ENZ-100245"]);
    await pickOption("Customer order", "ENZ-100245");
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(push).toHaveBeenCalled());
    const all = (await productionOrderRepo.list({ pageSize: 100 })).items;
    expect(all).toHaveLength(5);
    const made = all.find((o) => o.number === "PRD-000005")!;
    expect(made.stages?.map((s) => s.name)).toEqual(["cut", "embroidery", "stitch", "finish", "pack"]);
    expect(made.supply).toBe("to-order");
    expect(made.salesOrderId).toBe("ord-seed-16");
    expect(made.plan.embroidery).toBeDefined();
  });
});
