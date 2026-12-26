import { POLICIES, policy } from "@enzi/domain/policy";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { readUsers } from "@/src/data/users";
import { PoliciesPage } from "./policies-page";

const KEY = "selling.returnWindowDays";
const show = (role: string) => {
  window.localStorage.setItem(SESSION_KEY, readUsers().find((u) => u.role === role)!.id);
  render(<PoliciesPage />, { wrapper: AppProviders });
};
const row = () => screen.getByRole("row", { name: new RegExp(POLICIES[KEY].label.replace(/[()]/g, "\\$&")) });
/** A browser focuses a clicked button; fireEvent.click does not. */
const edit = () => {
  const button = screen.getByRole("button", { name: `Edit ${POLICIES[KEY].label}` });
  button.focus();
  fireEvent.click(button);
};
const type = (value: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => window.localStorage.clear());

describe("Policies page", () => {
  it("lists every policy, and the founder changes one and puts it back", async () => {
    show("founder");
    expect(screen.getAllByRole("row")).toHaveLength(Object.keys(POLICIES).length + 1);
    expect(within(row()).getByText("Default")).toBeInTheDocument();

    edit();
    type("20");
    press("Save");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(row()).getByText("20")).toBeInTheDocument();
    expect(within(row()).getByText("Changed")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: `Edit ${POLICIES[KEY].label}` })).toHaveFocus());

    edit();
    press("Use the default");
    await waitFor(() => expect(within(row()).getByText("Default")).toBeInTheDocument());
    expect(policy(KEY)).toBe(15);
    await waitFor(() => expect(screen.getByRole("button", { name: `Edit ${POLICIES[KEY].label}` })).toHaveFocus());
  });

  it("says why a wrong or empty value is refused, and keeps what was typed", async () => {
    show("founder");
    edit();
    for (const value of ["400", ""]) {
      type(value);
      press("Save");
      expect(await screen.findByRole("alert")).toHaveTextContent("Enter a whole number from 0 to 365.");
      expect(screen.getByRole("textbox")).toHaveValue(value);
    }
    expect(policy(KEY)).toBe(15);
  });

  it("refuses number forms that are not plain digits", async () => {
    show("founder");
    edit();
    for (const value of ["1e2", "0x14"]) {
      type(value);
      press("Save");
      await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
      expect(screen.getByRole("alert")).toHaveTextContent("Enter a whole number from 0 to 365.");
    }
    expect(policy(KEY)).toBe(15);
  });

  it("shows other roles the values with no Edit button", () => {
    show("finance");
    expect(within(row()).getByText("15")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Edit/ })).not.toBeInTheDocument();
  });
});
