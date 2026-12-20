import { toast } from "@enzi/ui";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { FormScreen } from "./form-screen";

const props = { eyebrow: "Buying", title: "New thing", submitLabel: "Save thing", cancelHref: "/buying/things" };

describe("FormScreen", () => {
  it("shows the header, the fields and the footer", () => {
    render(<FormScreen {...props} onSubmit={() => {}}><input aria-label="Name" /></FormScreen>);
    expect(screen.getByRole("heading", { name: "New thing" })).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save thing" })).toBeEnabled();
  });

  it("submit calls onSubmit with the default prevented", () => {
    const onSubmit = vi.fn();
    render(<FormScreen {...props} onSubmit={onSubmit}>x</FormScreen>);
    const form = screen.getByRole("button", { name: "Save thing" }).closest("form")!;
    const notPrevented = fireEvent.submit(form);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(notPrevented).toBe(false);
  });

  it("pending disables Save", () => {
    render(<FormScreen {...props} pending onSubmit={() => {}}>x</FormScreen>);
    expect(screen.getByRole("button", { name: "Save thing" })).toBeDisabled();
  });

  it("Cancel links to cancelHref", () => {
    render(<FormScreen {...props} onSubmit={() => {}}>x</FormScreen>);
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/buying/things");
  });

  it("ignores a submit while pending", () => {
    const onSubmit = vi.fn();
    render(<FormScreen {...props} pending onSubmit={onSubmit}>x</FormScreen>);
    fireEvent.submit(screen.getByRole("button", { name: "Save thing" }).closest("form")!);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows a toast when onSubmit rejects", async () => {
    const spy = vi.spyOn(toast, "error").mockImplementation(() => "id");
    render(<FormScreen {...props} onSubmit={() => Promise.reject(new Error("boom"))}>x</FormScreen>);
    fireEvent.submit(screen.getByRole("button", { name: "Save thing" }).closest("form")!);
    await waitFor(() => expect(spy).toHaveBeenCalledWith("Could not save. Try again."));
  });
});
