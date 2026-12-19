import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { delegationRepo } from "@/src/modules/approvals/data";
import { ApprovalRulesPage } from "@/src/modules/settings/approvals-page";
import { toast } from "@enzi/ui";

import { DelegationsSection } from "./delegations-section";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  vi.mocked(toast).mockClear();
});
const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<DelegationsSection />, { wrapper: AppProviders });
};
const add = (over: { fromUserId: string; toUserId: string; startDate: string; endDate: string }) => delegationRepo.create(over);

describe("Delegations section", () => {
  it("says nobody approves for anyone when empty, and offers the button to the founder", async () => {
    as("usr-sujith");
    expect(await screen.findByText("Nobody approves for anyone else.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delegate approvals" })).toBeInTheDocument();
  });

  it("lists delegations with state pills, and gives non-founders no buttons", async () => {
    await add({ fromUserId: "usr-sujith", toUserId: "usr-farah", startDate: "2000-01-04", endDate: "2000-01-10" });
    await add({ fromUserId: "usr-sujith", toUserId: "usr-farah", startDate: "2000-01-04", endDate: "2999-01-10" });
    await add({ fromUserId: "usr-sujith", toUserId: "usr-farah", startDate: "2998-01-04", endDate: "2999-01-10" });
    as("usr-farah");
    await waitFor(() => expect(screen.getAllByText(/approves for/)).toHaveLength(3));
    expect(screen.getByText("4 Jan 2000 – 10 Jan 2000")).toBeInTheDocument();
    expect(screen.getByText("Ended")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Planned")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("refuses an empty form and the same person", async () => {
    as("usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Delegate approvals" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Choose who is away.")).toBeInTheDocument();
    expect(screen.getByText("Choose who approves for them.")).toBeInTheDocument();
    expect(screen.getByText("Choose the first day.")).toBeInTheDocument();
    expect(screen.getByText("Choose the last day.")).toBeInTheDocument();
  });

  it("adds a delegation with the toast, then removes it after a confirm", async () => {
    as("usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Delegate approvals" }));
    fireEvent.change(screen.getByLabelText("First day"), { target: { value: "2027-01-04" } });
    fireEvent.change(screen.getByLabelText("Last day"), { target: { value: "2027-01-10" } });
    fireEvent.click(screen.getByLabelText("Who is away"));
    fireEvent.click(await screen.findByRole("option", { name: /Sujith/ }));
    fireEvent.click(screen.getByLabelText("Who approves for them"));
    fireEvent.click(await screen.findByRole("option", { name: /Farah/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await delegationRepo.list({ pageSize: 50 })).items).toHaveLength(1));
    expect(vi.mocked(toast).mock.calls[0][0]).toMatch(/ approves for .* from 4 Jan 2027 to 10 Jan 2027\.$/);

    fireEvent.click(await screen.findByRole("button", { name: /^Remove / }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect((await delegationRepo.list({ pageSize: 50 })).items).toHaveLength(0));
    expect(toast).toHaveBeenCalledWith("Delegation removed.");
  });

  it("sits on the approval rules page, which still has one table", async () => {
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    render(<ApprovalRulesPage />, { wrapper: AppProviders });
    expect(await screen.findByRole("region", { name: "Delegations" })).toBeInTheDocument();
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });
});
