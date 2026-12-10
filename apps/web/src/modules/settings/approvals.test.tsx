import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { approvalRuleRepo } from "@/src/modules/approvals/data";

import { ApprovalRulesPage } from "./approvals-page";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => localStorage.clear());
const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<ApprovalRulesPage />, { wrapper: AppProviders });
};

describe("Approval rules page", () => {
  it("lists the demo rules with the demo-thresholds note", async () => {
    as("usr-sujith");
    expect(await screen.findByText("Orders from ₹10,00,000")).toBeInTheDocument();
    expect(screen.getByText("Demo thresholds — ENZI to confirm.")).toBeInTheDocument();
    expect(screen.getByText("Founder then Finance")).toBeInTheDocument();
    expect(screen.getByText("Work orders from ₹1,00,000")).toBeInTheDocument();
  });

  it("is read-only for anyone but the founder", async () => {
    as("usr-farah");
    await screen.findByText("Orders from ₹10,00,000");
    expect(screen.queryByRole("button", { name: "Add a rule" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Edit / })).not.toBeInTheDocument();
    expect(screen.getByText(/Only the founder can change these/)).toBeInTheDocument();
  });

  it("switches a rule off", async () => {
    as("usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Switch off Every template" }));
    await waitFor(async () => expect((await approvalRuleRepo.get("rule-template"))?.active).toBe(false));
    expect(await screen.findByRole("button", { name: "Switch on Every template" })).toBeInTheDocument();
  });

  it("adds a rule, and refuses one without a name or a value", async () => {
    as("usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    fireEvent.click(screen.getByRole("button", { name: "Add the rule" }));
    expect(await screen.findByText("Give the rule a name")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Big orders" } });
    fireEvent.change(screen.getByLabelText("From value (₹)"), { target: { value: "5000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Add the rule" }));
    await waitFor(async () => expect((await approvalRuleRepo.list({ pageSize: 50 })).items.some((r) => r.name === "Big orders" && r.minValueInr === 5000000 && r.levels[0] === "founder")).toBe(true));
  });

  it("edits a rule", async () => {
    as("usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Edit Orders from ₹2,00,000" }));
    fireEvent.change(screen.getByLabelText("From value (₹)"), { target: { value: "250000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the rule" }));
    await waitFor(async () => expect((await approvalRuleRepo.get("rule-po-200000"))?.minValueInr).toBe(250000));
    expect(within(await screen.findByRole("table")).getByText(/₹2,50,000 and above/)).toBeInTheDocument();
  });
});
