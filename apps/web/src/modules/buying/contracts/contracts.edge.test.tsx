import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { ContractDetail } from "./contract-detail";
import { ContractForm } from "./contract-form";
import { ContractsList } from "./contracts-list";
import { contractRepo, today, useContractAttention } from "./data";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
const ui = (node: ReactNode) => render(node, { wrapper });
const setNow = (iso: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });

beforeEach(() => {
  setNow("2026-12-10T09:00:00Z");
  resetAll();
  push.mockClear();
  toast.mockClear();
});
afterEach(() => vi.useRealTimers());

const contractLinks = () => screen.queryAllByRole("link").filter((a) => /^\/buying\/contracts\/view\?id=ct-/.test(a.getAttribute("href") ?? ""));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const all = async () => (await contractRepo.list({ pageSize: 10_000 })).items;

describe("today() and midnight", () => {
  it("is the local calendar date, not the UTC one, just after local midnight", () => {
    // 00:30 on 11 Dec in UTC+05:30 is still 10 Dec in UTC.
    setNow("2026-12-10T19:00:00Z");
    const d = new Date();
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    expect(today()).toBe(local);
  });

  it("is YYYY-MM-DD", () => {
    expect(today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("Contracts list chips", () => {
  it("All shows every contract", async () => {
    ui(<ContractsList />);
    await screen.findByRole("link", { name: "Linen annual supply" });
    expect(contractLinks()).toHaveLength(6);
    expect(screen.getByText("6 of 6 contracts")).toBeInTheDocument();
  });

  it("Expiring shows only contracts ending within 60 days, with days left", async () => {
    ui(<ContractsList />);
    await screen.findByRole("link", { name: "Linen annual supply" });
    fireEvent.click(screen.getByRole("radio", { name: "Expiring" }));
    await waitFor(() => expect(contractLinks().map((a) => a.textContent).sort()).toEqual(["Jersey and rib rate agreement", "Terry towelling supply"]));
    expect(screen.getByText(/21 days left/)).toBeInTheDocument();
    expect(screen.getByText(/35 days left/)).toBeInTheDocument();
  });

  it("Active shows contracts ending after 60 days and not the renewed old period", async () => {
    ui(<ContractsList />);
    await screen.findByRole("link", { name: "Linen annual supply" });
    fireEvent.click(screen.getByRole("radio", { name: "Active" }));
    await waitFor(() => expect(contractLinks()).toHaveLength(2));
    expect(contractLinks().map((a) => a.getAttribute("href")).sort()).toEqual(["/buying/contracts/view?id=ct-metro-trims", "/buying/contracts/view?id=ct-valbiella-linen"]);
  });

  it("Expired shows only ended, unrenewed contracts", async () => {
    ui(<ContractsList />);
    await screen.findByRole("link", { name: "Linen annual supply" });
    fireEvent.click(screen.getByRole("radio", { name: "Expired" }));
    await waitFor(() => expect(contractLinks().map((a) => a.getAttribute("href"))).toEqual(["/buying/contracts/view?id=ct-packcraft"]));
  });

  it("a chip with nothing in it shows the empty sentence, and the subtitle says none expire", async () => {
    await contractRepo.remove("ct-shree-jersey");
    await contractRepo.remove("ct-bursa-terry");
    ui(<ContractsList />);
    expect(await screen.findByText("No contract ends in the next 60 days.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Expiring" }));
    expect(await screen.findByText("No contract in this group.")).toBeInTheDocument();
  });

  it("one expiring contract uses the singular", async () => {
    await contractRepo.remove("ct-bursa-terry");
    ui(<ContractsList />);
    expect(await screen.findByText(/^1 contract ends within 60 days/)).toBeInTheDocument();
  });

  it("a contract ending tomorrow does not say '1 days left'", async () => {
    await contractRepo.update("ct-shree-jersey", { endDate: "2026-12-11" });
    ui(<ContractsList />);
    await screen.findByRole("link", { name: "Jersey and rib rate agreement" });
    expect(screen.queryByText(/\b1 days left/)).not.toBeInTheDocument();
  });
});

describe("Contract detail renewal", () => {
  it("is offered for an expired contract and creates a linked next period", async () => {
    ui(<ContractDetail id="ct-packcraft" />);
    expect(await screen.findByText(/^Ended on .*2026 and was not renewed\.$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Renew for the next period" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const old = await contractRepo.get("ct-packcraft");
    const next = await contractRepo.get(old!.renewedToId!);
    expect(next).toMatchObject({ startDate: "2026-10-01", endDate: "2027-09-30", renewedFromId: "ct-packcraft", supplierId: "sup-packcraft" });
    expect(push).toHaveBeenCalledWith(`/buying/contracts/view?id=${next!.id}`);
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Renewed\./));
  });

  it("is not offered for a contract already renewed, which links to the next period", async () => {
    ui(<ContractDetail id="ct-metro-trims-old" />);
    expect(await screen.findByText("This period has been renewed.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Renew for the next period" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See the next period" })).toHaveAttribute("href", "/buying/contracts/view?id=ct-metro-trims");
  });

  it("the next period links back to the previous one", async () => {
    ui(<ContractDetail id="ct-metro-trims" />);
    expect(await screen.findByRole("link", { name: "See the previous period" })).toHaveAttribute("href", "/buying/contracts/view?id=ct-metro-trims-old");
  });

  it("after renewing, the old contract can no longer be renewed (no second renewal)", async () => {
    const { unmount } = ui(<ContractDetail id="ct-shree-jersey" />);
    fireEvent.click(await screen.findByRole("button", { name: "Renew for the next period" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    unmount();
    ui(<ContractDetail id="ct-shree-jersey" />);
    expect(await screen.findByText("This period has been renewed.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Renew for the next period" })).not.toBeInTheDocument();
  });

  it("a double click on renew creates only one next period", async () => {
    const before = (await all()).length;
    ui(<ContractDetail id="ct-shree-jersey" />);
    const btn = await screen.findByRole("button", { name: "Renew for the next period" });
    await act(async () => {
      fireEvent.click(btn);
      fireEvent.click(btn);
    });
    await waitFor(() => expect(push).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect((await all()).filter((c) => c.renewedFromId === "ct-shree-jersey")).toHaveLength(1);
    expect((await all()).length).toBe(before + 1);
  });

  it("an end date equal to today is still expiring and can be renewed", async () => {
    await contractRepo.update("ct-valbiella-linen", { endDate: "2026-12-10" });
    ui(<ContractDetail id="ct-valbiella-linen" />);
    expect(await screen.findByRole("button", { name: "Renew for the next period" })).toBeInTheDocument();
  });

  it("at 61 days it is active and renewal is not offered; at 60 it is", async () => {
    await contractRepo.update("ct-valbiella-linen", { endDate: "2027-02-09" });
    const { unmount } = ui(<ContractDetail id="ct-valbiella-linen" />);
    await screen.findByText(/Runs until/);
    expect(screen.queryByRole("button", { name: "Renew for the next period" })).not.toBeInTheDocument();
    unmount();
    await contractRepo.update("ct-valbiella-linen", { endDate: "2027-02-08" });
    ui(<ContractDetail id="ct-valbiella-linen" />);
    expect(await screen.findByText(/Ends in 60 days/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Renew for the next period" })).toBeInTheDocument();
  });

  it("an unknown contract id shows an empty state", async () => {
    ui(<ContractDetail id="ct-nope" />);
    expect(await screen.findByText("We could not find this contract.")).toBeInTheDocument();
  });

  it("cancelling delete keeps the contract", async () => {
    ui(<ContractDetail id="ct-packcraft" />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete contract" }));
    fireEvent.click(await screen.findByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(await contractRepo.get("ct-packcraft")).toBeDefined();
  });
});

describe("Contract attention items", () => {
  it("none for active or renewed contracts", async () => {
    const { result } = renderHook(() => useContractAttention(), { wrapper });
    await waitFor(() => expect(result.current.length).toBeGreaterThan(0));
    const ids = result.current.map((a) => a.id);
    for (const id of ["ct-valbiella-linen", "ct-metro-trims", "ct-metro-trims-old"]) expect(ids).not.toContain(`contract-${id}`);
  });

  it("a renewed contract drops out of attention", async () => {
    await contractRepo.update("ct-shree-jersey", { renewedToId: "ct-x" });
    const { result } = renderHook(() => useContractAttention(), { wrapper });
    await waitFor(() => expect(result.current.length).toBeGreaterThan(0));
    expect(result.current.map((a) => a.id)).not.toContain("contract-ct-shree-jersey");
  });

  it("names the supplier and links to the record", async () => {
    const { result } = renderHook(() => useContractAttention(), { wrapper });
    await waitFor(() => expect(result.current.find((a) => a.id === "contract-ct-shree-jersey")).toBeDefined());
    expect(result.current.find((a) => a.id === "contract-ct-shree-jersey")).toMatchObject({
      title: "Shree Textiles Surat contract ends in 21 days",
      recordHref: "/buying/contracts/view?id=ct-shree-jersey",
      ownerId: "usr-aditi",
      kind: "contract-expiring",
    });
  });
});

describe("Contract form", () => {
  const chooseSupplier = (name: string) => {
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Supplier" }), { key: "Enter" });
    fireEvent.keyDown(screen.getByRole("option", { name }), { key: "Enter" });
  };

  it("adds a new contract with a toast", async () => {
    ui(<ContractForm />);
    await screen.findByLabelText("What the contract covers");
    fill("What the contract covers", "Rib supply");
    chooseSupplier("Shree Textiles Surat");
    fill("Starts on", "2027-01-01");
    fill("Ends on", "2027-12-31");
    fill("Value in rupees", "250000");
    fireEvent.click(screen.getByRole("button", { name: "Save contract" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The contract is added."));
    const added = (await all()).find((c) => c.title === "Rib supply");
    expect(added).toMatchObject({ supplierId: "sup-shree", valueInr: 250000, startDate: "2027-01-01", endDate: "2027-12-31" });
    expect(push).toHaveBeenCalledWith(`/buying/contracts/view?id=${added!.id}`);
  });

  it("accepts a one-day contract (start equals end)", async () => {
    ui(<ContractForm id="ct-bursa-terry" />);
    await screen.findByDisplayValue("Terry towelling supply");
    fill("Starts on", "2027-01-14");
    fill("Ends on", "2027-01-14");
    fireEvent.click(screen.getByRole("button", { name: "Save contract" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The contract is saved."));
  });

  it("refuses an edit that moves the end before the start and keeps the stored dates", async () => {
    ui(<ContractForm id="ct-bursa-terry" />);
    await screen.findByDisplayValue("Terry towelling supply");
    fill("Ends on", "2026-01-14");
    fireEvent.click(screen.getByRole("button", { name: "Save contract" }));
    expect(await screen.findByText("The end date cannot be before the start date")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect((await contractRepo.get("ct-bursa-terry"))?.endDate).toBe("2027-01-14");
  });

  it("needs both dates", async () => {
    ui(<ContractForm id="ct-bursa-terry" />);
    await screen.findByDisplayValue("Terry towelling supply");
    fill("Starts on", "");
    fireEvent.click(screen.getByRole("button", { name: "Save contract" }));
    await waitFor(() => expect(screen.getByLabelText("Starts on")).toHaveAttribute("aria-invalid", "true"));
    expect(toast).not.toHaveBeenCalled();
  });

  it.each(["-1", "abc"])("refuses a value of %j", async (v) => {
    ui(<ContractForm id="ct-bursa-terry" />);
    await screen.findByDisplayValue("Terry towelling supply");
    fill("Value in rupees", v);
    fireEvent.click(screen.getByRole("button", { name: "Save contract" }));
    await waitFor(() => expect(screen.getByLabelText("Value in rupees")).toHaveAttribute("aria-invalid", "true"));
    expect(toast).not.toHaveBeenCalled();
  });

  it("a blank value clears it rather than storing zero", async () => {
    ui(<ContractForm id="ct-bursa-terry" />);
    await screen.findByDisplayValue("Terry towelling supply");
    fill("Value in rupees", "");
    fireEvent.click(screen.getByRole("button", { name: "Save contract" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The contract is saved."));
    expect((await contractRepo.get("ct-bursa-terry"))?.valueInr).toBeUndefined();
  });

  it("editing a renewed contract keeps its renewal links", async () => {
    ui(<ContractForm id="ct-metro-trims-old" />);
    await screen.findByDisplayValue("Trims rate agreement");
    fireEvent.click(screen.getByRole("button", { name: "Save contract" }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect((await contractRepo.get("ct-metro-trims-old"))?.renewedToId).toBe("ct-metro-trims");
  });

  it("an unknown contract id shows an empty state", async () => {
    ui(<ContractForm id="ct-nope" />);
    expect(await screen.findByText("We could not find this contract.")).toBeInTheDocument();
  });
});
