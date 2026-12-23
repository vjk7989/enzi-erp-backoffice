import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { readRights, saveRights } from "@/src/data/role-permissions";
import { SESSION_KEY } from "@/src/data/session";

import { approvalRuleRepo } from "@/src/modules/approvals/data";

import { RoleEdit } from "./role-edit";
import { RolesPage } from "./roles-page";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
});

const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<RoleEdit />, { wrapper: AppProviders });
};
const box = (name: string) => screen.getByRole("checkbox", { name });

describe("RoleEdit", () => {
  it("is refused to anyone without users.manage", () => {
    as("usr-aditi");
    expect(screen.getByText("You don't have access to Roles and permissions.")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("saves every change at once, marks it, and goes back to defaults after asking", async () => {
    as("usr-sujith");
    expect(screen.getByText("This is a demo. Roles hide and refuse actions in this browser; they are not real security.")).toBeInTheDocument();
    await waitFor(() => expect(box("See Buying")).toBeEnabled());
    expect(box("See Settings")).toBeDisabled();
    expect(screen.getByText("Every role keeps Settings.")).toBeInTheDocument();
    expect(screen.queryByText("Changed")).not.toBeInTheDocument();

    fireEvent.click(box("Adjust stock"));
    fireEvent.click(box("See Reports"));
    expect(readRights()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(readRights()).toHaveLength(2));
    expect(screen.getAllByText("Changed")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Back to defaults" }));
    expect(readRights()).toHaveLength(2);
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Back to defaults" }));
    await waitFor(() => expect(readRights()).toHaveLength(0));
    expect(box("Adjust stock")).toBeChecked();
  });

  it("turns an area's actions off with it, and on only after it", async () => {
    as("usr-sujith");
    await waitFor(() => expect(box("See Stock")).toBeEnabled());
    fireEvent.click(box("See Stock"));
    expect(box("Adjust stock")).not.toBeChecked();
    expect(box("Adjust stock")).toBeDisabled();
    fireEvent.click(box("See Stock"));
    expect(box("Adjust stock")).toBeEnabled();
  });

  it("checks the change again on save and names the approval rule", async () => {
    const granted = [{ role: "sourcing" as const, kind: "action" as const, key: "template.approve", allowed: true }];
    await saveRights(granted);
    as("usr-sujith");
    await waitFor(() => expect(box("Approve PO templates")).toBeEnabled());
    fireEvent.click(box("Approve PO templates"));
    // A rule that needs the right appears after the box was unticked.
    await approvalRuleRepo.create({ document: "template", name: "Late rule", minValueInr: 0, levels: ["sourcing"], active: true });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sourcing approves in rule Late rule; change the rule first.");
    expect(readRights()).toMatchObject(granted);
    expect(toast).not.toHaveBeenCalled();
  });

  it("the matrix shows the rights in force", async () => {
    await saveRights([{ role: "sourcing", kind: "action", key: "po.raise", allowed: false }]);
    render(<RolesPage />);
    const row = screen.getByText("Raise and edit purchase orders").closest("tr")!;
    expect(within(row).getAllByLabelText(/can$/).map((e) => e.getAttribute("aria-label"))).toEqual(["Founder can"]);
  });
});
