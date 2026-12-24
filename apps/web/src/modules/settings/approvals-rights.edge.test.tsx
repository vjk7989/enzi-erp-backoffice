import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Right } from "@enzi/domain/access";
import type { ApprovalRule } from "@enzi/domain/procurement/approvals";

import { AppProviders } from "@/src/data/providers";
import { saveRights } from "@/src/data/role-permissions";
import { SESSION_KEY } from "@/src/data/session";
import { approvalRuleRepo } from "@/src/modules/approvals/data";

import { ApprovalRulesPage } from "./approvals-page";

/* Edge cases for E24.4: approval rules whose level names a role that lost the right to approve. */

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
});

const RULE = "rule-po-1000000";
const NAME = "Orders from ₹10,00,000";
const LOST: Right = { role: "finance", kind: "action", key: "po.approve", allowed: false };
const MARK = " (no longer allowed to approve)";
const LACKS = (role: string, right = "Approve purchase orders") => `${role} no longer has "${right}".`;

const open = () => {
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  render(<ApprovalRulesPage />, { wrapper: AppProviders });
};
/** The seeded rule "Founder then Finance", switched off, after Finance lost the right. */
const lostRight = async () => {
  await approvalRuleRepo.update(RULE, { active: false });
  await saveRights([LOST]);
  open();
};
const level = (n: number) => screen.getByRole("combobox", { name: `Level ${n}` });
const choose = async (n: number, option: string) => {
  fireEvent.pointerDown(level(n), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
  await waitFor(() => expect(level(n)).toHaveTextContent(option));
};
const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
const addOff = (rule: Pick<ApprovalRule, "document" | "name" | "levels">) => approvalRuleRepo.create({ ...rule, minValueInr: 0, active: false });

describe("edge: switching on a rule whose role lost the right", () => {
  it("is refused with one message and changes nothing; giving the right back clears it and the rule goes on", async () => {
    await lostRight();
    const before = await approvalRuleRepo.get(RULE);
    await press(`Switch on ${NAME}`);
    await press(`Switch on ${NAME}`);
    expect(await screen.findAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(`${NAME} stays off: ${LACKS("Finance")}`);
    expect(await approvalRuleRepo.get(RULE)).toEqual(before);
    expect(toast).not.toHaveBeenCalled();

    await act(() => saveRights([]));
    await press(`Switch on ${NAME}`);
    await waitFor(async () => expect((await approvalRuleRepo.get(RULE))?.active).toBe(true));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("two roles without the right still give one message, and other rules can be switched", async () => {
    const { id } = await addOff({ document: "work-order", name: "Old work", levels: ["qc", "sourcing"] });
    open();
    await press("Switch on Old work");
    expect(await screen.findAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(LACKS("Quality control"));
    await press("Switch off Every template");
    await waitFor(async () => expect((await approvalRuleRepo.get("rule-template"))?.active).toBe(false));
    expect(screen.queryByRole("alert")).toBeNull();
    expect((await approvalRuleRepo.get(id))?.active).toBe(false);
  });
});

describe("edge: the rule dialog keeps a level that lost the right", () => {
  it("every such level is marked, and Save is refused until the last one is changed", async () => {
    const { id } = await addOff({ document: "template", name: "Old template", levels: ["sourcing", "finance"] });
    open();
    await press("Edit Old template");
    expect(level(1)).toHaveTextContent(`Sourcing${MARK}`);
    expect(level(2)).toHaveTextContent(`Finance${MARK}`);
    expect(screen.getByText(`${LACKS("Finance", "Approve PO templates")} Pick another role or remove this level.`)).toBeInTheDocument();

    await choose(1, "Founder");
    await press("Save the rule");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect((await approvalRuleRepo.get(id))?.levels).toEqual(["sourcing", "finance"]);

    await choose(2, "No level 2");
    await press("Save the rule");
    await waitFor(async () => expect((await approvalRuleRepo.get(id))?.levels).toEqual(["founder"]));
    expect((await approvalRuleRepo.get(id))?.active).toBe(false);
  });

  it("removing the only level asks for one instead of saving an empty rule", async () => {
    const { id } = await addOff({ document: "template", name: "Only sourcing", levels: ["sourcing"] });
    open();
    await press("Edit Only sourcing");
    await choose(1, "No level 1");
    await press("Save the rule");
    expect(await screen.findByText("Choose at least one level")).toBeInTheDocument();
    expect((await approvalRuleRepo.get(id))?.levels).toEqual(["sourcing"]);
  });

  it("a right lost while the dialog is open is caught before the new rule is saved", async () => {
    await approvalRuleRepo.update(RULE, { active: false });
    open();
    await press("Add a rule");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Late" } });
    fireEvent.change(screen.getByLabelText("From value (₹)"), { target: { value: "1" } });
    await choose(2, "Finance");
    await act(() => saveRights([LOST]));
    expect(level(2)).toHaveTextContent(`Finance${MARK}`);
    await press("Add the rule");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect((await approvalRuleRepo.list({ pageSize: 50 })).items.some((r) => r.name === "Late")).toBe(false);
  });
});
