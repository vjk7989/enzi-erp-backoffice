import { fireEvent, render, screen } from "@testing-library/react";
import { usePathname } from "next/navigation";

import { AppProviders } from "@/src/data/providers";

import { ConsoleShell } from "./console-shell";

vi.mock("next/navigation", () => ({ usePathname: vi.fn(), useRouter: () => ({ push: vi.fn() }) }));

const aside = (c: HTMLElement) => c.querySelector("aside")!;

describe("ConsoleShell", () => {
  beforeEach(() => vi.mocked(usePathname).mockReturnValue("/today"));

  it("renders sidebar, topbar and children in main", () => {
    render(
      <ConsoleShell>
        <p>child content</p>
      </ConsoleShell>,
      { wrapper: AppProviders },
    );
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Find a style/)).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveTextContent("child content");
  });

  it("mobile sheet is closed by default, opens on menu, closes on backdrop click", () => {
    const { container } = render(<ConsoleShell>x</ConsoleShell>, { wrapper: AppProviders });
    expect(aside(container)).toHaveClass("-translate-x-full");
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(aside(container)).toHaveClass("translate-x-0");
    expect(aside(container)).not.toHaveClass("-translate-x-full");
    const backdrop = container.querySelector("div.fixed.inset-0")!;
    fireEvent.click(backdrop);
    expect(aside(container)).toHaveClass("-translate-x-full");
  });

  it("navigating closes the mobile sheet", () => {
    const { container, rerender } = render(<ConsoleShell>x</ConsoleShell>, { wrapper: AppProviders });
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(aside(container)).toHaveClass("translate-x-0");
    vi.mocked(usePathname).mockReturnValue("/stock");
    rerender(<ConsoleShell>x</ConsoleShell>);
    expect(aside(container)).toHaveClass("-translate-x-full");
    expect(container.querySelector("div.fixed.inset-0")).toBeNull();
  });
});
