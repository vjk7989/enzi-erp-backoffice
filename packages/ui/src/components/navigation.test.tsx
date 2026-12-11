import { act, fireEvent, render, screen } from "@testing-library/react";

import { FilterChips } from "./filter-chips";
import { ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger, Tooltip } from "./overlays";
import { SegmentedControl } from "./segmented-control";
import { Stepper } from "./stepper";
import { toast, Toaster } from "./toast";

describe("navigation and overlays", () => {
  it("SegmentedControl names its tablist", () => {
    render(<SegmentedControl aria-label="Views" value="a" options={[{ value: "a", label: "Table" }]} />);
    expect(screen.getByRole("tablist", { name: "Views" })).toBeInTheDocument();
  });

  it("SegmentedControl switches the selected option", () => {
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        value="a"
        onValueChange={onValueChange}
        options={[
          { value: "a", label: "Table" },
          { value: "b", label: "Cards" },
        ]}
      />,
    );
    expect(screen.getByRole("tab", { name: "Table" })).toHaveAttribute("aria-selected", "true");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Cards" }));
    expect(onValueChange).toHaveBeenCalledWith("b");
  });

  it("FilterChips selects a chip and keeps one active", () => {
    const onValueChange = vi.fn();
    render(
      <FilterChips
        aria-label="Place"
        value="all"
        onValueChange={onValueChange}
        options={[
          { value: "all", label: "All" },
          { value: "mills", label: "Mills" },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Mills" }));
    expect(onValueChange).toHaveBeenCalledWith("mills");
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });

  it("Stepper marks the current step", () => {
    render(<Stepper steps={["Draft", "Sent", "Received"]} current={1} />);
    const items = screen.getAllByRole("listitem");
    expect(items[1]).toHaveAttribute("aria-current", "step");
    expect(items[0]).not.toHaveAttribute("aria-current");
    expect(screen.getByText("Step 2 of 3")).toBeInTheDocument();
  });

  it("Dialog opens from its trigger", () => {
    render(
      <Dialog>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Body</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "Title" })).toBeInTheDocument();
  });

  it("Sheet opens from its trigger", () => {
    render(
      <Sheet>
        <SheetTrigger>Open</SheetTrigger>
        <SheetContent>
          <SheetTitle>Receive</SheetTitle>
          <SheetDescription>Check the lines</SheetDescription>
        </SheetContent>
      </Sheet>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "Receive" })).toBeInTheDocument();
  });

  it("ConfirmDialog confirms and offers Keep it", () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        trigger={<button>Cancel the rest</button>}
        title="Cancel the remainder?"
        description="This cannot be undone."
        confirmLabel="Cancel the remainder"
        destructive
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel the rest" }));
    expect(screen.getByRole("alertdialog", { name: "Cancel the remainder?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep it" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel the remainder" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("DropdownMenu shows its items when opened", () => {
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Sign out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Menu" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();
  });

  it("Tooltip renders its trigger", () => {
    render(
      <Tooltip content="More">
        <button>Info</button>
      </Tooltip>,
    );
    expect(screen.getByRole("button", { name: "Info" })).toBeInTheDocument();
  });

  it("Toaster shows a toast", async () => {
    render(<Toaster />);
    act(() => {
      toast("Credit note requested.");
    });
    expect(await screen.findByText("Credit note requested.")).toBeInTheDocument();
  });
});
