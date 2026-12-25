import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { Topbar } from "@/src/shell/topbar";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const box = () => screen.getByRole("searchbox", { name: /^Search/ });
/** The search loads on first use: focus the box and wait for the loaded one to take its place. */
const show = async () => {
  const view = render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
  const first = box();
  act(() => first.focus());
  await waitFor(() => expect(box()).not.toBe(first), { timeout: 10_000 });
  act(() => box().blur());
  return view;
};
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const list = () => screen.findByRole("listbox", { name: "Search results" });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});

describe("the top-bar box loads Selling records", () => {
  it("finds a seeded web order by a partial number in lower case (first seed)", async () => {
    await show();
    type("enz-100230");
    const l = await list();
    expect(within(l).getByText("Sales orders")).toBeInTheDocument();
    expect(within(l).getByRole("option", { name: /ENZ-100230/ })).toBeInTheDocument();
  });

  it("finds a shipped-seed order too (second seed)", async () => {
    await show();
    type("ENZ-100269");
    expect(within(await list()).getByRole("option", { name: /ENZ-100269/ })).toBeInTheDocument();
  });

  it("a spaced phone finds both orders and the customer, under separate headings", async () => {
    await show();
    type("98000 10003");
    const l = await list();
    expect(within(l).getByText("Sales orders")).toBeInTheDocument();
    expect(within(l).getByText("Customers")).toBeInTheDocument();
    expect(within(l).getAllByRole("option", { name: /Kabir Malhotra/ }).length).toBeGreaterThan(0);
    expect(within(l).getByRole("option", { name: /ENZ-100230/ })).toBeInTheDocument();
  });

  it("finds a seeded web tax invoice by its dashed number", async () => {
    await show();
    type("MH-W-2627");
    const l = await list();
    expect(within(l).getByText("Tax invoices")).toBeInTheDocument();
    expect(within(l).getAllByRole("option").filter((o) => /MH-W-2627/.test(o.textContent ?? "")).length).toBe(5);
  });

  it("finds a store tax invoice from the second invoice seed", async () => {
    await show();
    type("KA-IN-2627-00007");
    expect(within(await list()).getByRole("option", { name: /KA-IN-2627-00007/ })).toBeInTheDocument();
  });

  it("Enter on till receipt BD-R-0007 opens the sale view", async () => {
    await show();
    type("BD-R-0007");
    const l = await list();
    expect(within(l).getByText("Till receipts")).toBeInTheDocument();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/selling/sales/view?id=sale-seed-20");
  });

  it("a Buying PO and a Selling match each keep their own heading", async () => {
    await show();
    type("000");
    const l = await list();
    expect(within(l).getAllByText("Orders")).toHaveLength(1);
    expect(within(l).getAllByText("Sales orders")).toHaveLength(1);
  });

  it("no option text says 'undefined'", async () => {
    await show();
    for (const q of ["ENZ", "98000", "2627", "BD-R"]) {
      type(q);
      await waitFor(() => expect(screen.queryByText("Looking…")).toBeNull());
      for (const o of within(await list()).getAllByRole("option")) expect(o.textContent).not.toMatch(/undefined/);
    }
  });
});
