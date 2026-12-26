import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "./overlays";

type Box = "dialog" | "sheet" | "confirm";

/** A box opened from state, with no trigger. Save closes it from outside, and can take the button's row with it. */
function FromState({ box, removeButton, onCloseAutoFocus }: { box: Box; removeButton?: boolean; onCloseAutoFocus?: (e: Event) => void }) {
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const save = () => {
    setGone(!!removeButton);
    setOpen(false);
  };
  const body = (
    <>
      <input autoFocus aria-label="Name" />
      <button onClick={save}>Save</button>
    </>
  );
  return (
    <>
      {!gone && <button onClick={() => setOpen(true)}>Open</button>}
      {open && box === "dialog" && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
            <DialogTitle>Edit</DialogTitle>
            <DialogDescription>Change it.</DialogDescription>
            {body}
            <DialogClose>Cancel</DialogClose>
          </DialogContent>
        </Dialog>
      )}
      <Sheet open={open && box === "sheet"} onOpenChange={setOpen}>
        <SheetContent>
          <SheetTitle>Edit</SheetTitle>
          <SheetDescription>Change it.</SheetDescription>
          {body}
          <DialogClose>Cancel</DialogClose>
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={open && box === "confirm"}
        onOpenChange={setOpen}
        title="Remove?"
        description="It cannot be undone."
        confirmLabel="Save"
        cancelLabel="Cancel"
        onConfirm={save}
      />
    </>
  );
}

/** A browser focuses a clicked button; fireEvent.click does not. */
function press(name: string) {
  const button = screen.getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
  return button;
}

const closed = () => waitFor(() => expect(document.querySelector("[role$=dialog]")).toBeNull());

describe("Overlays give the focus back", () => {
  for (const box of ["dialog", "sheet", "confirm"] as const) {
    it.each(["Escape", "Cancel", "Save"])(`${box} opened from state, closed by %s`, async (way) => {
      render(<FromState box={box} />);
      const open = press("Open");
      expect(open).not.toHaveFocus();
      if (way === "Escape") fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      else press(way);
      await closed();
      await waitFor(() => expect(open).toHaveFocus());
    });
  }

  it("works as before with a trigger", async () => {
    render(
      <Dialog>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent>
          <DialogTitle>Edit</DialogTitle>
          <DialogDescription>Change it.</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    // Not focused first, as in Safari: Radix's own return to the trigger still works.
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await closed();
    await waitFor(() => expect(screen.getByRole("button", { name: "Open" })).toHaveFocus());
  });

  it("returns to the menu's button when opened from a menu item", async () => {
    function FromMenu() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger>More</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setOpen(true)}>Delete draft</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ConfirmDialog
            open={open}
            onOpenChange={setOpen}
            title="Delete?"
            description="It cannot be undone."
            confirmLabel="Delete"
            onConfirm={() => {}}
          />
        </>
      );
    }
    render(<FromMenu />);
    const more = screen.getByRole("button", { name: "More" });
    fireEvent.keyDown(more, { key: "Enter" });
    const item = screen.getByRole("menuitem", { name: "Delete draft" });
    item.focus();
    fireEvent.keyDown(item, { key: "Enter" });
    // The menu hands focus back a tick after it closes; a person presses Escape long after that.
    await new Promise((done) => setTimeout(done, 20));
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    await closed();
    await waitFor(() => expect(more).toHaveFocus());
  });

  it("closes cleanly when the button is gone", async () => {
    render(<FromState box="dialog" removeButton />);
    press("Open");
    press("Save");
    await closed();
    expect(screen.queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
    await waitFor(() => expect(document.body).toHaveFocus());
  });

  it("leaves the focus to a caller who prevents the event", async () => {
    const own = vi.fn((e: Event) => e.preventDefault());
    render(<FromState box="dialog" onCloseAutoFocus={own} />);
    const open = press("Open");
    press("Cancel");
    await closed();
    await waitFor(() => expect(own).toHaveBeenCalled());
    expect(open).not.toHaveFocus();
  });
});
