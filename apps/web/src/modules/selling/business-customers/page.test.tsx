import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { businessRepo } from "./data";
import { BusinessCustomerDetail } from "./detail";
import { BusinessCustomerForm } from "./form";
import { BusinessCustomerList } from "./list";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});

const open = async (user: string) => {
  localStorage.setItem(SESSION_KEY, user);
  render(<BusinessCustomerForm id="bc-001" />, { wrapper: AppProviders });
  await screen.findByLabelText("Business name");
};
const typeAndSave = async (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Save customer" }));
  await waitFor(() => expect(push).toHaveBeenCalled());
  return (await businessRepo.get("bc-001"))!;
};

describe("business customers", () => {
  it("an old form does not switch a customer on again", async () => {
    await open("usr-neha");
    await businessRepo.update("bc-001", { active: false });
    expect(await typeAndSave("Contact person", "Someone Else")).toMatchObject({ contact: "Someone Else", active: false });
  });

  it("support changes the contact after finance changed the terms: saved, terms kept", async () => {
    await open("usr-neha");
    await businessRepo.update("bc-001", { termsDays: 7, creditLimit: 20000 });
    expect(await typeAndSave("Contact person", "Someone Else")).toMatchObject({ contact: "Someone Else", termsDays: 7, creditLimit: 20000 });
  });

  it("the founder's old form changes only the name", async () => {
    await open("usr-sujith");
    await businessRepo.update("bc-001", { termsDays: 7, creditLimit: 20000 });
    const row = await typeAndSave("Business name", "New Name");
    expect(row).toMatchObject({ name: "New Name", termsDays: 7, creditLimit: 20000 });
    expect(row.history.map((h) => h.text)).toEqual(["Changed the details."]);
  });

  it("lists the three seeded customers, all valid records", async () => {
    render(<BusinessCustomerList />, { wrapper: AppProviders });
    for (const name of ["Sample Traders", "Demo Retail Bengaluru", "Example Outfitters"]) expect(await screen.findByRole("link", { name })).toBeInTheDocument();
  });

  it("customer service cannot type days or a limit", async () => {
    localStorage.setItem(SESSION_KEY, "usr-neha");
    render(<BusinessCustomerForm />, { wrapper: AppProviders });
    expect(await screen.findByLabelText("Days to pay")).toBeDisabled();
    expect(screen.getByLabelText("Credit limit (₹)")).toBeDisabled();
    expect(screen.getByLabelText("Business name")).toBeEnabled();
  });

  it("switches a customer off, keeps it and says so in the history", async () => {
    localStorage.setItem(SESSION_KEY, "usr-neha");
    render(<BusinessCustomerDetail id="bc-001" />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: "Switch off" }));
    expect(await screen.findByRole("button", { name: "Use again" })).toBeInTheDocument();
    const saved = await businessRepo.get("bc-001");
    expect(saved?.active).toBe(false);
    expect(saved?.history.at(-1)?.text).toBe("Switched the customer off.");
  });
});
