import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import * as realSearch from "@/src/modules/search/global-search";
import { searchAll } from "@/src/modules/search/search";

import { Topbar } from "./topbar";

/** Edge cases for E37.3: what happens to the top-bar box while its search is still loading, or cannot load. */

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/src/modules/search/search", async (orig) => {
  const real = await orig<typeof import("@/src/modules/search/search")>();
  return { ...real, searchAll: vi.fn(real.searchAll) };
});

const box = () => screen.getByRole<HTMLInputElement>("searchbox", { name: /^Search/ });
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const show = (extra?: React.ReactNode) =>
  render(
    <>
      <Topbar onMenu={() => {}} />
      {extra}
    </>,
    { wrapper: AppProviders },
  );

/** Holds the search code back until `arrive()`, or makes the download fail with `fail()`. */
function holdSearch() {
  let arrive!: () => void;
  let fail!: () => void;
  const gate = new Promise<void>((resolve, reject) => {
    arrive = resolve;
    fail = () => reject(new Error("ChunkLoadError"));
  });
  const asked = vi.fn();
  vi.doMock("@/src/modules/search/global-search", async () => {
    asked();
    await gate;
    return { ...realSearch };
  });
  return { arrive, fail, asked };
}
/** Lets the search in and waits until its own box has replaced the first one. */
const swap = async (search: ReturnType<typeof holdSearch>) => {
  const first = box();
  search.arrive();
  await waitFor(() => expect(box()).not.toBe(first));
};
const pause = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

let search: ReturnType<typeof holdSearch>;
beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(searchAll).mockClear();
  search = holdSearch();
});

describe("typing while the search loads", () => {
  it("text typed key by key arrives complete, with the cursor at its end, and is searched once", async () => {
    show();
    fireEvent.keyDown(document.body, { key: "/" });
    const whole = "PO-IN-000212";
    for (let i = 1; i <= whole.length; i++) type(whole.slice(0, i));
    await waitFor(() => expect(search.asked).toHaveBeenCalled());
    expect(box()).toHaveValue(whole);
    await swap(search);
    expect(box()).toHaveValue(whole);
    expect(box()).toHaveFocus();
    expect(box().selectionStart).toBe(whole.length);
    expect(await screen.findByRole("option", { name: /PO-IN-000212/ })).toBeInTheDocument();
    const searched = new Set(vi.mocked(searchAll).mock.calls.map(([, query]) => query).filter(Boolean));
    expect([...searched]).toEqual([whole]);
  });

  it("a box cleared again stays empty, opens nothing, and works afterwards", async () => {
    show();
    act(() => box().focus());
    type("shree");
    type("");
    await swap(search);
    await pause(300);
    expect(box()).toHaveValue("");
    expect(box()).toHaveFocus();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByText(/Looking…|Nothing matches/)).toBeNull();
    type("shree");
    expect(await screen.findByRole("listbox")).toBeInTheDocument();
  });

  it.each(["Escape", "Enter", "ArrowDown", "ArrowUp"])("%s keeps the text and the cursor and opens nothing; the keys work once loaded", async (key) => {
    show();
    act(() => box().focus());
    type("PO-IN-000212");
    fireEvent.keyDown(box(), { key });
    expect(box()).toHaveValue("PO-IN-000212");
    expect(box()).toHaveFocus();
    expect(push).not.toHaveBeenCalled();
    await swap(search);
    expect(box()).toHaveValue("PO-IN-000212");
    expect(box()).toHaveFocus();
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    await screen.findByRole("option", { name: /PO-IN-000212/ });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(push).toHaveBeenCalledExactlyOnceWith("/buying/purchase-orders/view?id=po-in-000212");
  });
});

describe("the focus while the search loads", () => {
  it("is not taken back from a field the person moved to, and the text stays", async () => {
    show(<input aria-label="other" />);
    act(() => box().focus());
    type("shree");
    act(() => screen.getByLabelText("other").focus());
    await swap(search);
    expect(screen.getByLabelText("other")).toHaveFocus();
    expect(box()).toHaveValue("shree");
  });

  it("a click elsewhere on the page keeps the results closed when they arrive, as it does once loaded", async () => {
    show(<input aria-label="other" />);
    act(() => box().focus());
    type("shree");
    const other = screen.getByLabelText("other");
    fireEvent.mouseDown(other);
    act(() => other.focus());
    await swap(search);
    await pause(300);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("/ typed in another field neither moves the cursor nor starts the load", async () => {
    show(<input aria-label="other" />);
    const other = screen.getByLabelText("other");
    act(() => other.focus());
    expect(fireEvent.keyDown(other, { key: "/" })).toBe(true);
    await pause(50);
    expect(other).toHaveFocus();
    expect(search.asked).not.toHaveBeenCalled();
  });
});

describe("the load itself", () => {
  it("the box looks and reads the same before and after", async () => {
    const { container } = show();
    const before = container.innerHTML;
    expect(box()).toHaveAttribute("placeholder", "Find a style, an order, a person — or ask Pavii");
    expect(screen.getByText("/").tagName).toBe("KBD");
    act(() => box().focus());
    await swap(search);
    expect(container.innerHTML).toBe(before);
  });

  it("after a failed load the box still takes text, and the next key tries again", async () => {
    // A rejected import() that nobody catches is only a console line in a browser, but it would stop this test run.
    const listeners = process.listeners("unhandledRejection");
    process.removeAllListeners("unhandledRejection");
    process.on("unhandledRejection", () => {});
    try {
      show();
      act(() => box().focus());
      await waitFor(() => expect(search.asked).toHaveBeenCalled());
      search.fail();
      await pause(50);
      type("PO-IN-00021");
      expect(box()).toHaveValue("PO-IN-00021");
      expect(box()).toHaveFocus();
      await pause(50);

      const second = holdSearch();
      type("PO-IN-000212");
      await waitFor(() => expect(second.asked).toHaveBeenCalled());
      await swap(second);
      expect(box()).toHaveFocus();
      expect(await screen.findByRole("option", { name: /PO-IN-000212/ })).toBeInTheDocument();
    } finally {
      process.removeAllListeners("unhandledRejection");
      for (const l of listeners) process.on("unhandledRejection", l);
    }
  });

  it("leaving the page while it loads breaks nothing", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { unmount } = show();
    act(() => box().focus());
    type("shree");
    await waitFor(() => expect(search.asked).toHaveBeenCalled());
    unmount();
    search.arrive();
    await pause(50);
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
