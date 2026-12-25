import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { Topbar } from "@/src/shell/topbar";
import { materialRepo } from "@/src/modules/buying/materials/data";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { quoteRepo } from "@/src/modules/buying/quotes/data";
import { requisitionRepo } from "@/src/modules/buying/requisitions/data";
import { sampleRepo } from "@/src/modules/buying/samples/data";
import { supplierRepo } from "@/src/modules/buying/suppliers/data";

import { searchAll, type SearchData } from "./search";

const FOUNDER = { role: "founder" as const, status: "active" as const };

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

/** The same records the box searches, read straight from the stores. */
const seedSearchData = async (): Promise<SearchData> => {
  const all = { pageSize: 1000 };
  const [pos, suppliers, materials, requisitions, rfqs, samples] = await Promise.all([
    poRepo.list(all),
    supplierRepo.list(all),
    materialRepo.list(all),
    requisitionRepo.list(all),
    quoteRepo.list(all),
    sampleRepo.list(all),
  ]);
  return { pos: pos.items, suppliers: suppliers.items, materials: materials.items, requisitions: requisitions.items, rfqs: rfqs.items as SearchData["rfqs"], samples: samples.items };
};

const box = () => screen.getByRole("searchbox", { name: /^Search/ });
/** The search loads on first use: focus the box and wait for the loaded one to take its place. */
const show = async (extra?: React.ReactNode) => {
  const view = render(
    <>
      <Topbar onMenu={() => {}} />
      {extra}
    </>,
    { wrapper: AppProviders },
  );
  const first = box();
  act(() => first.focus());
  await waitFor(() => expect(box()).not.toBe(first), { timeout: 10_000 });
  act(() => box().blur());
  return view;
};
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const options = () => screen.getAllByRole("option");
const selected = () => options().findIndex((o) => o.getAttribute("aria-selected") === "true");
const key = (k: string) => fireEvent.keyDown(box(), { key: k });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("debounce", () => {
  it("shows nothing for results until 200 ms after the last keystroke", async () => {
    await show();
    await screen.findByRole("searchbox");
    vi.useFakeTimers();
    type("shr");
    act(() => vi.advanceTimersByTime(150));
    type("shree");
    act(() => vi.advanceTimersByTime(150));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByText("Looking…")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(60));
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("a new query never shows the previous query's list while it waits", async () => {
    await show();
    type("shree");
    await screen.findByRole("listbox");
    type("metro");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByText("Looking…")).toBeInTheDocument();
  });

  it("Enter while the new query is still waiting opens the first match of the new text, never the old one", async () => {
    await show();
    type("shree");
    await screen.findByRole("listbox");
    const d = await seedSearchData();
    const oldHrefs = searchAll(d, "shree", FOUNDER).map((r) => r.href);
    const [first] = searchAll(d, "Metro Trims", FOUNDER);
    expect(first).toBeDefined();
    expect(oldHrefs).not.toContain(first.href);
    type("Metro Trims");
    expect(screen.getByText("Looking…")).toBeInTheDocument();
    key("Enter");
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(first.href);
    for (const h of oldHrefs) expect(push).not.toHaveBeenCalledWith(h);
  });

  it("Enter while a new query with no match is still waiting navigates nowhere and says nothing matches", async () => {
    await show();
    type("shree");
    await screen.findByRole("listbox");
    type("zzqx-no-such-thing");
    expect(screen.getByText("Looking…")).toBeInTheDocument();
    key("Enter");
    expect(push).not.toHaveBeenCalled();
    expect(await screen.findByText(/^Nothing matches “zzqx-no-such-thing”/)).toBeInTheDocument();
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

describe("matching in the box", () => {
  it("is case-insensitive", async () => {
    await show();
    type("SHREE");
    expect(within(await screen.findByRole("listbox")).getByText("Suppliers")).toBeInTheDocument();
  });

  it.each([".*", "(", "[", "\\"])("the query %j does not crash: it lists literal matches or says nothing matches", async (q) => {
    await show();
    type(q);
    await waitFor(() => expect(screen.queryByText("Looking…")).toBeNull());
    expect(screen.queryByRole("listbox") ?? screen.getByText(/^Nothing matches/)).toBeInTheDocument();
  });

  it.each(["", " ", "     "])("the empty or whitespace query %j shows no popover", async (q) => {
    await show();
    type("x");
    type(q);
    box().focus();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByText("Looking…")).toBeNull();
    expect(screen.queryByText(/Nothing matches/)).toBeNull();
  });

  it("at most five rows per group", async () => {
    await show();
    type("PO-");
    const list = await screen.findByRole("listbox");
    // Only the purchase-order group (option ids end in "-po-<id>"); arrival sub-lines also carry PO numbers.
    const orderRows = within(list).getAllByRole("option").filter((o) => /-po-[^-]/.test(o.id));
    expect(orderRows.length).toBeGreaterThan(0);
    expect(orderRows.length).toBeLessThanOrEqual(5);
    expect(within(list).getAllByText("Orders")).toHaveLength(1);
  });
});

describe("keyboard", () => {
  it("ArrowDown at the last option stays on a valid option (stops or wraps)", async () => {
    await show();
    type("PO-IN-0002");
    await screen.findByRole("listbox");
    const n = options().length;
    for (let i = 0; i < n + 3; i++) key("ArrowDown");
    expect([0, n - 1]).toContain(selected());
    expect(options().filter((o) => o.getAttribute("aria-selected") === "true")).toHaveLength(1);
  });

  it("ArrowUp at the first option stays on a valid option (stops or wraps)", async () => {
    await show();
    type("PO-IN-0002");
    await screen.findByRole("listbox");
    const n = options().length;
    key("ArrowUp");
    expect([0, n - 1]).toContain(selected());
  });

  it("Enter opens the selected one, not always the first", async () => {
    await show();
    type("PO-IN-0002");
    await screen.findByRole("listbox");
    key("ArrowDown");
    key("ArrowDown");
    const id = options()[2].textContent!.match(/PO-IN-\d+/)![0].toLowerCase();
    key("Enter");
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(`/buying/purchase-orders/view?id=${id}`);
  });

  it("Esc closes without navigating, and a following Enter does not navigate either", async () => {
    await show();
    type("shree");
    await screen.findByRole("listbox");
    key("Escape");
    expect(screen.queryByRole("listbox")).toBeNull();
    key("Enter");
    expect(push).not.toHaveBeenCalled();
    expect(box()).toHaveValue("shree");
  });

  it("ArrowDown after Esc opens the list again", async () => {
    await show();
    type("shree");
    await screen.findByRole("listbox");
    key("Escape");
    key("ArrowDown");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("arrows with no results do nothing", async () => {
    await show();
    type("qqqqq");
    await screen.findByText(/Nothing matches/);
    key("ArrowDown");
    key("ArrowUp");
    key("Enter");
    expect(push).not.toHaveBeenCalled();
  });

  it("a mouse-down outside closes the list without navigating", async () => {
    await show(<p>outside</p>);
    type("shree");
    await screen.findByRole("listbox");
    fireEvent.mouseDown(screen.getByText("outside"));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("'/' focuses the search", () => {
  it("from the page body, and the '/' is not typed", async () => {
    await show();
    const notPrevented = fireEvent.keyDown(document.body, { key: "/" });
    expect(box()).toHaveFocus();
    expect(notPrevented).toBe(false);
  });

  it.each([
    ["an input", <input key="i" aria-label="other" />],
    ["a textarea", <textarea key="t" aria-label="other" />],
  ])("not while typing in %s", async (_, el) => {
    await show(el);
    const other = screen.getByLabelText("other");
    other.focus();
    const notPrevented = fireEvent.keyDown(other, { key: "/" });
    expect(other).toHaveFocus();
    expect(notPrevented).toBe(true);
  });

  it("not while typing in a contenteditable", async () => {
    await show(<div aria-label="other" contentEditable suppressContentEditableWarning tabIndex={0} />);
    const other = screen.getByLabelText("other");
    other.focus();
    expect(fireEvent.keyDown(other, { key: "/" })).toBe(true);
    expect(box()).not.toHaveFocus();
  });

  it("typing '/' inside the search box itself is allowed", async () => {
    await show();
    box().focus();
    expect(fireEvent.keyDown(box(), { key: "/" })).toBe(true);
  });

  it("other keys on the body do not steal focus", async () => {
    await show();
    fireEvent.keyDown(document.body, { key: "a" });
    expect(box()).not.toHaveFocus();
  });
});
