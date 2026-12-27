// E36.2 edges: Settings → Policies: who may edit, refused text, saving once, leaving the dialog, changes from elsewhere, keyboard.
import { ROLES } from "@enzi/domain/access";
import { POLICIES, policy, type PolicyKey } from "@enzi/domain/policy";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import SettingsPage from "@/app/(console)/settings/page";
import SettingsPoliciesPage from "@/app/(console)/settings/policies/page";
import { AUDIT_KEY } from "@/src/data/local-store";
import { POLICIES_KEY, savePolicy } from "@/src/data/policies";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { readUsers, saveUsers } from "@/src/data/users";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const KEYS = Object.keys(POLICIES) as PolicyKey[];
const DAYS = "selling.returnWindowDays";
const PCT = "invoice.tolerancePct";
const RUPEES = "invoice.toleranceInr";
const DAYS_ERROR = "Enter a whole number from 0 to 365.";
const founder = { role: "founder" } as const;

const show = (role: string) => {
  localStorage.setItem(SESSION_KEY, readUsers().find((u) => u.role === role && u.status === "active")!.id);
  return render(<SettingsPoliciesPage />, { wrapper: AppProviders });
};
/** The cells of a policy's row, as text: name with hint, value, status. */
const cells = (key: PolicyKey) => {
  const row = screen.getAllByRole("row").find((r) => r.textContent!.startsWith(POLICIES[key].label))!;
  return within(row).getAllByRole("cell").map((c) => c.textContent);
};
const editButton = (key: PolicyKey) => screen.getByRole("button", { name: `Edit ${POLICIES[key].label}` });
const edit = (key: PolicyKey) => fireEvent.click(editButton(key));
const field = () => screen.getByRole("textbox");
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const saves = () => (localStorage.getItem(AUDIT_KEY) ?? "").split("\n").filter(Boolean).length;

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
});

describe("reading the page", () => {
  it("lists the 17 policies in order with their hint, the number alone and Default", () => {
    show("founder");
    const names = screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);
    expect(names).toEqual(KEYS.map((k) => POLICIES[k].label + POLICIES[k].hint));
    expect(KEYS.map((k) => cells(k)[1])).toEqual(["0.5", "500", "5", "60", "3", "2", "2", "15", "3", "10", "2", "100", "2", "500", "1,000", "30", "40"]);
    expect(KEYS.map((k) => cells(k)[2])).toEqual(KEYS.map(() => "Default"));
  });

  it("every other role reads a changed value and has no Edit button", async () => {
    await savePolicy(DAYS, 20, founder);
    for (const { id } of ROLES.filter((r) => r.id !== "founder")) {
      const view = show(id);
      expect(screen.getAllByRole("row"), id).toHaveLength(18);
      expect(cells(DAYS).slice(1, 3), id).toEqual(["20", "Changed"]);
      expect(screen.queryByRole("button", { name: /edit/i }), id).toBeNull();
      expect(screen.queryByRole("columnheader", { name: "Actions" }), id).toBeNull();
      view.unmount();
    }
  });

  it.each(["founder", "auditor"])("the Settings card links to the page for the %s", (role) => {
    localStorage.setItem(SESSION_KEY, readUsers().find((u) => u.role === role)!.id);
    render(<SettingsPage />, { wrapper: AppProviders });
    expect(screen.getByRole("link", { name: "Policies" })).toHaveAttribute("href", "/settings/policies");
  });
});

describe("saving", () => {
  it("refuses wrong text with a sentence, keeps it in the field and stores nothing", async () => {
    show("founder");
    edit(DAYS);
    for (const text of ["", "   ", "abc", "12 days", "1,000", "-1", "366", "1.5", "Infinity"]) {
      type(text);
      press("Save");
      await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
      expect(screen.getByRole("alert"), text).toHaveTextContent(DAYS_ERROR);
      expect(field(), text).toHaveValue(text);
    }
    expect(localStorage.getItem(POLICIES_KEY)).toBeNull();
    expect(toast).not.toHaveBeenCalled();
  });

  it("accepts both limits and spaces around a number", async () => {
    show("founder");
    for (const [text, value] of [["0", "0"], ["365", "365"], [" 20 ", "20"]]) {
      edit(DAYS);
      type(text);
      press("Save");
      await closed();
      expect(cells(DAYS).slice(1, 3), text).toEqual([value, "Changed"]);
    }
  });

  it("takes up to two decimals for the percent only", async () => {
    show("founder");
    edit(PCT);
    type("1.255");
    press("Save");
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a number with up to 2 decimals from 0 to 10.");
    type("1.25");
    press("Save");
    await closed();
    expect(cells(PCT).slice(1, 3)).toEqual(["1.25", "Changed"]);
    edit(RUPEES);
    type("500.5");
    press("Save");
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a whole number from 0 to 100000.");
    expect(policy(RUPEES)).toBe(500);
  });

  it("a large value is grouped in the table but opens as plain digits that save again", async () => {
    await savePolicy(RUPEES, 100000, founder);
    show("founder");
    expect(cells(RUPEES)[1]).toBe("1,00,000");
    edit(RUPEES);
    expect(field()).toHaveValue("100000");
    press("Save");
    await closed();
    expect(policy(RUPEES)).toBe(100000);
  });

  it("a double click on Save saves once", async () => {
    show("founder");
    edit(DAYS);
    type("20");
    const save = screen.getByRole("button", { name: "Save" });
    fireEvent.click(save);
    fireEvent.click(save);
    await closed();
    expect(saves()).toBe(1);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("Use the default ignores wrong text in the field, and removes the stored row", async () => {
    await savePolicy(DAYS, 20, founder);
    show("founder");
    edit(DAYS);
    type("abc");
    press("Use the default");
    await closed();
    expect(cells(DAYS).slice(1, 3)).toEqual(["15", "Default"]);
    expect(JSON.parse(localStorage.getItem(POLICIES_KEY)!)).toEqual([]);
  });
});

describe("the two membership numbers (E38.8)", () => {
  it.each([
    ["selling.foundingPointsTimes", "Founding members earn points times", ["1.5", "0", "11"], "Enter a whole number from 1 to 10.", "3"],
    ["selling.foundingMembers", "Founding members at launch", ["0.5", "-1", "100001"], "Enter a whole number from 0 to 100000.", "0"],
  ] as const)("%s: the founder is refused past the limits and saves an allowed value; the others may not", async (key, label, wrong, error, right) => {
    show("founder");
    fireEvent.click(screen.getByRole("button", { name: `Edit ${label}` }));
    for (const text of wrong) {
      type(text);
      press("Save");
      await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
      expect(screen.getByRole("alert"), text).toHaveTextContent(error);
    }
    expect(localStorage.getItem(POLICIES_KEY)).toBeNull();
    type(right);
    press("Save");
    await closed();
    expect(cells(key).slice(1, 3)).toEqual([right, "Changed"]);
    for (const { id } of ROLES.filter((r) => r.id !== "founder")) expect(await savePolicy(key, 5, { role: id }), id).toBe("Only the founder can change policies.");
    expect(policy(key)).toBe(Number(right));
  });
});

describe("leaving the dialog, and changes from elsewhere", () => {
  it.each(["Cancel", "Escape"])("%s saves nothing, and reopening shows the current value without the old error", async (way) => {
    show("founder");
    edit(DAYS);
    type("999");
    press("Save");
    await screen.findByRole("alert");
    if (way === "Cancel") press("Cancel");
    else fireEvent.keyDown(field(), { key: "Escape" });
    await closed();
    expect(localStorage.getItem(POLICIES_KEY)).toBeNull();
    await act(() => savePolicy(DAYS, 45, founder));
    expect(cells(DAYS).slice(1, 3)).toEqual(["45", "Changed"]); // changed elsewhere, shown without a reload
    edit(DAYS);
    expect(field()).toHaveValue("45");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["Save", "Use the default"])("%s is refused when the right is lost while the dialog is open", async (button) => {
    await savePolicy(DAYS, 20, founder);
    show("founder");
    edit(DAYS);
    type("30");
    const me = localStorage.getItem(SESSION_KEY);
    act(() => saveUsers(readUsers().map((u) => (u.id === me ? { ...u, role: "finance" as const } : u))));
    // Closing the dialog at once would be fine too; saving would not.
    const again = screen.queryByRole("button", { name: button });
    if (again) {
      fireEvent.click(again);
      expect(await screen.findByRole("alert")).toHaveTextContent("Only the founder can change policies.");
    }
    expect(policy(DAYS)).toBe(20);
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("keyboard and labels", () => {
  it("the dialog is named, takes focus, and the field carries its label, hint and error", async () => {
    show("founder");
    edit(DAYS);
    const dialog = screen.getByRole("dialog", { name: "Edit this policy" });
    expect(dialog).toHaveAccessibleDescription("The default is 15.");
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    const input = screen.getByLabelText(POLICIES[DAYS].label);
    expect(input).toHaveAccessibleDescription(POLICIES[DAYS].hint);
    type("");
    press("Save");
    await screen.findByRole("alert");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(`${POLICIES[DAYS].hint} ${DAYS_ERROR}`);
  });

  it("focus returns to the same Edit button after Escape", async () => {
    show("founder");
    editButton(DAYS).focus();
    edit(DAYS);
    fireEvent.keyDown(field(), { key: "Escape" });
    await closed();
    await waitFor(() => expect(editButton(DAYS)).toHaveFocus());
  });
});
