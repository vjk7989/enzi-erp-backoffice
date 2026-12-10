import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { contractRepo, useContractAttention } from "./data";
import { ContractDetail } from "./contract-detail";
import { ContractForm } from "./contract-form";
import { ContractsList } from "./contracts-list";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
const ui = (node: ReactNode) => render(node, { wrapper });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  resetAll();
  push.mockClear();
  toast.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("Contracts list", () => {
  it("counts what is expiring and filters by chip", async () => {
    ui(<ContractsList />);
    expect(await screen.findByText(/2 contracts end within 60 days/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Expiring" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Linen annual supply" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Jersey and rib rate agreement" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Expired" }));
    expect(await screen.findByRole("link", { name: "Packaging supply" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Jersey and rib rate agreement" })).not.toBeInTheDocument();
  });
});

describe("Contract attention", () => {
  it("raises an item for each expiring or ended unrenewed contract", async () => {
    const { result } = renderHook(() => useContractAttention(), { wrapper });
    await waitFor(() => expect(result.current).toHaveLength(3));
    expect(result.current.map((a) => a.id).sort()).toEqual(["contract-ct-bursa-terry", "contract-ct-packcraft", "contract-ct-shree-jersey"]);
  });
});

describe("Contract detail", () => {
  it("renews into the next period and marks the old one renewed", async () => {
    ui(<ContractDetail id="ct-shree-jersey" />);
    expect(await screen.findByText("Ends in 21 days, on 31 Dec 2026.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Renew for the next period" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/buying\/contracts\/view\?id=.+/)));
    expect(toast).toHaveBeenCalledWith("Renewed. The next period runs 1 Jan 2027 to 31 Dec 2027.");
    const old = await contractRepo.get("ct-shree-jersey");
    expect(old?.renewedToId).toBeTruthy();
    const next = await contractRepo.get(old!.renewedToId!);
    expect(next).toMatchObject({ startDate: "2027-01-01", endDate: "2027-12-31", renewedFromId: "ct-shree-jersey" });
  });

  it("offers no renewal for an active contract and deletes after confirming", async () => {
    ui(<ContractDetail id="ct-valbiella-linen" />);
    await screen.findByText("Runs until 28 Feb 2027.");
    expect(screen.queryByRole("button", { name: "Renew for the next period" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete contract" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete contract" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/contracts"));
    expect(await contractRepo.get("ct-valbiella-linen")).toBeUndefined();
  });
});

describe("Contract form", () => {
  it("saves an edit with a toast", async () => {
    ui(<ContractForm id="ct-bursa-terry" />);
    expect(await screen.findByDisplayValue("Terry towelling supply")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save contract" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/contracts/view?id=ct-bursa-terry"));
    expect(toast).toHaveBeenCalledWith("The contract is saved.");
  });

  it("refuses an end date before the start and a missing supplier", async () => {
    ui(<ContractForm />);
    fireEvent.change(await screen.findByLabelText("What the contract covers"), { target: { value: "Test" } });
    fireEvent.change(screen.getByLabelText("Starts on"), { target: { value: "2026-05-01" } });
    fireEvent.change(screen.getByLabelText("Ends on"), { target: { value: "2026-04-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save contract" }));
    expect(await screen.findByText("The end date cannot be before the start date")).toBeInTheDocument();
    expect(screen.getByText("Choose the supplier this contract is with")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});
