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

describe("top-bar search", () => {
  beforeEach(() => {
    localStorage.clear();
    push.mockClear();
  });

  it("lists matches as you type, grouped, after a short pause", async () => {
    await show();
    type("000212");
    expect(screen.queryByRole("listbox")).toBeNull();
    const list = await screen.findByRole("listbox", { name: "Search results" });
    expect(within(list).getByText("Orders")).toBeInTheDocument();
    expect(within(list).getByRole("option", { name: /PO-IN-000212/ })).toBeInTheDocument();
  });

  it("finds suppliers, materials, requisitions, quote requests and samples too", async () => {
    await show();
    type("jersey");
    const list = await screen.findByRole("listbox");
    for (const group of ["Orders", "Materials", "Requisitions", "Samples"]) expect(within(list).getByText(group)).toBeInTheDocument();
    type("shree");
    await waitFor(() => expect(within(screen.getByRole("listbox")).getByText("Suppliers")).toBeInTheDocument());
    expect(within(screen.getByRole("listbox")).getByText("Quote requests")).toBeInTheDocument();
  });

  it("Enter opens the first result; arrows move the choice", async () => {
    await show();
    type("PO-IN-0002");
    await screen.findByRole("listbox");
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    const options = screen.getAllByRole("option");
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    expect(box()).toHaveAttribute("aria-activedescendant", options[1].id);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/buying\/purchase-orders\//));
    expect(box()).toHaveValue("");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("a click opens that result", async () => {
    await show();
    type("Metro Trims");
    fireEvent.click(await screen.findByRole("option", { name: /Metro Trims.*India · trims/ }));
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/buying\/suppliers\//));
  });

  it("Esc closes the list without opening anything", async () => {
    await show();
    type("shree");
    await screen.findByRole("listbox");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(box()).toHaveValue("shree");
  });

  it("Enter before the results have appeared searches at once and opens the first match", async () => {
    await show();
    await screen.findByRole("searchbox", { name: /^Search/ });
    await new Promise((r) => setTimeout(r, 100)); // let the lists load
    type("PO-IN-000212");
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/buying\/purchase-orders\//));
  });

  it("Enter before the results with no match shows the no-match line", async () => {
    await show();
    await new Promise((r) => setTimeout(r, 100));
    type("qqqqq");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(screen.getByText(/Nothing matches “qqqqq”/)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("says so when nothing matches, and Enter then does nothing", async () => {
    await show();
    type("qqqqq");
    expect(await screen.findByText(/Nothing matches “qqqqq”/)).toBeInTheDocument();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(push).not.toHaveBeenCalled();
  });

  it("clearing the box closes the list, and / still focuses it", async () => {
    await show();
    type("shree");
    await screen.findByRole("listbox");
    type("");
    expect(screen.queryByRole("listbox")).toBeNull();
    box().blur();
    fireEvent.keyDown(document.body, { key: "/" });
    expect(box()).toHaveFocus();
  });
});
