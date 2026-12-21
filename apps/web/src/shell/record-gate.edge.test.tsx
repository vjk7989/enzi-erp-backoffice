// E30.2 edges: RecordGate state order, loading shapes, new-form path, and the two screens that use it.
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BudgetDetail } from "@/src/modules/buying/budgets/budget-detail";
import { ContractForm } from "@/src/modules/buying/contracts/contract-form";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { RecordGate, gateFor } from "./record-gate";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

type Rec = { name: string; qty: number };
const back = { label: "Back to widgets", href: "/buying/widgets" };

function gate(props: Partial<React.ComponentProps<typeof RecordGate<Rec>>>, body = vi.fn((r: Rec) => <p>Body {r?.name ?? "new"}</p>)) {
  const view = render(
    <RecordGate<Rec> id="w1" isPending={false} record={{ name: "Acme", qty: 3 }} noun="widget" back={back} {...props}>
      {body}
    </RecordGate>,
  );
  return { ...view, body };
}

beforeEach(() => localStorage.clear());

describe("RecordGate edges", () => {
  it("allowed undefined counts as allowed", () => {
    gate({ allowed: undefined });
    expect(screen.getByText("Body Acme")).toBeInTheDocument();
    expect(screen.queryByText("You can view this but not change it.")).toBeNull();
  });

  it("allowed false wins over pending and never calls children", () => {
    const { body } = gate({ allowed: false, isPending: true, record: undefined, loading: { eyebrow: "Buying", title: "Edit widget" } });
    expect(screen.getByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByText("Edit widget")).toBeNull();
    expect(body).not.toHaveBeenCalled();
  });

  it("allowed false also wins on a new form", () => {
    gate({ allowed: false, id: undefined, readOnlyText: "Only sourcing adds widgets." });
    expect(screen.getByText("Only sourcing adds widgets.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to widgets" })).toHaveAttribute("href", "/buying/widgets");
  });

  it("not-found title uses the noun exactly, with the back link href and label", () => {
    const { body } = gate({ record: null, noun: "purchase order" });
    expect(screen.getByText("We could not find this purchase order.")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Back to widgets" });
    expect(link).toHaveAttribute("href", "/buying/widgets");
    expect(body).not.toHaveBeenCalled();
  });

  it("record undefined (not just null) with an id is not-found", () => {
    gate({ record: undefined });
    expect(screen.getByText("We could not find this widget.")).toBeInTheDocument();
  });

  it("a record with falsy fields still renders the children with that record", () => {
    const rec = { name: "", qty: 0 };
    const { body } = gate({ record: rec }, vi.fn((r: Rec) => <p>qty {r.qty}</p>));
    expect(screen.getByText("qty 0")).toBeInTheDocument();
    expect(body).toHaveBeenCalledWith(rec);
  });

  it("loading given as a string renders that text", () => {
    gate({ isPending: true, loading: "Loading widget…" });
    expect(screen.getByText("Loading widget…")).toBeInTheDocument();
    expect(screen.queryByText(/Body/)).toBeNull();
  });

  it("loading given as a fragment renders all its parts and no PageHeader", () => {
    gate({ isPending: true, loading: <><span>Part one</span><span>Part two</span></> });
    expect(screen.getByText("Part one")).toBeInTheDocument();
    expect(screen.getByText("Part two")).toBeInTheDocument();
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("loading as {eyebrow,title} renders a PageHeader heading", () => {
    gate({ isPending: true, loading: { eyebrow: "Buying", title: "Edit widget" } });
    expect(screen.getByRole("heading", { name: "Edit widget" })).toBeInTheDocument();
    expect(screen.getByText("Buying")).toBeInTheDocument();
  });

  it("missing loading renders nothing while pending", () => {
    const { container, body } = gate({ isPending: true, loading: undefined });
    expect(container).toBeEmptyDOMElement();
    expect(body).not.toHaveBeenCalled();
  });

  it("pending with a record already present still shows loading", () => {
    gate({ isPending: true, loading: "Loading widget…" });
    expect(screen.queryByText("Body Acme")).toBeNull();
  });

  it("id undefined skips loading and not-found and passes the missing record through", () => {
    const { body } = gate({ id: undefined, isPending: true, record: null, loading: "Loading widget…" });
    expect(screen.getByText("Body new")).toBeInTheDocument();
    expect(screen.queryByText("Loading widget…")).toBeNull();
    expect(screen.queryByText(/could not find/)).toBeNull();
    expect(body).toHaveBeenCalledWith(undefined);
  });

  it("id as an empty string is treated as a new form", () => {
    gate({ id: "", isPending: true, record: undefined, loading: "Loading widget…" });
    expect(screen.getByText("Body new")).toBeInTheDocument();
  });
});

describe("RecordGate in the screens that use it", () => {
  it("budget detail shows the busy skeleton while data loads, then the budget", async () => {
    const { container } = renderAs(<BudgetDetail id="bud-ss27-unisex-tops" />);
    expect(container.querySelector("[aria-busy]")).not.toBeNull();
    expect(screen.queryByText(/could not find/)).toBeNull();
    expect(await screen.findByRole("heading", { name: "SS27 · Unisex tops" })).toBeInTheDocument();
    expect(container.querySelector("[aria-busy]")).toBeNull();
  });

  it("budget detail unknown id shows the plain back link to budgets", async () => {
    renderAs(<BudgetDetail id="bud-nope" />);
    expect(await screen.findByText("We could not find this budget.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to budgets" })).toHaveAttribute("href", "/buying/budgets");
  });

  it("contract form for an existing id shows the Edit contract header while loading", async () => {
    renderAs(<ContractForm id="ct-bursa-terry" />);
    expect(screen.getByRole("heading", { name: "Edit contract" })).toBeInTheDocument();
    expect(await screen.findByDisplayValue("Terry towelling supply")).toBeInTheDocument();
  });

  it("contract form on the new path never shows the edit header or not-found", async () => {
    renderAs(<ContractForm />);
    expect(screen.queryByText(/could not find/)).toBeNull();
    expect(await screen.findByLabelText("What the contract covers")).toHaveValue("");
    expect(screen.queryByText(/could not find/)).toBeNull();
  });

  it("contract form as a designer shows the read-only notice with the default text", () => {
    renderAs(<ContractForm id="ct-bursa-terry" />, "usr-kabir");
    expect(screen.getByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.getByText("Sourcing and the founder keep this list.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to contracts" })).toHaveAttribute("href", "/buying/contracts");
    expect(screen.queryByRole("heading", { name: "Edit contract" })).toBeNull();
  });
});

describe("gateFor edges (E30.6)", () => {
  const loadingHdr = { eyebrow: "Buying", title: "Edit widget" };
  const base = { id: "w1", isPending: false, record: { name: "Acme", qty: 3 } as Rec | null | undefined, noun: "widget", back, loading: loadingHdr };

  it("AC2 allowed false beats pending: read-only node, no loading header", () => {
    render(<>{gateFor({ ...base, allowed: false, isPending: true, record: undefined })}</>);
    expect(screen.getByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Edit widget" })).toBeNull();
  });

  it("AC2 pending without an id returns null (new form)", () => {
    expect(gateFor({ ...base, id: undefined, isPending: true, record: undefined })).toBeNull();
    expect(gateFor({ ...base, id: "", isPending: true, record: null })).toBeNull();
  });

  it("AC2 pending with an id returns the loading header even when a record exists", () => {
    render(<>{gateFor({ ...base, isPending: true })}</>);
    expect(screen.getByRole("heading", { name: "Edit widget" })).toBeInTheDocument();
  });

  it("AC2 pending with no loading given returns a node that renders nothing (not null)", () => {
    const node = gateFor({ ...base, isPending: true, loading: undefined });
    expect(node).not.toBeNull();
    const { container } = render(<>{node}</>);
    expect(container).toBeEmptyDOMElement();
  });

  it("AC2 falsy-but-non-null records (0, '', false) are ready: null", () => {
    for (const record of [0, "", false]) {
      expect(gateFor<number | string | boolean>({ ...base, record })).toBeNull();
    }
  });

  it("AC2 record null and record undefined with an id are both not-found", () => {
    for (const record of [null, undefined]) {
      const { unmount } = render(<>{gateFor({ ...base, record })}</>);
      expect(screen.getByText("We could not find this widget.")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Back to widgets" })).toHaveAttribute("href", "/buying/widgets");
      unmount();
    }
  });

  it("AC2 RecordGate still renders children with a falsy record (0) and calls them once", () => {
    const body = vi.fn((r: number) => <p>value {String(r)}</p>);
    render(
      <RecordGate<number> id="w1" isPending={false} record={0} noun="widget" back={back}>
        {body}
      </RecordGate>,
    );
    expect(screen.getByText("value 0")).toBeInTheDocument();
    expect(body).toHaveBeenCalledTimes(1);
    expect(body).toHaveBeenCalledWith(0);
  });

  it("AC2 RecordGate on a new form maps a null record to undefined for children", () => {
    const body = vi.fn((r: Rec | undefined) => <p>Body {r?.name ?? "new"}</p>);
    render(
      <RecordGate<Rec> isPending={false} record={null} noun="widget" back={back}>
        {body}
      </RecordGate>,
    );
    expect(screen.getByText("Body new")).toBeInTheDocument();
    expect(body).toHaveBeenCalledWith(undefined);
  });
});
