import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RecordGate, gateFor } from "./record-gate";

const back = { label: "Back to suppliers", href: "/buying/suppliers" };
const loading = { eyebrow: "Buying", title: "Edit supplier" };

function gate(props: Partial<React.ComponentProps<typeof RecordGate<{ name: string }>>>) {
  return render(
    <RecordGate<{ name: string }> id="s1" isPending={false} record={{ name: "Acme" }} noun="supplier" back={back} loading={loading} {...props}>
      {(r) => <p>Body {r?.name ?? "new"}</p>}
    </RecordGate>,
  );
}

describe("RecordGate", () => {
  it("shows the children with the record", () => {
    gate({});
    expect(screen.getByText("Body Acme")).toBeInTheDocument();
  });

  it("shows the read-only notice with the back link and custom text", () => {
    gate({ allowed: false, readOnlyText: "Only sourcing edits this." });
    expect(screen.getByText("Only sourcing edits this.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to suppliers" })).toHaveAttribute("href", "/buying/suppliers");
    expect(screen.queryByText(/Body/)).not.toBeInTheDocument();
  });

  it("shows the default read-only text", () => {
    gate({ allowed: false });
    expect(screen.getByText("Sourcing and the founder keep this list.")).toBeInTheDocument();
  });

  it("shows the page header while pending", () => {
    gate({ isPending: true, record: undefined });
    expect(screen.getByText("Edit supplier")).toBeInTheDocument();
    expect(screen.queryByText(/Body/)).not.toBeInTheDocument();
  });

  it("renders a node passed as loading as is", () => {
    gate({ isPending: true, record: undefined, loading: <div aria-busy>Skeleton here</div> });
    expect(screen.getByText("Skeleton here")).toBeInTheDocument();
    expect(screen.queryByText("Edit supplier")).not.toBeInTheDocument();
  });

  it("shows not-found with the back link", () => {
    gate({ record: null });
    expect(screen.getByText("We could not find this supplier.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to suppliers" })).toHaveAttribute("href", "/buying/suppliers");
  });

  it("skips loading and not-found for a new form", () => {
    gate({ id: undefined, isPending: true, record: undefined });
    expect(screen.getByText("Body new")).toBeInTheDocument();
  });

  it("checks permission before pending and not-found", () => {
    gate({ allowed: false, isPending: true, record: null });
    expect(screen.getByRole("link", { name: "Back to suppliers" })).toBeInTheDocument();
    expect(screen.queryByText("Edit supplier")).not.toBeInTheDocument();
    expect(screen.queryByText(/could not find/)).not.toBeInTheDocument();
  });

  it("checks pending before not-found", () => {
    gate({ isPending: true, record: null });
    expect(screen.getByText("Edit supplier")).toBeInTheDocument();
    expect(screen.queryByText(/could not find/)).not.toBeInTheDocument();
  });
});

describe("gateFor", () => {
  const base = { id: "s1", isPending: false, record: { name: "Acme" }, noun: "supplier", back, loading };

  it("returns null when the record is ready", () => {
    expect(gateFor(base)).toBeNull();
  });

  it("returns null in create mode (no id)", () => {
    expect(gateFor({ ...base, id: undefined, record: undefined })).toBeNull();
  });

  it("returns the read-only, loading and not-found nodes", () => {
    render(<>{gateFor({ ...base, allowed: false })}</>);
    expect(screen.getByRole("link", { name: "Back to suppliers" })).toBeInTheDocument();
    render(<>{gateFor({ ...base, isPending: true })}</>);
    expect(screen.getByText("Edit supplier")).toBeInTheDocument();
    render(<>{gateFor({ ...base, record: null })}</>);
    expect(screen.getByText("We could not find this supplier.")).toBeInTheDocument();
  });
});
