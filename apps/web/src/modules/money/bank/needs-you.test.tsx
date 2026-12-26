import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";

import { NeedsYou, type OpenRow } from "./needs-you";

const open = (id: string, description: string): OpenRow => ({
  line: { id, date: "2026-12-01", description, amountMinor: 100 } as OpenRow["line"],
  suggestion: { journals: [id], amountMinor: 100, text: "entry" },
});

function Bank() {
  const [rows, setRows] = useState([open("l1", "First"), open("l2", "Second")]);
  return <NeedsYou rows={rows} currency="INR" manage onAccept={(row) => setRows((all) => all.filter((r) => r.line.id !== row.line.id))} onMatch={() => {}} />;
}

it("does not move the focus to the next line's Accept when a line is accepted", () => {
  render(<Bank />);
  const first = screen.getByRole("button", { name: /^Accept First/ });
  first.focus();
  fireEvent.click(first);
  expect(screen.queryByRole("button", { name: /^Accept First/ })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Accept Second/ })).not.toHaveFocus();
});
