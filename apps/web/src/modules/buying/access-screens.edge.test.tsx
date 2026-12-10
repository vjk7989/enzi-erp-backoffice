// S1.20.4c edges: buying screens gate their create buttons and direct URLs with can() (ADR-030, addendum 2).
// Every expectation is read from the ACTIONS/ROLES matrix through the seed user of each role.
import { ROLES, can } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import seedUsers from "@/src/data/seed/users.json";
import { SESSION_KEY, useSession } from "@/src/data/session";

import { QuoteCompare } from "./quotes/compare";
import { quoteRepo } from "./quotes/data";
import { QuoteForm } from "./quotes/form";
import { QuoteList } from "./quotes/list";
import { requisitionRepo } from "./requisitions/data";
import { RequisitionForm } from "./requisitions/form";
import { RequisitionList } from "./requisitions/list";
import { SampleForm } from "./samples/form";
import { SampleList } from "./samples/list";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  usePathname: () => "/buying",
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

beforeAll(() => {
  Element.prototype.scrollIntoView ??= vi.fn();
  Element.prototype.hasPointerCapture ??= vi.fn(() => false);
  Element.prototype.releasePointerCapture ??= vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  toast.mockClear();
});

const VIEW_ONLY = "You can view this but not change it.";
const ROLE_IDS = ROLES.map((r) => r.id);
const userOf = (role: UserRole) => seedUsers.find((u) => u.role === role)!.id;
const allows = (role: UserRole, key: string) => can({ role, status: "active" }, key);
const as = (role: UserRole, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, userOf(role));
  return render(ui, { wrapper: AppProviders });
};

describe("create buttons on the lists are gated", () => {
  it.each(ROLE_IDS)("%s: 'New requisition' iff requisition.raise", async (role) => {
    as(role, <RequisitionList />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "New requisition" }) !== null).toBe(allows(role, "requisition.raise"));
  });

  it.each(ROLE_IDS)("%s: 'Ask suppliers for quotes' iff quote.manage", async (role) => {
    as(role, <QuoteList />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Ask suppliers for quotes" }) !== null).toBe(allows(role, "quote.manage"));
  });

  it.each(ROLE_IDS)("%s: 'Ask for a sample' iff sample.manage", async (role) => {
    as(role, <SampleList />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Ask for a sample" }) !== null).toBe(allows(role, "sample.manage"));
  });
});

describe("direct new URLs without the action show the view-only page", () => {
  it.each(ROLE_IDS)("%s at /buying/requisitions/new: form iff requisition.raise", async (role) => {
    as(role, <RequisitionForm />);
    if (allows(role, "requisition.raise")) {
      await screen.findByRole("heading", { level: 1 });
      expect(screen.queryByText(VIEW_ONLY)).toBeNull();
    } else {
      expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Back to requisitions" })).toHaveAttribute("href", "/buying/requisitions");
      expect(screen.queryByRole("button", { name: /Save|Submit/ })).toBeNull();
    }
  });

  it.each(ROLE_IDS)("%s at /buying/samples/new: form iff sample.manage", async (role) => {
    as(role, <SampleForm />);
    if (allows(role, "sample.manage")) {
      expect(await screen.findByRole("heading", { level: 1, name: "Which sample do you want?" })).toBeInTheDocument();
      expect(screen.queryByText(VIEW_ONLY)).toBeNull();
    } else {
      expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Back to samples" })).toHaveAttribute("href", "/buying/samples");
      expect(screen.queryByRole("heading", { name: "Which sample do you want?" })).toBeNull();
    }
  });

  it.each(ROLE_IDS)("%s at /buying/quotes/new: form iff quote.manage OR requisition.raise", async (role) => {
    as(role, <QuoteForm />);
    if (allows(role, "quote.manage") || allows(role, "requisition.raise")) {
      expect(await screen.findByRole("button", { name: "Save as a draft" })).toBeInTheDocument();
      expect(screen.queryByText(VIEW_ONLY)).toBeNull();
    } else {
      expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Back to quotes" })).toHaveAttribute("href", "/buying/quotes");
      expect(screen.queryByRole("button", { name: "Save as a draft" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Send to the chosen suppliers" })).toBeNull();
    }
  });

  it.each(ROLE_IDS)("%s at compare-award on a request with quotes in: award iff quote.award, else view-only", async (role) => {
    as(role, <QuoteCompare id="rfq-001" />);
    await screen.findByRole("heading", { level: 1 });
    if (allows(role, "quote.award")) {
      expect(screen.queryByText(VIEW_ONLY)).toBeNull();
      expect(screen.getAllByRole("button", { name: /^Award everything to/ }).length).toBeGreaterThan(0);
    } else {
      expect(screen.getByText(VIEW_ONLY)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Award everything to/ })).toBeNull();
    }
  });

  it("an awarded request shows no award button and no view-only line to anyone (nothing left to change)", async () => {
    as("qc", <QuoteCompare id="rfq-004" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /^Award everything to/ })).toBeNull();
    expect(screen.queryByText(VIEW_ONLY)).toBeNull();
  });
});

describe("the quote form: drafting needs requisition.raise, sending needs quote.manage", () => {
  const drafters = ROLE_IDS.filter((r) => allows(r, "requisition.raise") && !allows(r, "quote.manage"));
  const converters = ROLE_IDS.filter((r) => allows(r, "requisition.approve"));
  const nonConverters = ROLE_IDS.filter((r) => (allows(r, "quote.manage") || allows(r, "requisition.raise")) && !allows(r, "requisition.approve"));
  const NOT_FROM_REQ = "Only someone who can approve requisitions can turn this one into a quote request.";

  const fill = async () => {
    fireEvent.change(await screen.findByLabelText("What are you asking for?"), { target: { value: "Rib trims" } });
    fireEvent.change(screen.getByLabelText("Answer by"), { target: { value: "2099-01-15" } });
    fireEvent.change(screen.getByLabelText("Describe item 1"), { target: { value: "Rib 1x1" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Shree Textiles Surat/ }));
  };

  it("there is at least one role that may draft but not send", () => expect(drafters.length).toBeGreaterThan(0));

  it.each(drafters)("%s cannot send: the request is refused and nothing is saved", async (role) => {
    as(role, <QuoteForm />);
    await fill();
    fireEvent.click(screen.getByRole("button", { name: "Send to the chosen suppliers" }));
    expect(await screen.findByText("Only sourcing or the founder can do that.")).toBeInTheDocument();
    expect((await quoteRepo.list()).total).toBe(5);
    expect(push).not.toHaveBeenCalled();
  });

  it.each(drafters)("%s can save a draft, which stays a draft", async (role) => {
    as(role, <QuoteForm />);
    await fill();
    fireEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await quoteRepo.list({ pageSize: 50 })).items.find((r) => r.number === "RFQ-000006");
    expect(made?.status).toBe("draft");
    expect(made?.requisitionId).toBeUndefined();
  });

  it.each(nonConverters)("%s with ?fromRequisition= gets the view-only page and nothing is created", async (role) => {
    as(role, <QuoteForm fromRequisition="req-003" />);
    expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
    expect(screen.getByText(NOT_FROM_REQ)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to quotes" })).toHaveAttribute("href", "/buying/quotes");
    expect(screen.queryByRole("button", { name: "Save as a draft" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send to the chosen suppliers" })).toBeNull();
    expect(screen.queryByDisplayValue("Linen poplin for the spring shirts")).toBeNull();
    expect((await quoteRepo.list()).total).toBe(5);
    expect((await requisitionRepo.get("req-003"))?.status).toBe("approved");
  });

  it.each(converters)("%s with ?fromRequisition= gets the prefilled form", async (role) => {
    as(role, <QuoteForm fromRequisition="req-003" />);
    expect(await screen.findByDisplayValue("Linen poplin for the spring shirts")).toBeInTheDocument();
    expect(screen.queryByText(VIEW_ONLY)).toBeNull();
    expect(screen.queryByText(NOT_FROM_REQ)).toBeNull();
  });

  it("an auditor with ?fromRequisition= gets the general view-only page, not the requisition sentence", async () => {
    as("auditor", <QuoteForm fromRequisition="req-003" />);
    expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
    expect(screen.queryByText(NOT_FROM_REQ)).toBeNull();
  });

  it("sourcing (quote.manage) sends from the requisition", async () => {
    as("sourcing", <QuoteForm fromRequisition="req-003" />);
    await screen.findByDisplayValue("Linen poplin for the spring shirts");
    fireEvent.change(screen.getByLabelText("Answer by"), { target: { value: "2099-01-15" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Shree Textiles Surat/ }));
    fireEvent.click(screen.getByRole("button", { name: "Send to the chosen suppliers" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("RFQ-000006 is sent to 1 supplier."));
    expect((await requisitionRepo.get("req-003"))?.status).toBe("converted");
  });
});

describe("a role change mid-session re-gates the screen", () => {
  function Switch({ to }: { to: string }) {
    const { setUser } = useSession();
    return (
      <button type="button" onClick={() => setUser(to)}>
        switch
      </button>
    );
  }

  it("sourcing → auditor: the create button disappears and the form turns view-only", async () => {
    localStorage.setItem(SESSION_KEY, userOf("sourcing"));
    render(
      <>
        <Switch to={userOf("auditor")} />
        <RequisitionList />
        <SampleForm />
      </>,
      { wrapper: AppProviders },
    );
    expect(await screen.findByRole("link", { name: "New requisition" })).toBeInTheDocument();
    expect(screen.queryByText(VIEW_ONLY)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "switch" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "New requisition" })).toBeNull());
    expect(screen.getByText(VIEW_ONLY)).toBeInTheDocument();
  });

  it("auditor → founder: the compare page goes from view-only to award buttons", async () => {
    localStorage.setItem(SESSION_KEY, userOf("auditor"));
    render(
      <>
        <Switch to={userOf("founder")} />
        <QuoteCompare id="rfq-001" />
      </>,
      { wrapper: AppProviders },
    );
    expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "switch" }));
    await waitFor(() => expect(screen.queryByText(VIEW_ONLY)).toBeNull());
    expect(screen.getAllByRole("button", { name: /^Award everything to/ }).length).toBeGreaterThan(0);
  });
});
