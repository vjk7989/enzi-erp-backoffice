import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { approvalRuleRepo } from "@/src/modules/approvals/data";

import { ApprovalRulesPage } from "./approvals-page";

/* Edge cases for SB1.1: Settings → Approval rules per role, level choices and validation. */

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => localStorage.clear());

const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<ApprovalRulesPage />, { wrapper: AppProviders });
};
const open = (combo: HTMLElement) => fireEvent.pointerDown(combo, { button: 0, ctrlKey: false, pointerType: "mouse" });
const optionNames = async () => (await screen.findAllByRole("option")).map((o) => o.textContent);

describe("edge: read-only for everyone but the founder", () => {
  it.each(["usr-aditi", "usr-kabir", "usr-meera", "usr-farah", "usr-rajesh", "usr-priya", "usr-anil"])("%s sees the rules and the note but no Add, Edit or Switch", async (id) => {
    as(id);
    await screen.findByText("Orders from ₹2,00,000");
    expect(screen.getByText("Demo thresholds — ENZI to confirm.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a rule" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit / })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Switch (off|on) / })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: /Actions/ })).toBeNull();
  });

  it("the founder sees Add, and Edit plus Switch off on each of the four rules", async () => {
    as("usr-sujith");
    await screen.findByText("Orders from ₹2,00,000");
    expect(screen.getByRole("button", { name: "Add a rule" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Edit / })).toHaveLength(4);
    expect(screen.getAllByRole("button", { name: /^Switch off / })).toHaveLength(4);
  });

  it("an open-ended rule reads 'and above'", async () => {
    as("usr-farah");
    expect(await screen.findByText("₹2,00,000 and above")).toBeInTheDocument();
    expect(screen.getByText("₹10,00,000 and above")).toBeInTheDocument();
  });
});

describe("edge: level choices are only roles that hold the approve action", () => {
  it("purchase order: Founder and Finance only", async () => {
    as("usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    open(screen.getByRole("combobox", { name: "Level 1" }));
    expect(await optionNames()).toEqual(["Founder", "Finance"]);
  });

  it("level 2 and 3 also offer 'No level'", async () => {
    as("usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    open(screen.getByRole("combobox", { name: "Level 2" }));
    expect(await optionNames()).toEqual(["No level 2", "Founder", "Finance"]);
  });

  it("template: Founder only (template.approve)", async () => {
    as("usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    open(screen.getByRole("combobox", { name: "Applies to" }));
    fireEvent.click(await screen.findByRole("option", { name: "PO template" }));
    open(screen.getByRole("combobox", { name: "Level 1" }));
    expect(await optionNames()).toEqual(["Founder"]);
  });
});

describe("edge: rule form validation", () => {
  const fill = async (name: string, min: string, max = "") => {
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: name } });
    fireEvent.change(screen.getByLabelText("From value (₹)"), { target: { value: min } });
    fireEvent.change(screen.getByLabelText("Up to value (₹, optional)"), { target: { value: max } });
    fireEvent.click(screen.getByRole("button", { name: "Add the rule" }));
  };
  const count = async () => (await approvalRuleRepo.list({ pageSize: 50 })).items.length;

  it("a top value below the bottom value is refused and nothing is saved", async () => {
    as("usr-sujith");
    await fill("Band", "500000", "499999");
    expect(await screen.findByText("The top value cannot be below the bottom value")).toBeInTheDocument();
    expect(await count()).toBe(4);
  });

  it("a top value equal to the bottom value is accepted", async () => {
    as("usr-sujith");
    await fill("One value", "500000", "500000");
    await waitFor(async () => expect(await count()).toBe(5));
  });

  it("a negative bottom value is refused", async () => {
    as("usr-sujith");
    await fill("Negative", "-1");
    expect(await screen.findByText("Enter a value of zero or more")).toBeInTheDocument();
    expect(await count()).toBe(4);
  });

  it("an empty bottom value is refused", async () => {
    as("usr-sujith");
    await fill("Empty", "  ");
    expect(await screen.findByText(/Enter a number|Enter a value/)).toBeInTheDocument();
    expect(await count()).toBe(4);
  });

  it("switching a rule off and on again keeps it in the list", async () => {
    as("usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Switch off Orders from ₹2,00,000" }));
    await waitFor(async () => expect((await approvalRuleRepo.get("rule-po-200000"))?.active).toBe(false));
    const table = screen.getByRole("table");
    expect(within(table).getByText("Switched off")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Switch on Orders from ₹2,00,000" }));
    await waitFor(async () => expect((await approvalRuleRepo.get("rule-po-200000"))?.active).toBe(true));
  });
});
