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

describe("the top-bar box loads Warehouse records", () => {
  it("finds a seeded arrival by a lower-case number and opens its view", async () => {
    await show();
    type("arr-000001");
    const l = await list();
    expect(within(l).getByText("Arrivals")).toBeInTheDocument();
    fireEvent.click(within(l).getByRole("option", { name: /ARR-000001/ }));
    expect(push).toHaveBeenCalledWith("/warehouse/arrivals/view?id=arr-seed-1");
  });

  it("a seeded PO number shows the order and its arrival under two headings", async () => {
    await show();
    type("PO-IN-000211");
    const l = await list();
    expect(within(l).getByText("Orders")).toBeInTheDocument();
    expect(within(l).getByText("Arrivals")).toBeInTheDocument();
    expect(within(l).getByRole("option", { name: /ARR-000001/ })).toBeInTheDocument();
  });

  it("finds a seeded LR number partially", async () => {
    await show();
    type("gati-558");
    expect(within(await list()).getByRole("option", { name: /ARR-000002/ })).toBeInTheDocument();
  });

  it("finds seeded bins by code with their place, whole pieces and no undefined/NaN", async () => {
    await show();
    type("a-02-0");
    const l = await list();
    expect(within(l).getByText("Bins")).toBeInTheDocument();
    const bins = within(l).getAllByRole("option").filter((o) => /-bin-/.test(o.id));
    expect(bins.length).toBeGreaterThan(0);
    expect(bins.length).toBeLessThanOrEqual(5);
    for (const b of bins) {
      expect(b.textContent).toMatch(/\d+ pieces?/);
      expect(b.textContent).not.toMatch(/undefined|NaN/);
    }
    expect(bins.some((b) => /Bhiwandi warehouse/.test(b.textContent ?? ""))).toBe(true);
  });

  it("clicking a bin opens its place", async () => {
    await show();
    type("A-02-03");
    const l = await list();
    const bin = within(l).getAllByRole("option").find((o) => /Bhiwandi warehouse/.test(o.textContent ?? ""))!;
    fireEvent.click(bin);
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/stock\/locations\/view\?id=/)));
  });
});
