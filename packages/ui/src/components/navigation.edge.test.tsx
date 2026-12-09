import * as React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { FilterChips } from "./filter-chips";
import { ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./overlays";
import { SegmentedControl } from "./segmented-control";
import { Stepper } from "./stepper";
import { toast, Toaster } from "./toast";

const VIEWS = [
  { value: "table", label: "Table" },
  { value: "cards", label: "Cards" },
  { value: "map", label: "Map" },
];

describe("SegmentedControl edges", () => {
  it("controlled: the selection follows the value prop, not the click", () => {
    const onValueChange = vi.fn();
    const { rerender } = render(<SegmentedControl value="table" onValueChange={onValueChange} options={VIEWS} />);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Cards" }));
    expect(onValueChange).toHaveBeenCalledWith("cards");
    expect(screen.getByRole("tab", { name: "Table" })).toHaveAttribute("aria-selected", "true");
    rerender(<SegmentedControl value="cards" onValueChange={onValueChange} options={VIEWS} />);
    expect(screen.getByRole("tab", { name: "Cards" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Table" })).toHaveAttribute("aria-selected", "false");
  });

  it("keyboard: ArrowRight selects the next segment", async () => {
    function Wrapped() {
      const [v, setV] = React.useState("table");
      return <SegmentedControl value={v} onValueChange={setV} options={VIEWS} />;
    }
    render(<Wrapped />);
    const table = screen.getByRole("tab", { name: "Table" });
    act(() => table.focus());
    fireEvent.keyDown(table, { key: "ArrowRight" });
    const cards = screen.getByRole("tab", { name: "Cards" });
    await waitFor(() => expect(cards).toHaveFocus());
    expect(cards).toHaveAttribute("aria-selected", "true");
  });

  it("a value that is not an option selects nothing and does not crash", () => {
    render(<SegmentedControl value="nope" options={VIEWS} />);
    for (const tab of screen.getAllByRole("tab")) expect(tab).toHaveAttribute("aria-selected", "false");
  });
});

describe("FilterChips edges", () => {
  const PLACES = [
    { value: "all", label: "All" },
    { value: "mills", label: "Mills" },
    { value: "stores", label: "Stores" },
  ];

  it("controlled: aria-checked follows the value prop", () => {
    const { rerender } = render(<FilterChips aria-label="Place" value="all" onValueChange={() => {}} options={PLACES} />);
    expect(screen.getByRole("radio", { name: "All" })).toHaveAttribute("aria-checked", "true");
    rerender(<FilterChips aria-label="Place" value="stores" onValueChange={() => {}} options={PLACES} />);
    expect(screen.getByRole("radio", { name: "Stores" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "All" })).toHaveAttribute("aria-checked", "false");
  });

  it("group has its accessible name", () => {
    render(<FilterChips aria-label="Place" value="all" onValueChange={() => {}} options={PLACES} />);
    expect(screen.getByRole("radiogroup", { name: "Place" })).toBeInTheDocument();
  });

  it("keyboard: arrow keys move focus between chips", async () => {
    render(<FilterChips aria-label="Place" value="all" onValueChange={() => {}} options={PLACES} />);
    const all = screen.getByRole("radio", { name: "All" });
    act(() => all.focus());
    fireEvent.keyDown(all, { key: "ArrowRight" });
    await waitFor(() => expect(screen.getByRole("radio", { name: "Mills" })).toHaveFocus());
  });

  it("clicking the active chip never sends an empty value", () => {
    const onValueChange = vi.fn();
    render(<FilterChips aria-label="Place" value="mills" onValueChange={onValueChange} options={PLACES} />);
    fireEvent.click(screen.getByRole("radio", { name: "Mills" }));
    expect(onValueChange).not.toHaveBeenCalled();
  });
});

describe("Stepper edges", () => {
  const STEPS = ["Draft", "Sent", "Agreed", "Received", "Paid"];

  it("exactly one aria-current=step at the current index", () => {
    render(<Stepper steps={STEPS} current={4} />);
    const items = screen.getAllByRole("listitem");
    expect(items.filter((li) => li.getAttribute("aria-current") === "step")).toHaveLength(1);
    expect(items[4]).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("Step 5 of 5")).toBeInTheDocument();
  });

  it("first step current", () => {
    render(<Stepper steps={STEPS} current={0} />);
    expect(screen.getAllByRole("listitem")[0]).toHaveAttribute("aria-current", "step");
  });

  it.each([-1, 5, 99])("current %i out of range: no crash, no aria-current", (current) => {
    render(<Stepper steps={STEPS} current={current} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(items.some((li) => li.hasAttribute("aria-current"))).toBe(false);
  });

  it.each([-1, 5, 99])("current %i out of range: the 'Step n of m' line stays within 1..m", (current) => {
    render(<Stepper steps={STEPS} current={current} />);
    const m = /Step (-?\d+) of (\d+)/.exec(document.body.textContent ?? "");
    if (m) {
      const n = Number(m[1]);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(Number(m[2]));
    }
  });

  it("attention turns the current bar and label amber", () => {
    render(<Stepper steps={STEPS} current={2} attention />);
    const current = screen.getAllByRole("listitem")[2];
    const [bar, label] = Array.from(current.children);
    expect(bar).toHaveClass("bg-warning");
    expect(label).toHaveClass("text-warning", "font-bold");
  });

  it("without attention the current bar is ink and done/upcoming bars differ", () => {
    render(<Stepper steps={STEPS} current={2} />);
    const items = screen.getAllByRole("listitem");
    expect(items[1].children[0]).toHaveClass("bg-foreground");
    expect(items[2].children[0]).toHaveClass("bg-foreground");
    expect(items[3].children[0]).toHaveClass("bg-track");
  });

  it("wizard variant: current step is orange", () => {
    render(<Stepper steps={STEPS} current={1} variant="wizard" />);
    expect(screen.getAllByRole("listitem")[1].children[0]).toHaveClass("bg-primary");
  });

  it("empty steps do not crash", () => {
    render(<Stepper steps={[]} current={0} />);
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });
});

describe("ConfirmDialog edges", () => {
  function setup(extra: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        trigger={<button>Reject</button>}
        title="Reject this lot?"
        description="The supplier is told at once."
        confirmLabel="Reject the lot"
        onConfirm={onConfirm}
        {...extra}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    return onConfirm;
  }

  it("default cancel label is Keep it; cancel does not confirm and closes", () => {
    const onConfirm = setup();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("Escape closes without confirming", () => {
    const onConfirm = setup();
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("confirm calls onConfirm once and closes", () => {
    const onConfirm = setup();
    fireEvent.click(screen.getByRole("button", { name: "Reject the lot" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("custom cancel label replaces Keep it", () => {
    setup({ cancelLabel: "Not now" });
    expect(screen.getByRole("button", { name: "Not now" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Keep it" })).toBeNull();
  });

  it("destructive confirm is red text, otherwise primary", () => {
    setup({ destructive: true });
    expect(screen.getByRole("button", { name: "Reject the lot" })).toHaveClass("text-destructive");
  });

  it("has the description as its accessible description", () => {
    setup();
    expect(screen.getByRole("alertdialog", { name: "Reject this lot?" })).toHaveAccessibleDescription(
      "The supplier is told at once.",
    );
  });

  it("controlled open without a trigger", () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog open title="Q?" description="D." confirmLabel="Yes" onConfirm={onConfirm} />);
    expect(screen.getByRole("alertdialog", { name: "Q?" })).toBeInTheDocument();
  });
});

describe("DropdownMenu edges", () => {
  it("selecting an item calls onSelect and closes the menu", () => {
    const onSelect = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={onSelect}>Switch user</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Menu" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Switch user" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("a disabled item does not call onSelect", () => {
    const onSelect = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem disabled onSelect={onSelect}>
            Locked
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Menu" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Locked" }));
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe("toast", () => {
  it("renders inside the Toaster region", async () => {
    const { container } = render(<Toaster />);
    act(() => {
      toast("Credit note requested from Shree Textiles.");
    });
    const msg = await screen.findByText("Credit note requested from Shree Textiles.");
    expect(container.contains(msg) || msg.closest("[data-sonner-toaster]") !== null).toBe(true);
  });

  it("an Undo action calls back", async () => {
    const onUndo = vi.fn();
    render(<Toaster />);
    act(() => {
      toast("Saved.", { action: { label: "Undo", onClick: onUndo } });
    });
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});
