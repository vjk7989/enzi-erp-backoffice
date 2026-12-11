import { fireEvent, render, screen } from "@testing-library/react";

import { ScanField } from "./scan-field";

const setup = (props: Partial<React.ComponentProps<typeof ScanField>> = {}) => {
  const onScan = vi.fn();
  render(<ScanField label="Scan a SKU" onScan={onScan} {...props} />);
  return { onScan, input: screen.getByRole("textbox", { name: "Scan a SKU" }) as HTMLInputElement };
};

describe("ScanField", () => {
  it("is focused on mount", () => {
    expect(setup().input).toHaveFocus();
  });

  it("Enter commits the trimmed code and clears the field", () => {
    const { onScan, input } = setup();
    fireEvent.change(input, { target: { value: "  SKU-1  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onScan).toHaveBeenCalledExactlyOnceWith("SKU-1");
    expect(input.value).toBe("");
  });

  it("does not commit before Enter", () => {
    const { onScan, input } = setup();
    fireEvent.change(input, { target: { value: "SKU-1" } });
    expect(onScan).not.toHaveBeenCalled();
  });

  it("ignores empty and whitespace-only input", () => {
    const { onScan, input } = setup();
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onScan).not.toHaveBeenCalled();
    expect(input.value).toBe("");
  });

  it("ignores Enter while composing", () => {
    const { onScan, input } = setup();
    fireEvent.change(input, { target: { value: "ab" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onScan).not.toHaveBeenCalled();
    expect(input.value).toBe("ab");
  });

  it("shows the message in an alert only when tone is error", () => {
    const { rerender } = render(<ScanField label="Scan" onScan={() => {}} message="Unknown code" />);
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<ScanField label="Scan" onScan={() => {}} tone="error" message="Unknown code" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Unknown code");
  });
});
