import { fireEvent, render, screen } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";

import { Topbar } from "./topbar";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const PLACEHOLDER = "Find a style, an order, a person — or ask Pavii";

const search = () => screen.getByPlaceholderText(PLACEHOLDER);

describe("Topbar", () => {
  it("renders the search input with the exact placeholder", () => {
    render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
    expect(screen.getByRole("searchbox", { name: /^Search/ })).toHaveAttribute("placeholder", PLACEHOLDER);
  });

  it("shows 'Online · all saved' as a status region", () => {
    render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
    expect(screen.getByRole("status")).toHaveTextContent("Online · all saved");
  });

  it("pressing / on the body focuses the search", () => {
    render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
    expect(search()).not.toHaveFocus();
    fireEvent.keyDown(document.body, { key: "/" });
    expect(search()).toHaveFocus();
  });

  it("prevents the default so / is not typed into the box", () => {
    render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
    const ev = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  it("other keys do not focus the search", () => {
    render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
    for (const key of ["?", "s", "Enter", "Slash"]) fireEvent.keyDown(document.body, { key });
    expect(search()).not.toHaveFocus();
  });

  it.each([
    ["input", () => document.createElement("input")],
    ["textarea", () => document.createElement("textarea")],
    ["select", () => document.createElement("select")],
    [
      "contenteditable",
      () => {
        const d = document.createElement("div");
        d.setAttribute("contenteditable", "true");
        return d;
      },
    ],
  ])("pressing / while typing in a %s does not steal focus", (_n, make) => {
    render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
    const el = make();
    document.body.appendChild(el);
    el.focus();
    const ev = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    expect(search()).not.toHaveFocus();
    expect(ev.defaultPrevented).toBe(false);
    el.remove();
  });

  it("pressing / inside a child of a contenteditable does not steal focus", () => {
    render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
    const d = document.createElement("div");
    d.setAttribute("contenteditable", "true");
    const span = document.createElement("span");
    d.appendChild(span);
    document.body.appendChild(d);
    fireEvent.keyDown(span, { key: "/" });
    expect(search()).not.toHaveFocus();
    d.remove();
  });

  it("pressing / inside the search itself keeps the character (not prevented)", () => {
    render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
    search().focus();
    const ev = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    search().dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(search()).toHaveFocus();
  });

  it("removes the key listener on unmount", () => {
    const { unmount } = render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
    unmount();
    const ev = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    expect(() => document.body.dispatchEvent(ev)).not.toThrow();
    expect(ev.defaultPrevented).toBe(false);
  });

  it("menu button calls onMenu", () => {
    const onMenu = vi.fn();
    render(<Topbar onMenu={onMenu} />, { wrapper: AppProviders });
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(onMenu).toHaveBeenCalledTimes(1);
  });
});
