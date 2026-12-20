import { fireEvent, render, screen } from "@testing-library/react";

import { SelectFilter } from "./select-filter";

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

const trigger = () => screen.getByRole("combobox", { name: "Country" });
const open = () => fireEvent.keyDown(trigger(), { key: "ArrowDown" });
const optionTexts = () => screen.getAllByRole("option").map((o) => o.textContent);

describe("SelectFilter edges (E30.3)", () => {
  it("AC3 empty options: only the all item is listed", () => {
    render(<SelectFilter label="Country" allLabel="All countries" options={[]} value="all" onValueChange={() => {}} />);
    expect(trigger()).toHaveTextContent("All countries");
    open();
    expect(optionTexts()).toEqual(["All countries"]);
  });

  it("AC3 mixed string and {value,label} options keep their order after the all item", () => {
    render(
      <SelectFilter
        label="Country"
        allLabel="All"
        options={["Peru", { value: "in", label: "India" }, "Chile"]}
        value="in"
        onValueChange={() => {}}
      />,
    );
    // Selected value shows its label, not its value.
    expect(trigger()).toHaveTextContent("India");
    open();
    expect(optionTexts()).toEqual(["All", "Peru", "India", "Chile"]);
  });

  it("AC3 an option whose value is literally 'all' is listed twice and both send 'all' (pinned: it does not replace the all item)", () => {
    const spy = vi.fn();
    render(
      <SelectFilter
        label="Country"
        allLabel="All countries"
        options={[{ value: "all", label: "Everything" }, "India"]}
        value="India"
        onValueChange={spy}
      />,
    );
    open();
    expect(optionTexts()).toEqual(["All countries", "Everything", "India"]);
    fireEvent.click(screen.getByRole("option", { name: "Everything" }));
    expect(spy).toHaveBeenCalledWith("all");
  });

  it("duplicate option values render both items and selecting one sends the shared value", () => {
    const spy = vi.fn();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<SelectFilter label="Country" allLabel="All" options={["India", "India"]} value="all" onValueChange={spy} />);
    open();
    const india = screen.getAllByRole("option", { name: "India" });
    expect(india).toHaveLength(2);
    fireEvent.click(india[1]);
    expect(spy).toHaveBeenCalledWith("India");
    err.mockRestore();
  });

  it("a value not in the options renders without crashing and shows no label", () => {
    render(<SelectFilter label="Country" allLabel="All countries" options={["India"]} value="Atlantis" onValueChange={() => {}} />);
    expect(trigger()).not.toHaveTextContent("All countries");
    expect(trigger()).not.toHaveTextContent("India");
    expect(trigger()).not.toHaveTextContent("Atlantis");
  });

  it("a custom className replaces the default width classes", () => {
    render(<SelectFilter label="Country" allLabel="All" options={[]} value="all" onValueChange={() => {}} className="w-60" />);
    expect(trigger()).toHaveClass("w-60");
    expect(trigger()).not.toHaveClass("w-44");
  });

  it("without className the trigger has the default h-8 w-44", () => {
    render(<SelectFilter label="Country" allLabel="All" options={[]} value="all" onValueChange={() => {}} />);
    expect(trigger()).toHaveClass("h-8", "w-44");
  });

  it("AC3 the accessible name comes from label, not from allLabel or the shown value", () => {
    render(<SelectFilter label="Country" allLabel="All countries" options={["India"]} value="India" onValueChange={() => {}} />);
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect(trigger()).toHaveAccessibleName("Country");
  });
});
