import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { submit, type ApprovalActor, type ApprovalState } from "@enzi/domain/procurement/approvals";
import type { UserRole } from "@enzi/domain";

import { ApprovalPanel } from "./approval-panel";

/* Edge cases for SB1.1: ApprovalPanel buttons per permission and the reject/return dialogs. */

const AT = "2026-12-10T10:00:00.000Z";
const who = (role: UserRole, over: Partial<ApprovalActor> = {}): ApprovalActor => ({ id: `u-${role}`, name: role, role, ...over });
const aditi = who("sourcing", { id: "u-aditi", name: "Aditi" });
const round = (levels: UserRole[], by: ApprovalActor = aditi): ApprovalState => {
  const r = submit(levels, by, AT);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const show = (state: ApprovalState, user: ApprovalActor, document: "po" | "template" | "work-order" = "po") => {
  const onAct = vi.fn();
  render(<ApprovalPanel state={state} document={document} user={user} onAct={onAct} />);
  return { onAct, panel: screen.getByLabelText("Approval") };
};
const buttons = (panel: HTMLElement) => within(panel).queryAllByRole("button").map((b) => b.textContent);

describe("edge: ApprovalPanel buttons per person", () => {
  it.each([
    ["founder at the founder level", ["founder"], who("founder"), ["Approve", "Return for changes", "Reject"]],
    ["finance at the founder level", ["founder"], who("finance"), []],
    ["finance at the finance level", ["finance"], who("finance"), ["Approve", "Return for changes", "Reject"]],
    ["founder at the finance level", ["finance"], who("founder"), []],
    ["auditor anywhere", ["founder"], who("auditor"), []],
    ["sourcing at a sourcing level (no po.approve)", ["sourcing"], who("sourcing"), []],
    ["a switched-off founder", ["founder"], who("founder", { status: "inactive" }), []],
  ] as const)("%s", (_n, levels, user, expected) => {
    const { panel } = show(round([...levels]), user);
    expect(buttons(panel)).toEqual(expected);
  });

  it("the submitter sees Withdraw only", () => {
    const { panel } = show(round(["founder"]), aditi);
    expect(buttons(panel)).toEqual(["Withdraw"]);
  });

  it("another sourcing user does not see Withdraw", () => {
    const { panel } = show(round(["founder"]), who("sourcing", { id: "u-other" }));
    expect(buttons(panel)).toEqual([]);
  });

  it("records: a founder who submitted sees both the decision buttons and Withdraw", () => {
    const f = who("founder");
    const { panel } = show(round(["founder"], f), f);
    expect(buttons(panel)).toEqual(["Approve", "Return for changes", "Reject", "Withdraw"]);
  });

  it("finance gets no buttons on a template even at a finance level (template.approve is founder only)", () => {
    const { panel } = show(round(["finance"]), who("finance"), "template");
    expect(buttons(panel)).toEqual([]);
  });

  it("a finished round (rejected) shows no buttons, the note and no 'waiting' line", () => {
    const s: ApprovalState = { ...round(["founder"]), outcome: "rejected", levels: [{ role: "founder", status: "rejected", by: "Sujith", at: AT, note: "too dear" }] };
    const { panel } = show(s, who("founder"));
    expect(buttons(panel)).toEqual([]);
    expect(within(panel).getByText(/too dear/)).toBeInTheDocument();
    expect(within(panel).getByText("Rejected")).toBeInTheDocument();
    expect(within(panel).queryByText(/Waiting for/)).toBeNull();
  });

  it("a person who cannot decide sees who it is waiting for", () => {
    const { panel } = show(round(["founder", "finance"]), who("qc"));
    expect(within(panel).getByText("Waiting for founder to decide.")).toBeInTheDocument();
    expect(within(panel).getByText("Level 2 · Finance")).toBeInTheDocument();
  });
});

describe("edge: ApprovalPanel actions", () => {
  it("Approve calls onAct once with approve", () => {
    const { onAct, panel } = show(round(["founder"]), who("founder"));
    fireEvent.click(within(panel).getByRole("button", { name: "Approve" }));
    expect(onAct).toHaveBeenCalledTimes(1);
    expect(onAct).toHaveBeenCalledWith({ type: "approve" });
  });

  it.each(["", "   ", "\n "])("reject with %j is refused in the dialog and onAct is not called", async (note) => {
    const { onAct, panel } = show(round(["founder"]), who("founder"));
    fireEvent.click(within(panel).getByRole("button", { name: "Reject" }));
    fireEvent.change(await screen.findByLabelText("Reason"), { target: { value: note } });
    fireEvent.click(screen.getByRole("button", { name: "Reject it" }));
    expect(await screen.findByText("Say why you are rejecting it.")).toBeInTheDocument();
    expect(onAct).not.toHaveBeenCalled();
  });

  it("reject with a reason passes it on", async () => {
    const { onAct, panel } = show(round(["founder"]), who("founder"));
    fireEvent.click(within(panel).getByRole("button", { name: "Reject" }));
    fireEvent.change(await screen.findByLabelText("Reason"), { target: { value: "Freight" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject it" }));
    expect(onAct).toHaveBeenCalledWith({ type: "reject", note: "Freight" });
  });

  // Spec: "Return needs a comment."
  it("return with an empty comment is refused in the dialog", async () => {
    const { onAct, panel } = show(round(["founder"]), who("founder"));
    fireEvent.click(within(panel).getByRole("button", { name: "Return for changes" }));
    fireEvent.click(await screen.findByRole("button", { name: "Return it" }));
    expect(onAct).not.toHaveBeenCalled();
  });

  it("return with a comment passes it on", async () => {
    const { onAct, panel } = show(round(["founder"]), who("founder"));
    fireEvent.click(within(panel).getByRole("button", { name: "Return for changes" }));
    fireEvent.change(await screen.findByLabelText("Comment"), { target: { value: "Split it" } });
    fireEvent.click(screen.getByRole("button", { name: "Return it" }));
    expect(onAct).toHaveBeenCalledWith({ type: "return", comment: "Split it" });
  });

  it("cancelling the reject dialog calls nothing and a reopened dialog is empty", async () => {
    const { onAct, panel } = show(round(["founder"]), who("founder"));
    fireEvent.click(within(panel).getByRole("button", { name: "Reject" }));
    fireEvent.change(await screen.findByLabelText("Reason"), { target: { value: "half typed" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onAct).not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: "Reject" }));
    expect(await screen.findByLabelText("Reason")).toHaveValue("");
  });
});
