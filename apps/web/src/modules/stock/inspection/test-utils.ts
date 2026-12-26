import { fireEvent, screen, within } from "@testing-library/react";

/** Fills the open hold or reject dialog and saves it. */
export async function giveReason(type = "Uneven hem") {
  // jsdom has neither; the select calls both when it opens.
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.pointerDown(dialog.getByRole("combobox", { name: "Defect type" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: type }));
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
}
