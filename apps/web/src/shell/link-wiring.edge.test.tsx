import { render, screen } from "@testing-library/react";
import { KpiStripItem, LinkProvider, ListRow, type LinkComponent } from "@enzi/ui";

// Edge cases for S1.19.5 / ADR-031: inside AppProviders, ui links use the real next/link, so basePath applies.
// The basePath env var is what Next inlines for `basePath`; it is set before next/link is loaded.
vi.hoisted(() => {
  process.env.__NEXT_ROUTER_BASEPATH = "/enzi-erp-backoffice";
});

import { AppProviders } from "@/src/data/providers";

describe("AppProviders wires next/link into @enzi/ui links", () => {
  it("ListRow and KpiStripItem hrefs get the basePath prefix", () => {
    render(
      <AppProviders>
        <ListRow href="/buying/quotes" title="Quotes row" />
        <KpiStripItem href="/buying/samples" label="Samples tile" value={3} />
      </AppProviders>,
    );
    expect(screen.getByRole("link", { name: /Quotes row/ })).toHaveAttribute("href", "/enzi-erp-backoffice/buying/quotes");
    expect(screen.getByRole("link", { name: /Samples tile/ })).toHaveAttribute("href", "/enzi-erp-backoffice/buying/samples");
  });

  it("className and data-slot survive next/link", () => {
    render(
      <AppProviders>
        <ListRow href="/buying" title="Row" className="row-extra" />
      </AppProviders>,
    );
    const row = screen.getByRole("link", { name: /Row/ });
    expect(row.tagName).toBe("A");
    expect(row).toHaveAttribute("data-slot", "list-row");
    expect(row).toHaveClass("row-extra");
  });

  it("a query string and hash are kept after the basePath", () => {
    render(
      <AppProviders>
        <ListRow href="/buying/purchase-orders?q=PO-1#top" title="Q row" />
      </AppProviders>,
    );
    expect(screen.getByRole("link", { name: /Q row/ })).toHaveAttribute(
      "href",
      "/enzi-erp-backoffice/buying/purchase-orders?q=PO-1#top",
    );
  });

  it("no href inside AppProviders is still not a link", () => {
    render(
      <AppProviders>
        <ListRow title="Plain" />
        <KpiStripItem label="Plain tile" value={1} />
      </AppProviders>,
    );
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("a page-level LinkProvider nested inside AppProviders overrides next/link", () => {
    const Custom: LinkComponent = ({ children, ...rest }) => (
      <a data-custom="yes" {...rest}>
        {children}
      </a>
    );
    render(
      <AppProviders>
        <LinkProvider component={Custom}>
          <ListRow href="/x" title="Inner" />
        </LinkProvider>
        <ListRow href="/y" title="Outer" />
      </AppProviders>,
    );
    expect(screen.getByRole("link", { name: /Inner/ })).toHaveAttribute("data-custom", "yes");
    const outer = screen.getByRole("link", { name: /Outer/ });
    expect(outer).not.toHaveAttribute("data-custom");
    expect(outer).toHaveAttribute("href", "/enzi-erp-backoffice/y");
  });
});
