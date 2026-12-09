import { fireEvent, render, screen } from "@testing-library/react";

import { FactCell, FactRow } from "./fact-row";
import { KpiStrip, KpiStripItem, KpiTile } from "./kpi";
import { ListRow } from "./list-row";
import {
  Avatar,
  DetailPanel,
  DoneList,
  EmptyState,
  ErrorState,
  HistoryTimeline,
  PaviiHint,
  Swatch,
} from "./misc";
import { ProgressBar, SegmentedProgress } from "./progress";

describe("display composites", () => {
  it("KpiTile shows label, value and meta; unknown metaTone falls back to muted", () => {
    render(<KpiTile label="Open orders" value="12" meta="3 late" metaTone={"x" as unknown as "muted"} attention />);
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("3 late")).toHaveClass("text-muted-foreground");
  });

  it("KpiStripItem is a link when href is given", () => {
    render(
      <KpiStrip>
        <KpiStripItem label="In motion" value="4" tone="info" href="/x" />
      </KpiStrip>,
    );
    expect(screen.getByRole("link", { name: /In motion/ })).toHaveAttribute("href", "/x");
  });

  it("FactRow exposes label and value as a description list", () => {
    render(
      <FactRow>
        <FactCell label="Ordered" value="1,200 m" />
        <FactCell label="Short by" value="−120 m" highlight />
      </FactRow>,
    );
    expect(screen.getByText("Short by")).toBeInTheDocument();
    expect(screen.getByText("−120 m").closest("div")).toHaveClass("bg-highlight");
  });

  it("ListRow renders as a link with title and meta", () => {
    render(<ListRow href="/po/1" title="PO-IN-000212" meta="Mon" />);
    expect(screen.getByRole("link", { name: /PO-IN-000212/ })).toHaveAttribute("href", "/po/1");
  });

  it("ProgressBar exposes progressbar semantics; unknown tone falls back to ink", () => {
    render(<ProgressBar value={40} aria-label="Received" tone={"x" as unknown as "ink"} />);
    const bar = screen.getByRole("progressbar", { name: "Received" });
    expect(bar).toHaveAttribute("aria-valuenow", "40");
    expect(bar.firstElementChild).toHaveClass("bg-foreground");
  });

  it("SegmentedProgress renders an image with its label", () => {
    render(<SegmentedProgress aria-label="2 done" total={6} segments={[{ value: 2 }, { value: 1, tone: "primary" }]} />);
    expect(screen.getByRole("img", { name: "2 done" })).toBeInTheDocument();
  });

  it("Swatch is decorative; Avatar has an accessible name with initials", () => {
    const { container } = render(<Swatch color="ember" />);
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
    render(<Avatar name="Aditi Rao" />);
    expect(screen.getByRole("img", { name: "Aditi Rao" })).toHaveTextContent("AR");
  });

  it("EmptyState and ErrorState", () => {
    const retry = vi.fn();
    render(
      <>
        <EmptyState title="Nothing needs you right now." />
        <ErrorState message="The list did not load." onRetry={retry} />
      </>,
    );
    expect(screen.getByText("Nothing needs you right now.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load");
  });

  it("PaviiHint, DetailPanel, HistoryTimeline, DoneList render their content", () => {
    render(
      <>
        <PaviiHint>120 m short of 1,200 m.</PaviiHint>
        <DetailPanel title="Supplier" items={[{ label: "Terms", value: "30 days" }]} />
        <HistoryTimeline entries={[{ at: "13 Apr 09:30", text: "Raised by Aditi" }]} />
        <DoneList items={[{ text: "Checked in", time: "09:30" }]} />
      </>,
    );
    expect(screen.getByText("Pavii:")).toBeInTheDocument();
    expect(screen.getByText("30 days")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
    expect(screen.getByText("Checked in")).toBeInTheDocument();
  });
});
