import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";

import Home from "./page";

const replace = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push }),
  redirect: vi.fn(() => {
    throw new Error("home must not use a server redirect in a static export");
  }),
}));

beforeEach(() => {
  replace.mockClear();
  push.mockClear();
});

describe("Home page in a static export (ADR-029)", () => {
  it("prerenders to HTML with the fallback link and does not hop on the server", () => {
    const html = renderToString(<Home />);
    expect(html).toContain('href="/today"');
    expect(html).toContain("Open the console");
    expect(replace).not.toHaveBeenCalled();
  });

  it("hops with replace (so Back does not return to /), never push", () => {
    render(<Home />);
    expect(replace).toHaveBeenCalledWith("/today");
    expect(push).not.toHaveBeenCalled();
  });

  it("links to /today without a base path (next/link adds it)", () => {
    render(<Home />);
    const href = screen.getByRole("link", { name: "Open the console" }).getAttribute("href");
    expect(href).toBe("/today");
    expect(href).not.toContain("enzi-erp-backoffice");
  });
});
