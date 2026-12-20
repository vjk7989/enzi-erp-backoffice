import { fireEvent, render, screen } from "@testing-library/react";

import { SelectFilter } from "./select-filter";

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

const open = () => fireEvent.keyDown(screen.getByRole("combobox", { name: "Country" }), { key: "ArrowDown" });

describe("SelectFilter", () => {
  it("has an accessible name and shows the all label first", () => {
    render(<SelectFilter label="Country" allLabel="All countries" options={["India"]} value="all" onValueChange={() => {}} />);
    expect(screen.getByRole("combobox", { name: "Country" })).toHaveTextContent("All countries");
    open();
    const items = screen.getAllByRole("option");
    expect(items.map((i) => i.textContent)).toEqual(["All countries", "India"]);
  });

  it("string options use the text as the value", () => {
    const spy = vi.fn();
    render(<SelectFilter label="Country" allLabel="All countries" options={["India", "Peru"]} value="all" onValueChange={spy} />);
    open();
    fireEvent.click(screen.getByRole("option", { name: "Peru" }));
    expect(spy).toHaveBeenCalledWith("Peru");
  });

  it("{value,label} options show the label and send the value", () => {
    const spy = vi.fn();
    render(
      <SelectFilter label="Country" allLabel="All countries" options={[{ value: "in", label: "India" }]} value="all" onValueChange={spy} />,
    );
    open();
    fireEvent.click(screen.getByRole("option", { name: "India" }));
    expect(spy).toHaveBeenCalledWith("in");
  });

  it("choosing the all item sends 'all'", () => {
    const spy = vi.fn();
    render(<SelectFilter label="Country" allLabel="All countries" options={["India"]} value="India" onValueChange={spy} />);
    open();
    fireEvent.click(screen.getByRole("option", { name: "All countries" }));
    expect(spy).toHaveBeenCalledWith("all");
  });
});
