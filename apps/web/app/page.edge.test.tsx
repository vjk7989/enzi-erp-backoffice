import { render, screen } from "@testing-library/react";

import Home from "./page";

const replace = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ replace: undefined as unknown }));
router.replace = replace;
vi.mock("next/navigation", () => ({ useRouter: () => router }));

describe("Home page edge cases", () => {
  beforeEach(() => replace.mockClear());

  it("replaces (not pushes) exactly once, to /today", () => {
    render(<Home />);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0]).toEqual(["/today"]);
  });

  it("does not hop again when it re-renders", () => {
    const { rerender } = render(<Home />);
    rerender(<Home />);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("renders the fallback link and nothing else", () => {
    const { container } = render(<Home />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(container.textContent).toBe("Open the console");
  });
});
