import { fireEvent, render, screen, within } from "@testing-library/react";

import { FactCell, FactRow } from "./fact-row";
import { KpiStripItem, KpiTile } from "./kpi";
import { ListRow } from "./list-row";
import { Avatar, EmptyState, ErrorState, HistoryTimeline, Swatch } from "./misc";
import { ProgressBar, SegmentedProgress } from "./progress";
import { Button } from "./button";

function widthOf(el: Element | null): number {
  const w = (el as HTMLElement | null)?.style.width ?? "";
  return Number.parseFloat(w);
}

describe("KpiTile variants", () => {
  it("default tile is cream, attention tile is salmon", () => {
    render(
      <>
        <KpiTile data-testid="plain" label="Sales" value="₹38.6 L" />
        <KpiTile data-testid="att" label="Held" value="3" attention />
      </>,
    );
    expect(screen.getByTestId("plain")).toHaveClass("bg-card");
    expect(screen.getByTestId("plain")).not.toHaveClass("bg-attention");
    expect(screen.getByTestId("att")).toHaveClass("bg-attention");
    expect(screen.getByTestId("att")).not.toHaveClass("bg-card");
  });

  it("warn puts the number in the warning colour; it is numeric", () => {
    render(<KpiTile label="Short" value="120 m" warn />);
    const v = screen.getByText("120 m");
    expect(v).toHaveClass("text-warning");
    expect(v).toHaveAttribute("data-numeric");
  });

  it.each([
    ["muted", "text-muted-foreground"],
    ["success", "text-success"],
    ["warning", "text-warning"],
  ] as const)("meta tone %s → %s", (tone, cls) => {
    render(<KpiTile label="L" value="1" meta="meta line" metaTone={tone} />);
    expect(screen.getByText("meta line")).toHaveClass(cls);
  });

  it("no meta: no meta line", () => {
    const { container } = render(<KpiTile label="L" value="0" />);
    expect(container.querySelector("[data-slot=kpi-tile]")?.children).toHaveLength(2);
  });

  it("value 0 is still rendered", () => {
    render(<KpiTile label="Open" value={0} />);
    expect(screen.getByText("0")).toBeInTheDocument();
  });

  it("KpiStripItem: default info border, unknown tone falls back to info, no href is not a link", () => {
    render(
      <>
        {/* @ts-expect-error unknown tone on purpose */}
        <KpiStripItem label="A" value="1" tone="pink" />
        <KpiStripItem label="B" value="2" tone="success" />
      </>,
    );
    const items = document.querySelectorAll("[data-slot=kpi-strip-item]");
    expect(items[0]).toHaveClass("border-t-info");
    expect(items[1]).toHaveClass("border-t-success");
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("FactRow highlight", () => {
  it("highlight cell is amber; others are muted", () => {
    render(
      <FactRow>
        <FactCell label="Ordered" value="1,200 m" />
        <FactCell label="Short by" value="−120 m" highlight sub="₹37,440" />
      </FactRow>,
    );
    const cells = document.querySelectorAll("[data-slot=fact-cell]");
    expect(cells[0]).toHaveClass("bg-muted");
    expect(cells[0]).not.toHaveClass("bg-highlight");
    expect(cells[1]).toHaveClass("bg-highlight", "text-status-amber-foreground");
    expect(cells[1]).not.toHaveClass("bg-muted");
  });

  it("is a description list: terms and definitions", () => {
    render(
      <FactRow>
        <FactCell label="Ordered" value="1,200 m" />
        <FactCell label="Received" value="1,080 m" sub="13 Apr" />
      </FactRow>,
    );
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["Ordered", "Received"]);
    expect(screen.getByText("1,080 m")).toHaveAttribute("data-numeric");
    expect(screen.getByText("13 Apr")).toBeInTheDocument();
  });

  it("value 0 renders", () => {
    render(
      <FactRow>
        <FactCell label="Short by" value={0} />
      </FactRow>,
    );
    expect(screen.getByText("0")).toBeInTheDocument();
  });
});

describe("ListRow link semantics", () => {
  it("with href the whole row is one link named by its content", () => {
    render(<ListRow href="/po/213" title="PO-IN-000213" meta="Shree Textiles · Mon" trailing="8 h" />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "/po/213");
    expect(links[0]).toHaveAccessibleName(/PO-IN-000213/);
    expect(within(links[0]).getByText("Shree Textiles · Mon")).toBeInTheDocument();
  });

  it("chevron is hidden from assistive tech", () => {
    render(<ListRow href="/x" title="T" />);
    const svg = screen.getByRole("link").querySelector("svg");
    expect(svg).toHaveAttribute("aria-hidden");
  });

  it("without href there is no link and no chevron", () => {
    const { container } = render(<ListRow title="T" />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
  });
});

describe("ProgressBar clamping", () => {
  function indicator(container: HTMLElement) {
    return container.querySelector("[data-slot=progress] > div");
  }

  it("value inside range sets width and aria-valuenow", () => {
    const { container } = render(<ProgressBar aria-label="Received" value={30} max={60} />);
    expect(widthOf(indicator(container))).toBe(50);
    const bar = screen.getByRole("progressbar", { name: "Received" });
    expect(bar).toHaveAttribute("aria-valuenow", "30");
    expect(bar).toHaveAttribute("aria-valuemax", "60");
  });

  it("value 0 and value = max", () => {
    const a = render(<ProgressBar aria-label="a" value={0} />);
    expect(widthOf(indicator(a.container))).toBe(0);
    expect(screen.getByRole("progressbar", { name: "a" })).toHaveAttribute("aria-valuenow", "0");
    const b = render(<ProgressBar aria-label="b" value={100} />);
    expect(widthOf(indicator(b.container))).toBe(100);
    expect(screen.getByRole("progressbar", { name: "b" })).toHaveAttribute("aria-valuenow", "100");
  });

  it("value below 0 clamps the fill to 0%", () => {
    const { container } = render(<ProgressBar aria-label="neg" value={-10} />);
    expect(widthOf(indicator(container))).toBe(0);
  });

  it("value above max clamps the fill to 100%", () => {
    const { container } = render(<ProgressBar aria-label="over" value={150} />);
    expect(widthOf(indicator(container))).toBe(100);
  });

  it("value above max still reports a clamped aria-valuenow", () => {
    render(<ProgressBar aria-label="over" value={150} />);
    expect(screen.getByRole("progressbar", { name: "over" })).toHaveAttribute("aria-valuenow", "100");
  });

  it("value below 0 still reports a clamped aria-valuenow", () => {
    render(<ProgressBar aria-label="neg" value={-10} />);
    expect(screen.getByRole("progressbar", { name: "neg" })).toHaveAttribute("aria-valuenow", "0");
  });

  it("max = 0 does not crash and shows an empty fill", () => {
    const { container } = render(<ProgressBar aria-label="zero" value={5} max={0} />);
    expect(screen.getByRole("progressbar", { name: "zero" })).toBeInTheDocument();
    expect(widthOf(indicator(container))).toBe(0);
  });

  it("unknown size falls back to 4 px", () => {
    // @ts-expect-error unknown size on purpose
    render(<ProgressBar aria-label="s" value={1} size={5} />);
    expect(screen.getByRole("progressbar", { name: "s" })).toHaveClass("h-1");
  });
});

describe("SegmentedProgress totals", () => {
  function segs() {
    return Array.from(document.querySelectorAll("[data-slot=segmented-progress] > div"));
  }

  it("segments are their share of the total", () => {
    render(
      <SegmentedProgress
        aria-label="2 done · 1 now · 3 to go"
        total={6}
        segments={[{ value: 2 }, { value: 1, tone: "primary" }]}
      />,
    );
    expect(screen.getByRole("img", { name: "2 done · 1 now · 3 to go" })).toBeInTheDocument();
    const [a, b] = segs();
    expect(widthOf(a)).toBeCloseTo(33.333, 2);
    expect(widthOf(b)).toBeCloseTo(16.667, 2);
    expect(b).toHaveClass("bg-primary");
  });

  it("total 0 gives empty segments, no NaN", () => {
    render(<SegmentedProgress aria-label="none" total={0} segments={[{ value: 3 }]} />);
    expect(widthOf(segs()[0])).toBe(0);
  });

  it("negative segment is 0%", () => {
    render(<SegmentedProgress aria-label="neg" total={10} segments={[{ value: -4 }]} />);
    expect(widthOf(segs()[0])).toBe(0);
  });

  it("segments that sum to more than total do not fill past 100%", () => {
    render(
      <SegmentedProgress aria-label="over" total={10} segments={[{ value: 6 }, { value: 6, tone: "warning" }]} />,
    );
    const sum = segs().reduce((s, el) => s + widthOf(el), 0);
    expect(sum).toBeLessThanOrEqual(100);
  });

  it("no segments renders an empty track", () => {
    render(<SegmentedProgress aria-label="empty" total={10} segments={[]} />);
    expect(segs()).toHaveLength(0);
  });
});

describe("Swatch", () => {
  it("named swatch uses its token", () => {
    const { container } = render(<Swatch color="ember" />);
    const el = container.querySelector("[data-slot=swatch]") as HTMLElement;
    expect(el.getAttribute("style") ?? "").toContain("var(--swatch-ember)");
  });

  it("raw colour is passed through", () => {
    const { container } = render(<Swatch color="#b4592d" />);
    const el = container.querySelector("[data-slot=swatch]") as HTMLElement;
    expect(el.style.background).toMatch(/#b4592d|rgb\(180, 89, 45\)/i);
  });

  it("a name that is not one of the six is not mapped to a token", () => {
    const { container } = render(<Swatch color="crimson" />);
    const el = container.querySelector("[data-slot=swatch]") as HTMLElement;
    expect(el.getAttribute("style") ?? "").not.toContain("--swatch-");
  });

  it("is aria-hidden and has the inset ring", () => {
    const { container } = render(<Swatch color="bone" size={28} />);
    const el = container.querySelector("[data-slot=swatch]") as HTMLElement;
    expect(el).toHaveAttribute("aria-hidden", "true");
    expect(el).toHaveClass("ring-inset", "size-7");
  });
});

describe("Avatar initials", () => {
  it.each([
    ["Sujith", "S"],
    ["Aditi Rao", "AR"],
    ["Meera Iyer Kumar", "MI"],
    ["farah khan", "FK"],
    ["  Rajesh   Patil  ", "RP"],
  ])("%j → %s", (name, initials) => {
    render(<Avatar name={name} />);
    expect(screen.getByRole("img")).toHaveTextContent(initials);
  });

  it("accessible name is the full name", () => {
    render(<Avatar name="Aditi Rao" />);
    expect(screen.getByRole("img", { name: "Aditi Rao" })).toBeInTheDocument();
  });

  it("empty name does not crash and shows no initials", () => {
    const { container } = render(<Avatar name="" />);
    const el = container.querySelector("[data-slot=avatar]");
    expect(el).not.toBeNull();
    expect(el?.textContent).toBe("");
  });

  it("whitespace-only name shows no initials", () => {
    const { container } = render(<Avatar name="   " />);
    expect(container.querySelector("[data-slot=avatar]")?.textContent).toBe("");
  });
});

describe("HistoryTimeline", () => {
  it("empty entries: heading and an empty list, no crash", () => {
    render(<HistoryTimeline entries={[]} />);
    expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("keeps the given order (newest first is the caller's order)", () => {
    render(
      <HistoryTimeline
        entries={[
          { at: "13 Apr 09:30", text: "Received 1,080 m." },
          { at: "12 Apr 18:00", text: "Shipped." },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("13 Apr 09:30");
    expect(items[1]).toHaveTextContent("12 Apr 18:00");
  });
});

describe("EmptyState / ErrorState", () => {
  it("ErrorState calls onRetry once per click", () => {
    const onRetry = vi.fn();
    render(<ErrorState message="The orders did not load." onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("ErrorState without onRetry has no button", () => {
    render(<ErrorState message="Failed." />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("EmptyState action callback fires; no description renders only the title", () => {
    const onClick = vi.fn();
    const { container } = render(
      <EmptyState
        title="Nothing needs you right now."
        action={
          <Button variant="outline" onClick={onClick}>
            Refresh
          </Button>
        }
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });
});
