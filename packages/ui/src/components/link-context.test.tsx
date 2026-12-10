import { render, screen } from "@testing-library/react";

import { KpiStripItem } from "./kpi";
import { LinkProvider, type LinkComponent } from "./link-context";
import { ListRow } from "./list-row";

describe("link context", () => {
  it("renders a plain anchor by default", () => {
    render(
      <>
        <ListRow href="/a" title="Row" />
        <KpiStripItem href="/b" label="Tile" value={1} />
      </>,
    );
    expect(screen.getByRole("link", { name: /Row/ })).toHaveAttribute("href", "/a");
    expect(screen.getByRole("link", { name: /Tile/ })).toHaveAttribute("href", "/b");
    expect(document.querySelector("[data-custom]")).toBeNull();
  });

  it("hands href, className and children to the provided component", () => {
    const Custom: LinkComponent = ({ href, className, children, ...rest }) => (
      <a data-custom="yes" href={`/base${href}`} className={className} {...rest}>
        {children}
      </a>
    );
    render(
      <LinkProvider component={Custom}>
        <ListRow href="/a" title="Row" />
        <KpiStripItem href="/b" label="Tile" value={1} className="extra" />
      </LinkProvider>,
    );
    const row = screen.getByRole("link", { name: /Row/ });
    const tile = screen.getByRole("link", { name: /Tile/ });
    expect(row).toHaveAttribute("data-custom", "yes");
    expect(row).toHaveAttribute("href", "/base/a");
    expect(row).toHaveAttribute("data-slot", "list-row");
    expect(tile).toHaveAttribute("href", "/base/b");
    expect(tile.className).toContain("extra");
    expect(tile.textContent).toContain("Tile");
  });

  it("a row or tile without href is not a link", () => {
    render(
      <LinkProvider component={() => <p>wrong</p>}>
        <ListRow title="Plain" />
        <KpiStripItem label="Plain tile" value={2} />
      </LinkProvider>,
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText("wrong")).toBeNull();
  });
});
