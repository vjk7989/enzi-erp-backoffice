import { fireEvent, render, screen, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { QuoteCompare } from "./quotes/compare";
import { QuoteDetail } from "./quotes/detail";
import { QuoteForm } from "./quotes/form";
import { QuoteList } from "./quotes/list";
import { RequisitionDetail } from "./requisitions/detail";
import { RequisitionForm } from "./requisitions/form";
import { RequisitionList } from "./requisitions/list";
import { SampleDetail } from "./samples/detail";
import { SampleForm } from "./samples/form";
import { SampleList } from "./samples/list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const as = (userId: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const VIEW_ONLY = "You can view this but not change it.";
const AUDITOR = "usr-anil";

beforeEach(() => localStorage.clear());

describe("the auditor reads and changes nothing", () => {
  it("lists have no create button", async () => {
    for (const [ui, name] of [
      [<RequisitionList key="r" />, "New requisition"],
      [<QuoteList key="q" />, "Ask suppliers for quotes"],
      [<SampleList key="s" />, "Ask for a sample"],
    ] as const) {
      const { unmount } = as(AUDITOR, ui);
      await screen.findAllByRole("link");
      expect(screen.queryByRole("link", { name })).toBeNull();
      unmount();
    }
  });

  it("a direct URL to a new-record form says the page is view only", async () => {
    for (const ui of [<RequisitionForm key="r" />, <QuoteForm key="q" />, <SampleForm key="s" />]) {
      const { unmount } = as(AUDITOR, ui);
      expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Save|Send|Ask/ })).toBeNull();
      unmount();
    }
  });

  it("record pages show the record but none of the action buttons", async () => {
    const { unmount } = as(AUDITOR, <RequisitionDetail id="req-002" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /Approve|Reject|Withdraw|Send to sourcing/ })).toBeNull();
    unmount();
    const q = as(AUDITOR, <QuoteDetail id="rfq-001" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /Record a quote|Cancel this request/ })).toBeNull();
    q.unmount();
    as(AUDITOR, <SampleDetail id="smp-002" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /Approve as|Reject it|has arrived|Ask for round/ })).toBeNull();
  });

  it("the comparison can be read but not awarded", async () => {
    as(AUDITOR, <QuoteCompare id="rfq-001" />);
    expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Award everything to/ })).toBeNull();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });
});

describe("a role without the action", () => {
  it("the designer can approve their sample step but cannot mark it received, run quotes or award", async () => {
    const a = as("usr-kabir", <SampleDetail id="smp-002" />);
    expect(await screen.findByRole("button", { name: "Approve as designer" })).toBeInTheDocument();
    a.unmount();
    const b = as("usr-kabir", <SampleDetail id="smp-001" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "The sample has arrived" })).toBeNull();
    b.unmount();
    const c = as("usr-kabir", <QuoteCompare id="rfq-001" />);
    expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
    c.unmount();
    as("usr-kabir", <SampleForm />);
    expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
  });

  it("the warehouse cannot approve a requisition or raise one", async () => {
    const a = as("usr-rajesh", <RequisitionDetail id="req-002" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Approve this requisition" })).toBeNull();
    a.unmount();
    as("usr-rajesh", <RequisitionList />);
    await screen.findAllByRole("link");
    expect(within(document.body).queryByRole("link", { name: "New requisition" })).not.toBeNull();
  });

  it("sourcing keeps every action", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    fireEvent.change(await screen.findByLabelText(/Why this supplier/), { target: { value: "x" } });
    expect(screen.getByRole("button", { name: "Award everything to Bursa Dokuma Mills" })).toBeInTheDocument();
  });
});

describe("a quote request from a requisition needs requisition.approve", () => {
  it("the designer, who may draft a plain quote request, cannot start one from a requisition", async () => {
    const a = as("usr-kabir", <QuoteForm />);
    expect(await screen.findByRole("button", { name: "Save as a draft" })).toBeInTheDocument();
    a.unmount();
    as("usr-kabir", <QuoteForm fromRequisition="req-003" />);
    expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
    expect(screen.getByText("Only someone who can approve requisitions can turn this one into a quote request.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save as a draft|Send to/ })).toBeNull();
  });
});
