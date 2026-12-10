import { render, screen } from "@testing-library/react";

import Home from "./page";

const replace = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ replace: undefined as unknown }));
router.replace = replace;
vi.mock("next/navigation", () => ({ useRouter: () => router }));

describe("Home page", () => {
  beforeEach(() => replace.mockClear());

  it("replaces itself with /today", () => {
    render(<Home />);
    expect(replace).toHaveBeenCalledWith("/today");
  });

  it("offers an Open the console link to /today while it hops", () => {
    render(<Home />);
    expect(screen.getByRole("link", { name: "Open the console" })).toHaveAttribute("href", "/today");
  });
});
