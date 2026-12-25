import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";

import { Topbar } from "./topbar";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const box = () => screen.getByRole("searchbox", { name: /^Search/ });
const LOAD = { timeout: 10_000 };

it("keeps the text and the cursor when the search arrives after / and the first keys", async () => {
  render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
  fireEvent.keyDown(document.body, { key: "/" });
  const first = box();
  const classes = first.className;
  expect(first).toHaveFocus();
  fireEvent.change(first, { target: { value: "P" } });
  expect(first).toHaveValue("P");
  fireEvent.change(box(), { target: { value: "PO-IN-000212" } });
  expect(await screen.findByRole("option", { name: /PO-IN-000212/ }, LOAD)).toBeInTheDocument();
  expect(box()).not.toBe(first);
  expect(box().className).toBe(classes);
  expect(box()).toHaveValue("PO-IN-000212");
  await waitFor(() => expect(box()).toHaveFocus());
});
