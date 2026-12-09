import { render, screen } from "@testing-library/react";

import { PageHeader } from "./page-header";

describe("PageHeader", () => {
  it("renders eyebrow and title as the only h1", () => {
    render(<PageHeader eyebrow="Operations" title="Stock" />);
    expect(screen.getByText("Operations")).toBeInTheDocument();
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent(/^Stock$/);
  });

  it("subtitle is optional", () => {
    const { container } = render(<PageHeader eyebrow="E" title="T" />);
    expect(container.querySelectorAll("p")).toHaveLength(1); // eyebrow only
  });

  it("renders subtitle when given", () => {
    render(<PageHeader eyebrow="E" title="T" subtitle="One sentence." />);
    expect(screen.getByText("One sentence.")).toBeInTheDocument();
  });

  it("empty-string subtitle renders nothing", () => {
    const { container } = render(<PageHeader eyebrow="E" title="T" subtitle="" />);
    expect(container.querySelectorAll("p")).toHaveLength(1);
    expect(container).not.toHaveTextContent(/^ET0$/);
  });

  it("renders actions slot", () => {
    render(<PageHeader eyebrow="E" title="T" actions={<button type="button">Do it</button>} />);
    expect(screen.getByRole("button", { name: "Do it" })).toBeInTheDocument();
  });

  it("no actions → no buttons", () => {
    render(<PageHeader eyebrow="E" title="T" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("back link is optional", () => {
    render(<PageHeader eyebrow="E" title="T" />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("renders back link with label and href, before the title", () => {
    render(<PageHeader eyebrow="E" title="T" back={{ label: "Buying · Overview", href: "/buying" }} />);
    const link = screen.getByRole("link", { name: "Buying · Overview" });
    expect(link).toHaveAttribute("href", "/buying");
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(link.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is wrapped in a header (banner) element", () => {
    const { container } = render(<PageHeader eyebrow="E" title="T" />);
    expect(container.querySelector("header")).not.toBeNull();
  });
});
