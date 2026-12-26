// E38.2 edges (rule R2): closing a box returns the focus to what had it before, if that is still on the page.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "./overlays";

type BoxProps = { open: boolean; onOpenChange: (open: boolean) => void; title?: string; onCloseAutoFocus?: (e: Event) => void; children?: ReactNode };

/** Always mounted and opened by state, so a remembered button could go stale between openings. */
function EditDialog({ open, onOpenChange, title = "Edit", onCloseAutoFocus, children }: BoxProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>Change it.</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function EditSheet({ open, onOpenChange, title = "Edit", onCloseAutoFocus, children }: BoxProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent onCloseAutoFocus={onCloseAutoFocus}>
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>Change it.</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
}

const button = (name: string) => screen.getByRole("button", { name });
/** A browser focuses a clicked button; fireEvent.click does not. */
const press = (name: string) => {
  const b = button(name);
  act(() => b.focus());
  fireEvent.click(b);
  return b;
};
const escape = () => fireEvent.keyDown(document.activeElement!, { key: "Escape" });
/** Radix gives the focus back in a timer after the box goes; let every such timer run. */
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 30)));
const closed = async () => {
  await waitFor(() => expect(document.querySelector("[role$=dialog]")).toBeNull());
  await settle();
};

describe("Focus return: which button", () => {
  it("goes to the button used this time, when two buttons open the same box in turn", async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>First</button>
          <button onClick={() => setOpen(true)}>Second</button>
          <EditDialog open={open} onOpenChange={setOpen} />
        </>
      );
    }
    render(<Page />);
    for (const name of ["First", "Second", "Second", "First"]) {
      const opener = press(name);
      expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement);
      escape();
      await closed();
      expect(opener).toHaveFocus();
    }
  });

  it("goes back to a text field that had the focus, not only to buttons", async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <input aria-label="Barcode" onKeyDown={(e) => e.key === "Enter" && setOpen(true)} />
          <EditSheet open={open} onOpenChange={setOpen} />
        </>
      );
    }
    render(<Page />);
    const field = screen.getByLabelText("Barcode");
    act(() => field.focus());
    fireEvent.keyDown(field, { key: "Enter" });
    expect(field).not.toHaveFocus();
    escape();
    await closed();
    expect(field).toHaveFocus();
  });
});

describe("Focus return: a confirm box inside another box", () => {
  function Page({ Box }: { Box: typeof EditDialog }) {
    const [open, setOpen] = useState(false);
    const [asking, setAsking] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Open</button>
        <Box open={open} onOpenChange={setOpen}>
          <input autoFocus aria-label="Name" />
          <button onClick={() => setAsking(true)}>Delete</button>
          <ConfirmDialog
            open={asking}
            onOpenChange={setAsking}
            title="Delete it?"
            description="It cannot be undone."
            confirmLabel="Yes, delete"
            onConfirm={() => {
              setAsking(false);
              setOpen(false);
            }}
          />
        </Box>
      </>
    );
  }
  const boxes = [
    ["dialog", EditDialog],
    ["side panel", EditSheet],
  ] as const;

  it.each(boxes)("in a %s: keeping it goes back one step at a time", async (_, Box) => {
    render(<Page Box={Box} />);
    const open = press("Open");
    const remove = press("Delete");
    press("Keep it");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await settle();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(remove).toHaveFocus();
    escape();
    await closed();
    expect(open).toHaveFocus();
  });

  it.each(boxes)("in a %s: confirming closes both and goes to the page's button", async (_, Box) => {
    render(<Page Box={Box} />);
    const open = press("Open");
    press("Delete");
    press("Yes, delete");
    await closed();
    expect(open).toHaveFocus();
  });
});

describe("Focus return: the opener cannot take it", () => {
  it("a menu item that went with its menu: the box keeps the focus while open and closes cleanly", async () => {
    function Page() {
      const [asking, setAsking] = useState(false);
      return (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger>More</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setAsking(true)}>Delete draft</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ConfirmDialog open={asking} onOpenChange={setAsking} title="Delete it?" description="Gone." confirmLabel="Delete" onConfirm={() => {}} />
        </>
      );
    }
    render(<Page />);
    for (let round = 0; round < 2; round++) {
      const more = button("More");
      act(() => more.focus());
      fireEvent.keyDown(more, { key: "Enter" });
      const item = await screen.findByRole("menuitem", { name: "Delete draft" });
      act(() => item.focus());
      fireEvent.click(item);
      const box = await screen.findByRole("alertdialog");
      await settle(); // the menu's own focus return must not pull the focus out of the box
      expect(item).not.toBeInTheDocument();
      expect(box).toContainElement(document.activeElement as HTMLElement);
      press("Keep it");
      await closed();
      // The page is usable again: not hidden from screen readers, and not blocked for the mouse.
      expect(button("More")).toBeInTheDocument();
      expect(document.body.style.pointerEvents).not.toBe("none");
    }
  });

  it("a button that saving disables: closes cleanly, and works again once it is enabled", async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      const [busy, setBusy] = useState(false);
      return (
        <>
          <button disabled={busy} onClick={() => setOpen(true)}>Open</button>
          <button onClick={() => setBusy(false)}>Finish</button>
          <EditDialog open={open} onOpenChange={setOpen}>
            <button onClick={() => { setBusy(true); setOpen(false); }}>Save</button>
          </EditDialog>
        </>
      );
    }
    render(<Page />);
    press("Open");
    press("Save");
    await closed();
    expect(button("Open")).toBeDisabled();
    expect(document.activeElement?.isConnected).toBe(true);
    press("Finish");
    const open = press("Open");
    escape();
    await closed();
    expect(open).toHaveFocus();
  });

  it("nothing had the focus: closes cleanly and leaves it on the page", async () => {
    const { rerender } = render(<EditDialog open={false} onOpenChange={() => {}} />);
    expect(document.body).toHaveFocus();
    rerender(<EditDialog open onOpenChange={() => {}} />);
    expect(document.body).not.toHaveFocus();
    rerender(<EditDialog open={false} onOpenChange={() => {}} />);
    await closed();
    expect(document.body).toHaveFocus();
  });

  it("one box replaced by the next: the first one closing does not take the focus out of the second", async () => {
    function Page() {
      const [step, setStep] = useState(0);
      return (
        <>
          <button onClick={() => setStep(1)}>Start</button>
          <EditDialog title="Step 1" open={step === 1} onOpenChange={() => setStep(0)}>
            <button onClick={() => setStep(2)}>Next</button>
          </EditDialog>
          <EditDialog title="Step 2" open={step === 2} onOpenChange={() => setStep(0)}>
            <input aria-label="Reason" />
          </EditDialog>
        </>
      );
    }
    render(<Page />);
    press("Start");
    press("Next");
    await settle();
    expect(screen.getByRole("dialog", { name: "Step 2" })).toContainElement(document.activeElement as HTMLElement);
    escape();
    await closed();
    expect(button("Start")).toBeInTheDocument();
  });
});

describe("Focus return: the caller's own onCloseAutoFocus", () => {
  function Page({ Box, onClose }: { Box: typeof EditDialog; onClose: (e: Event) => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Open</button>
        <button>Elsewhere</button>
        <Box open={open} onOpenChange={setOpen} onCloseAutoFocus={onClose} />
      </>
    );
  }

  it("without preventDefault: it is called once and the button still gets the focus", async () => {
    const own = vi.fn();
    render(<Page Box={EditDialog} onClose={own} />);
    const open = press("Open");
    escape();
    await closed();
    expect(own).toHaveBeenCalledTimes(1);
    expect(open).toHaveFocus();
  });

  it("with preventDefault on a side panel: the focus stays where the caller put it", async () => {
    render(<Page Box={EditSheet} onClose={(e) => { e.preventDefault(); button("Elsewhere").focus(); }} />);
    press("Open");
    escape();
    await closed();
    expect(button("Elsewhere")).toHaveFocus();
  });
});

describe("Focus return: React StrictMode", () => {
  it("keeps the focus in an autoFocus field while open, and returns it to the button", async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          {open && (
            <EditDialog open onOpenChange={setOpen}>
              <input autoFocus aria-label="Name" />
            </EditDialog>
          )}
        </>
      );
    }
    render(<StrictMode><Page /></StrictMode>);
    const open = press("Open");
    await settle(); // StrictMode runs the box's close step once while it is still open
    expect(screen.getByLabelText("Name")).toHaveFocus();
    escape();
    await closed();
    expect(open).toHaveFocus();
  });
});
