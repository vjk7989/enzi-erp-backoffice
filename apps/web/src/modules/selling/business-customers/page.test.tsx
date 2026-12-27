import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { businessRepo } from "./data";
import { BusinessCustomerDetail } from "./detail";
import { BusinessCustomerForm } from "./form";
import { BusinessCustomerList } from "./list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeEach(() => localStorage.clear());

describe("business customers", () => {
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
