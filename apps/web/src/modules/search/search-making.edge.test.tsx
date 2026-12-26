import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { Topbar } from "@/src/shell/topbar";

/** Edge cases for S5.18 in the top-bar box: making groups load, render and open their views. */

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const KEYS = { packs: "enzi:v1:tech-packs", orders: "enzi:v1:production-orders", inspections: "enzi:v1:inspections" };
const box = () => screen.getByRole("searchbox", { name: /^Search/ });
/** The search loads on first use: focus the box and wait for the loaded one to take its place. */
const show = async (userId = "usr-sujith") => {
  localStorage.setItem(SESSION_KEY, userId);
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

describe("the top-bar box loads Making records", () => {
  it("a style name shows Styles, Tech packs and Production orders headings", async () => {
    await show();
    type("pace tee");
    const l = await list();
    await waitFor(() => expect(within(l).getByText("Tech packs")).toBeInTheDocument());
    expect(within(l).getByText("Production orders")).toBeInTheDocument();
    expect(within(l).getByRole("option", { name: /TP-000002/ })).toBeInTheDocument();
    expect(within(l).getByRole("option", { name: /PRD-000004/ })).toBeInTheDocument();
  });

  it("shows the pack subtitle with 'In review' wording and no stray characters", async () => {
    await show();
    type("tp-000004");
    const opt = await within(await list()).findByRole("option", { name: /TP-000004/ });
    expect(opt.textContent).toContain("Shift Hoodie v1 · In review");
    expect(opt.textContent).not.toMatch(/�|undefined|in-review/);
  });

  it("clicking a tech pack opens its making view", async () => {
    await show();
    type("TP-000001");
    fireEvent.click(await within(await list()).findByRole("option", { name: /TP-000001/ }));
    expect(push).toHaveBeenCalledWith("/making/tech-packs/view?id=tp-pace-tee-v1");
  });

  it("clicking a production order opens its making view", async () => {
    await show();
    type("prd-000002");
    fireEvent.click(await within(await list()).findByRole("option", { name: /PRD-000002/ }));
    expect(push).toHaveBeenCalledWith("/making/production-orders/view?id=prd-000002");
  });

  it("INS-000007 shows 'Mill · Shree Textiles Surat' and opens the inspection", async () => {
    await show();
    type("ins-000007");
    const opt = await within(await list()).findByRole("option", { name: /INS-000007/ });
    expect(opt.textContent).toContain("Mill · Shree Textiles Surat");
    expect(opt.textContent).not.toMatch(/loc-|�/);
    fireEvent.click(opt);
    expect(push).toHaveBeenCalledWith("/making/inspections/view?id=ins-000007");
  });

  it("CA-000002 shows its status and problem, and opens that action", async () => {
    await show();
    type("ca-000002");
    const opt = await within(await list()).findByRole("option", { name: /CA-000002/ });
    expect(opt.textContent).toContain("Open · INS-000002 failed. Waistband stitching skipped");
    fireEvent.click(opt);
    expect(push).toHaveBeenCalledWith("/making/actions/view?id=ca-000002");
  });

  it("'ins-0000' renders at most five inspections", async () => {
    await show();
    type("ins-0000");
    const l = await list();
    await waitFor(() => expect(within(l).getAllByRole("option", { name: /INS-0000/ }).length).toBe(5));
    expect(within(l).queryByRole("option", { name: /INS-000002/ })).not.toBeInTheDocument();
  });

  it.each(["usr-aditi", "usr-kabir", "usr-meera", "usr-anil"])("%s sees production orders", async (id) => {
    await show(id);
    type("prd-000001");
    expect(await within(await list()).findByRole("option", { name: /PRD-000001/ })).toBeInTheDocument();
  });

  it.each(["usr-farah", "usr-rajesh", "usr-priya", "usr-neha"])("%s sees no making group", async (id) => {
    await show(id);
    type("prd-000001");
    // Let the debounce and stores settle, then check nothing from making is listed.
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByText("Production orders")).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /PRD-000001/ })).not.toBeInTheDocument();
  });

  it("empty making stores: no making headings for a style query", async () => {
    localStorage.setItem(KEYS.packs, "[]");
    localStorage.setItem(KEYS.orders, "[]");
    localStorage.setItem(KEYS.inspections, "[]");
    await show();
    type("pace tee");
    const l = await list();
    await waitFor(() => expect(within(l).getByText("Styles")).toBeInTheDocument());
    expect(within(l).queryByText("Tech packs")).not.toBeInTheDocument();
    expect(within(l).queryByText("Production orders")).not.toBeInTheDocument();
  });

  it("whitespace only: no results list", async () => {
    await show();
    type("   ");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByRole("listbox", { name: "Search results" })).not.toBeInTheDocument();
  });
});
