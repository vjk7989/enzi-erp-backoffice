import { render, screen } from "@testing-library/react";
import * as React from "react";

import { KpiStripItem } from "./kpi";
import { LinkProvider, useLinkComponent, type LinkComponent } from "./link-context";
import { ListRow } from "./list-row";
import * as ui from "../index";

// Edge cases for S1.19.5 / ADR-031: design-system links render through LinkProvider (default plain <a>).

const marker =
  (tag: string): LinkComponent =>
  ({ children, ...rest }) => (
    <a data-via={tag} {...rest}>
      {children}
    </a>
  );

describe("LinkProvider / useLinkComponent edge cases", () => {
  it("is exported from the package index", () => {
    expect(ui.LinkProvider).toBe(LinkProvider);
    expect(ui.useLinkComponent).toBe(useLinkComponent);
  });

  it("default (no provider): a plain <a> element with the exact href and the data-slot", () => {
    render(
      <>
        <ListRow href="/buying/quotes?x=1#top" title="Row" />
        <KpiStripItem href="/buying/samples" label="Tile" value={1} />
      </>,
    );
    const row = screen.getByRole("link", { name: /Row/ });
    const tile = screen.getByRole("link", { name: /Tile/ });
    expect(row.tagName).toBe("A");
    expect(tile.tagName).toBe("A");
    expect(row.getAttribute("href")).toBe("/buying/quotes?x=1#top");
    expect(row).toHaveAttribute("data-slot", "list-row");
    expect(tile).toHaveAttribute("data-slot", "kpi-strip-item");
    expect(row.attributes.length).toBe(3); // data-slot, href, class: nothing extra leaks onto the default anchor
  });

  it("the default hook value renders an anchor that passes through every prop", () => {
    let Hooked: LinkComponent | undefined;
    const Probe = () => {
      Hooked = useLinkComponent();
      return null;
    };
    render(<Probe />);
    expect(Hooked).toBeDefined();
    const L = Hooked!;
    render(
      <L href="/x" className="c" aria-label="Lbl" data-foo="bar" target="_blank" rel="noreferrer">
        kid
      </L>,
    );
    const a = screen.getByRole("link", { name: "Lbl" });
    expect(a.tagName).toBe("A");
    expect(a).toHaveAttribute("href", "/x");
    expect(a).toHaveAttribute("data-foo", "bar");
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveClass("c");
    expect(a.textContent).toBe("kid");
  });

  it("with a provider: the given component receives href, className, data-slot and children for both components", () => {
    const received: Array<Record<string, unknown>> = [];
    const Spy: LinkComponent = (props) => {
      received.push(props as unknown as Record<string, unknown>);
      const { children, ...rest } = props;
      return (
        <a data-via="spy" {...rest}>
          {children}
        </a>
      );
    };
    render(
      <LinkProvider component={Spy}>
        <ListRow href="/r" title="Row title" meta="Row meta" trailing="42" className="row-extra" />
        <KpiStripItem href="/k" label="Tile label" value={7} className="tile-extra" />
      </LinkProvider>,
    );
    const hrefs = received.map((p) => p.href);
    expect(hrefs).toEqual(expect.arrayContaining(["/r", "/k"]));
    const rowProps = received.find((p) => p.href === "/r")!;
    const tileProps = received.find((p) => p.href === "/k")!;
    expect(rowProps["data-slot"]).toBe("list-row");
    expect(tileProps["data-slot"]).toBe("kpi-strip-item");
    expect(String(rowProps.className)).toContain("row-extra");
    expect(String(tileProps.className)).toContain("tile-extra");
    expect(rowProps.children).toBeTruthy();
    expect(tileProps.children).toBeTruthy();

    const row = screen.getByRole("link", { name: /Row title/ });
    expect(row).toHaveAttribute("data-via", "spy");
    expect(row.textContent).toContain("Row meta");
    expect(row.textContent).toContain("42");
    expect(row.querySelector("[data-numeric]")).not.toBeNull(); // nested data attributes intact
    expect(row.querySelector("svg[aria-hidden]")).not.toBeNull(); // chevron still inside the link
    const tile = screen.getByRole("link", { name: /Tile label/ });
    expect(tile).toHaveAttribute("data-via", "spy");
    expect(tile.textContent).toContain("7");
  });

  it("the provider is used exactly once per linked item (no double wrapping, no nested anchors)", () => {
    const { container } = render(
      <LinkProvider component={marker("m")}>
        <ListRow href="/r" title="Row" />
        <KpiStripItem href="/k" label="Tile" value={1} />
      </LinkProvider>,
    );
    expect(container.querySelectorAll("a")).toHaveLength(2);
    expect(container.querySelectorAll("a a")).toHaveLength(0);
  });

  it("no href, empty-string href and undefined href never call the provided component", () => {
    const Spy = vi.fn(marker("spy"));
    const { container } = render(
      <LinkProvider component={Spy}>
        <ListRow title="No href" />
        <ListRow href="" title="Empty href" />
        <ListRow href={undefined} title="Undef href" />
        <KpiStripItem label="Tile none" value={0} />
        <KpiStripItem href="" label="Tile empty" value={0} />
      </LinkProvider>,
    );
    expect(Spy).not.toHaveBeenCalled();
    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelectorAll('div[data-slot="list-row"]')).toHaveLength(3);
    expect(container.querySelectorAll('div[data-slot="kpi-strip-item"]')).toHaveLength(2);
  });

  it("no href with no provider is not a link either", () => {
    render(
      <>
        <ListRow title="Plain" />
        <KpiStripItem label="Plain tile" value={2} />
      </>,
    );
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("nested providers: the inner one wins; siblings outside the inner keep the outer", () => {
    render(
      <LinkProvider component={marker("outer")}>
        <ListRow href="/o" title="Outer row" />
        <LinkProvider component={marker("inner")}>
          <ListRow href="/i" title="Inner row" />
          <KpiStripItem href="/ik" label="Inner tile" value={1} />
        </LinkProvider>
      </LinkProvider>,
    );
    expect(screen.getByRole("link", { name: /Outer row/ })).toHaveAttribute("data-via", "outer");
    expect(screen.getByRole("link", { name: /Inner row/ })).toHaveAttribute("data-via", "inner");
    expect(screen.getByRole("link", { name: /Inner tile/ })).toHaveAttribute("data-via", "inner");
  });

  it("three levels deep: the innermost wins", () => {
    render(
      <LinkProvider component={marker("a")}>
        <LinkProvider component={marker("b")}>
          <LinkProvider component={marker("c")}>
            <ListRow href="/x" title="Deep" />
          </LinkProvider>
        </LinkProvider>
      </LinkProvider>,
    );
    expect(screen.getByRole("link", { name: /Deep/ })).toHaveAttribute("data-via", "c");
  });

  it("switching the provider component on re-render updates the link", () => {
    const { rerender } = render(
      <LinkProvider component={marker("first")}>
        <ListRow href="/x" title="Swap" />
      </LinkProvider>,
    );
    expect(screen.getByRole("link", { name: /Swap/ })).toHaveAttribute("data-via", "first");
    rerender(
      <LinkProvider component={marker("second")}>
        <ListRow href="/x" title="Swap" />
      </LinkProvider>,
    );
    expect(screen.getByRole("link", { name: /Swap/ })).toHaveAttribute("data-via", "second");
  });

  it("keyboard focus and accessible name are unchanged between default and provider", () => {
    const names: string[] = [];
    for (const wrap of [
      (n: React.ReactNode) => <>{n}</>,
      (n: React.ReactNode) => <LinkProvider component={marker("p")}>{n}</LinkProvider>,
    ]) {
      const { unmount } = render(
        wrap(
          <>
            <ListRow href="/r" title="Focus row" meta="meta text" trailing="9" />
            <KpiStripItem href="/k" label="Focus tile" value={5} />
          </>,
        ),
      );
      const row = screen.getByRole("link", { name: /Focus row/ });
      const tile = screen.getByRole("link", { name: /Focus tile/ });
      row.focus();
      expect(document.activeElement).toBe(row);
      tile.focus();
      expect(document.activeElement).toBe(tile);
      expect(row.getAttribute("tabindex")).toBeNull();
      expect(row.className).toContain("focus-visible:ring-2");
      names.push(row.textContent ?? "", tile.textContent ?? "");
      unmount();
    }
    expect(names.slice(0, 2)).toEqual(names.slice(2, 4));
  });
});
