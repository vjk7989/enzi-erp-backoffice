import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ACTIONS, ROLES, can, type Right } from "@enzi/domain/access";

import { AppProviders } from "@/src/data/providers";
import { ROLE_PERMISSIONS_KEY, readRights, saveRights } from "@/src/data/role-permissions";
import { SESSION_KEY } from "@/src/data/session";
import { approvalRuleRepo } from "@/src/modules/approvals/data";

import { RoleEdit } from "./role-edit";
import { RolesPage } from "./roles-page";

/* Edge cases for E24.4: Settings → Change what a role can do (rule R3). */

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

const NOTICE = "This is a demo. Roles hide and refuse actions in this browser; they are not real security.";
const action = (role: Right["role"], key: string, allowed: boolean): Right => ({ role, kind: "action", key, allowed });
const area = (role: Right["role"], key: string, allowed: boolean): Right => ({ role, kind: "area", key, allowed });
/** The stored differences without row ids and dates, in a fixed order. */
const stored = () => readRights().map((r) => `${r.role} ${r.kind} ${r.key} ${r.allowed ? "on" : "off"}`).sort();

const box = (name: string) => screen.getByLabelText(name, { selector: '[type="checkbox"], [role="checkbox"]' });
/** What the row says under its label: the description, and the reason when the box is disabled. */
const hint = (name: string) => document.getElementById(box(name).getAttribute("aria-describedby")!)!;
const marked = () => screen.queryAllByText("Changed").map((badge) => badge.parentElement!.querySelector("label")!.textContent);
const button = (name: string) => screen.getByRole("button", { name });
const openRoles = () => fireEvent.pointerDown(screen.getByRole("combobox", { name: "Role" }), { button: 0, ctrlKey: false, pointerType: "mouse" });

const open = async (role?: string) => {
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  render(<RoleEdit />, { wrapper: AppProviders });
  await waitFor(() => expect(box("See Reports")).toBeEnabled());
  if (role) await choose(role);
};
const choose = async (role: string) => {
  openRoles();
  fireEvent.click(await screen.findByRole("option", { name: role }));
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Role" })).toHaveTextContent(role));
};
const backToDefaults = () => {
  fireEvent.click(button("Back to defaults"));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Back to defaults" }));
};

describe("edge: who can open the page, and what it offers", () => {
  it("every role but the founder is denied, even with a hand-edited users.manage row", async () => {
    await saveRights([action("sourcing", "users.manage", true)]);
    for (const id of ["usr-aditi", "usr-kabir", "usr-meera", "usr-farah", "usr-rajesh", "usr-priya", "usr-neha", "usr-devika", "usr-anil"]) {
      localStorage.setItem(SESSION_KEY, id);
      const { unmount } = render(<RoleEdit />, { wrapper: AppProviders });
      expect(screen.getByText("You don't have access to Roles and permissions."), id).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Save" }), id).toBeNull();
      unmount();
    }
  });

  it("offers eight roles, without Founder and Auditor, and shows the demo notice", async () => {
    await open();
    expect(screen.getByRole("note")).toHaveTextContent(NOTICE);
    openRoles();
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(names).toEqual(ROLES.map((r) => r.label).filter((l) => l !== "Founder" && l !== "Auditor"));
    expect(names).toHaveLength(8);
  });
});

describe("edge: rights that cannot be changed", () => {
  it("fixed rights keep their default tick, are disabled and say why; a stored row for one is ignored", async () => {
    await saveRights([action("designer", "users.manage", true), action("designer", "sample.approve", false), area("designer", "settings", false)]);
    await open("Designer");
    for (const [name, ticked, reason] of [
      ["See Today", true, "Every role keeps Today."],
      ["See Needs attention", true, "Every role keeps Needs attention."],
      ["See Settings", true, "Every role keeps Settings."],
      ["Manage who can use the console", false, "Only the founder can manage who uses the console."],
      ["Approve a sample as the designer", true, "Sample approval always takes the designer and then the founder."],
      ["Approve a sample as the founder", false, "Sample approval always takes the designer and then the founder."],
      ["Approve a sample (either step)", true, "Sample approval always takes the designer and then the founder."],
    ] as const) {
      expect(box(name), name).toBeDisabled();
      expect((box(name) as HTMLInputElement).checked, name).toBe(ticked);
      expect(hint(name), name).toHaveTextContent(reason);
    }
    expect(marked()).toEqual([]);
    expect(button("Back to defaults")).toBeDisabled();
  });

  it("the last holder keeps the action and its area until another role has the action", async () => {
    const reason = 'Quality control is the only role with "Re-inspect a failed lot", so it cannot be taken away.';
    await open("Quality control");
    for (const name of ["Re-inspect a failed lot", "See Making"]) {
      expect(box(name)).toBeDisabled();
      expect(hint(name)).toHaveTextContent(reason);
    }
    await act(() => saveRights([action("sourcing", "inspection.reinspect", true)]));
    expect(box("Re-inspect a failed lot")).toBeEnabled();
    expect(box("See Making")).toBeEnabled();
  });

  it("a role named in an active approval rule keeps the approve action and Buying; the reason names the rule", async () => {
    await open("Finance");
    for (const name of ["Approve purchase orders", "See Buying"]) {
      expect(box(name)).toBeDisabled();
      expect(hint(name)).toHaveTextContent(/^.*Finance approves in rule Orders from ₹10,00,000; change the rule first\.$/);
    }
    expect(box("Approve, hold, release and pay invoices")).toBeEnabled();
  });
});

describe("edge: editing and saving", () => {
  it("an area turned off and on again comes back without its actions, and the save stores exactly that", async () => {
    await open("Store manager");
    expect(box("See Money")).not.toBeChecked();
    expect(box("Post journals")).toBeDisabled();
    expect(hint("Post journals")).toHaveTextContent("Store manager does not see Money; turn that on first.");

    fireEvent.click(box("See Selling"));
    fireEvent.click(box("See Selling"));
    expect(box("See Selling")).toBeChecked();
    expect(box("Sell at the till")).not.toBeChecked();
    fireEvent.click(box("Sell at the till"));
    expect(marked()).toEqual(["Add and edit customers", "Inspect returned goods"]);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(stored()).toEqual(["store action customer.manage off", "store action salesReturn.inspect off"]));
  });

  it("saves several edits at once: an area with its action on, another action off, one notice, in force at once", async () => {
    await open("Warehouse");
    expect(button("Save")).toBeDisabled();
    fireEvent.click(box("See Money"));
    fireEvent.click(box("Post journals"));
    fireEvent.click(box("Move stock between bins"));
    expect(stored()).toEqual([]);
    expect(can({ role: "warehouse" }, "money.post")).toBe(false);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(stored()).toEqual(["warehouse action money.post on", "warehouse action stock.move off", "warehouse area money on"]));
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(can({ role: "warehouse" }, "money.post")).toBe(true);
    expect(can({ role: "warehouse" }, "stock.move")).toBe(false);
    expect(marked().sort()).toEqual(["Move stock between bins", "Post journals", "See Money"]);
    expect(button("Save")).toBeDisabled();
  });

  it("switching role drops the unsaved edits, and they never reach the other role", async () => {
    await open("Warehouse");
    fireEvent.click(box("Move stock between bins"));
    await choose("Store manager");
    expect(box("Move stock between bins")).toBeChecked();
    expect(marked()).toEqual([]);
    expect(button("Save")).toBeDisabled();
    fireEvent.click(box("Count stock"));
    fireEvent.click(button("Save"));
    await waitFor(() => expect(stored()).toEqual(["store action stock.count off"]));
    await choose("Warehouse");
    expect(box("Move stock between bins")).toBeChecked();
  });
});

describe("edge: the check again on save", () => {
  it("rights changed after the page opened: the last holder is refused and the other edit is not saved either", async () => {
    await saveRights([action("sourcing", "inspection.reinspect", true)]);
    await open("Quality control");
    fireEvent.click(box("Plan inspections"));
    fireEvent.click(box("Re-inspect a failed lot"));
    await act(() => saveRights([]));
    fireEvent.click(button("Save"));
    expect(await screen.findByRole("alert")).toHaveTextContent('Quality control is the only role with "Re-inspect a failed lot", so it cannot be taken away.');
    expect(stored()).toEqual([]);
    expect(toast).not.toHaveBeenCalled();
  });

  it("a rule switched on after the edits: the whole save is refused, and goes through once the rule is off", async () => {
    await approvalRuleRepo.update("rule-po-1000000", { active: false });
    await open("Finance");
    fireEvent.click(box("Post journals"));
    fireEvent.click(box("Approve purchase orders"));
    await approvalRuleRepo.update("rule-po-1000000", { active: true });
    fireEvent.click(button("Save"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Finance approves in rule Orders from ₹10,00,000; change the rule first.");
    expect(stored()).toEqual([]);
    await approvalRuleRepo.update("rule-po-1000000", { active: false });
    await waitFor(() => expect(button("Save")).toBeEnabled());
    fireEvent.click(button("Save"));
    await waitFor(() => expect(stored()).toEqual(["finance action money.post off", "finance action po.approve off"]));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("edge: Back to defaults", () => {
  it("asks first, restores areas and actions stored in any order, and leaves other roles alone", async () => {
    const storeStock = ACTIONS.filter((a) => a.area === "stock" && (a.roles as readonly string[]).includes("store"));
    await saveRights([
      action("store", "money.post", true),
      ...storeStock.map((a) => action("store", a.key, false)),
      area("store", "money", true),
      area("store", "stock", false),
      action("warehouse", "stock.move", false),
    ]);
    await open("Store manager");
    fireEvent.click(button("Back to defaults"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Keep it" }));
    expect(stored()).toHaveLength(storeStock.length + 4);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    backToDefaults();
    await waitFor(() => expect(stored()).toEqual(["warehouse action stock.move off"]));
    await waitFor(() => expect(marked()).toEqual([]));
    expect(box("See Stock")).toBeChecked();
    expect(box("See Money")).not.toBeChecked();
  });

  it("is refused as a whole while a rule names the role, and works once the rule is off", async () => {
    await saveRights([area("store", "buying", true), action("store", "po.approve", true), action("store", "stock.count", false)]);
    const before = stored();
    const rule = await approvalRuleRepo.create({ document: "po", name: "Store orders", minValueInr: 0, levels: ["store"], active: true });
    await open("Store manager");
    backToDefaults();
    expect(await screen.findByRole("alert")).toHaveTextContent("Store manager approves in rule Store orders; change the rule first.");
    expect(stored()).toEqual(before);
    expect(toast).not.toHaveBeenCalled();
    await approvalRuleRepo.update(rule.id, { active: false });
    await waitFor(() => expect(button("Back to defaults")).toBeEnabled());
    backToDefaults();
    await waitFor(() => expect(stored()).toEqual([]));
  });
});

describe("edge: the matrix", () => {
  it("follows a change at once for every role and action, has no buttons, and links to the edit page", async () => {
    render(<RolesPage />);
    await act(() => saveRights([area("support", "selling", false), ...["order.create", "order.change", "shipment.update"].map((k) => action("support", k, false)), action("qc", "stock.adjust", true), action("auditor", "money.post", true)]));
    const rows = new Map([...document.querySelectorAll("tbody tr")].map((tr) => [tr.querySelector("th span")?.textContent, tr as HTMLElement]));
    for (const a of ACTIONS) {
      const ticks = within(rows.get(a.label)!).queryAllByLabelText(/ can$/).map((e) => e.getAttribute("aria-label"));
      expect(ticks, a.key).toEqual(ROLES.filter((r) => can({ role: r.id }, a.key)).map((r) => `${r.label} can`));
    }
    expect(within(rows.get("Adjust stock")!).getByLabelText("Quality control can")).toBeInTheDocument();
    expect(within(rows.get("Take an order for a customer")!).queryByLabelText("Customer service can")).toBeNull();
    expect(within(rows.get("Post journals")!).queryByLabelText("Auditor can")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "Change what a role can do" })).toHaveAttribute("href", "/settings/roles/edit");
  });
});

describe("edge: the removed right loyalty.manage (E38.7)", () => {
  /** Written as text, as a browser from before the removal holds it. */
  const oldBrowser = (...rights: Right[]) => {
    const at = "2026-12-01T10:00:00.000Z";
    localStorage.setItem(ROLE_PERMISSIONS_KEY, JSON.stringify(rights.map((r) => ({ ...r, id: `${r.role}:${r.kind}:${r.key}`, createdAt: at, updatedAt: at }))));
  };
  const old = action("store", "loyalty.manage", true);

  it("is offered for no role in the editor and has no row in the matrix, also with a stored difference", async () => {
    oldBrowser(old);
    await open("Store manager");
    expect(box("Add and edit customers")).toBeChecked();
    expect(screen.queryByText(/membership rules/i)).toBeNull();
    expect(marked()).toEqual([]);
    expect(button("Back to defaults")).toBeDisabled();
    render(<RolesPage />);
    expect(screen.getByRole("rowheader", { name: /^Add and edit customers/ })).toBeInTheDocument();
    expect(screen.queryByText(/membership rules/i)).toBeNull();
  });

  it("a role that still holds it is saved, and goes back to the defaults, without an error", async () => {
    oldBrowser(old, action("store", "stock.count", false));
    await open("Store manager");
    expect(marked()).toHaveLength(1); // the difference beside the old one still counts
    fireEvent.click(box("Add and edit customers"));
    fireEvent.click(button("Save"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Store manager saved."));
    expect(can({ role: "store" }, "customer.manage")).toBe(false);
    expect(can({ role: "store" }, "stock.count")).toBe(false);

    await waitFor(() => expect(button("Back to defaults")).toBeEnabled());
    backToDefaults();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Store manager is back to the defaults."));
    expect(can({ role: "store" }, "customer.manage")).toBe(true);
    expect(can({ role: "store" }, "stock.count")).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
