import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { sampleRepo } from "./data";
import { SampleDetail } from "./detail";
import { SampleForm } from "./form";
import { SampleList } from "./list";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const as = (userId: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const get = (id: string) => sampleRepo.get(id);

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  toast.mockClear();
});

describe("SampleList filters (awaiting designer / awaiting founder / approved / rejected)", () => {
  const numbers = () => screen.queryAllByRole("link", { name: /^SMP-/ }).map((a) => a.textContent).sort();

  it.each([
    ["Awaiting designer", ["SMP-000002"]],
    ["Awaiting founder", ["SMP-000003"]],
    ["Approved", ["SMP-000004"]],
    ["Rejected", ["SMP-000005"]],
    ["Not here yet", ["SMP-000001", "SMP-000006"]],
  ])("%s shows only its samples", async (chip, expected) => {
    render(<SampleList />, { wrapper: AppProviders });
    await screen.findByRole("link", { name: "SMP-000001" });
    fireEvent.click(screen.getByRole("radio", { name: chip }));
    await waitFor(() => expect(numbers()).toEqual(expected));
  });

  it("an empty group says so", async () => {
    await sampleRepo.update("smp-004", { status: "rejected", rejection: { slot: "founder", by: "Sujith", at: "2026-12-01T00:00:00.000Z", reason: "x" } });
    render(<SampleList />, { wrapper: AppProviders });
    await screen.findByRole("link", { name: "SMP-000001" });
    fireEvent.click(screen.getByRole("radio", { name: "Approved" }));
    expect(await screen.findByText("No sample matches.")).toBeInTheDocument();
  });
});

describe("SampleDetail: slots and roles", () => {
  it("unknown id: an empty state with a way back", async () => {
    as("usr-sujith", <SampleDetail id="smp-999" />);
    expect(await screen.findByText("We could not find that sample.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to samples" })).toHaveAttribute("href", "/buying/samples");
  });

  it("the designer approves the designer slot only; the founder slot stays empty", async () => {
    as("usr-kabir", <SampleDetail id="smp-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve as designer" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("SMP-000002 is approved as designer."));
    const s = await get("smp-002");
    expect(s?.status).toBe("designer-approved");
    expect(s?.approvals.designer?.by).toBe("Kabir Menon");
    expect(s?.approvals.founder).toBeUndefined();
  });

  it("the designer cannot act on the founder step", async () => {
    as("usr-kabir", <SampleDetail id="smp-003" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /Approve as/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject it" })).toBeNull();
  });

  it("the founder cannot go before the designer", async () => {
    as("usr-sujith", <SampleDetail id="smp-002" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /Approve as/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject it" })).toBeNull();
  });

  it("the founder's approval completes it and records both approvers", async () => {
    as("usr-sujith", <SampleDetail id="smp-003" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve as founder" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("SMP-000003 is approved as founder."));
    const s = await get("smp-003");
    expect(s?.status).toBe("approved");
    expect(s?.approvals.designer).toBeDefined();
    expect(s?.approvals.founder?.by).toBe("Sujith");
  });

  it.each(["usr-aditi", "usr-meera", "usr-farah", "usr-rajesh"])("%s cannot approve or reject at either step", async (userId) => {
    for (const id of ["smp-002", "smp-003"]) {
      const { unmount } = as(userId, <SampleDetail id={id} />);
      await screen.findByRole("heading", { level: 1 });
      expect(screen.queryByRole("button", { name: /Approve as/ })).toBeNull();
      expect(screen.queryByRole("button", { name: "Reject it" })).toBeNull();
      unmount();
    }
  });

  it("approving twice: after the click the button is gone and a second approval is impossible", async () => {
    as("usr-kabir", <SampleDetail id="smp-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve as designer" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Approve as designer" })).toBeNull());
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("an approved sample offers no actions to anyone", async () => {
    for (const userId of ["usr-sujith", "usr-kabir", "usr-aditi"]) {
      const { unmount } = as(userId, <SampleDetail id="smp-004" />);
      await screen.findByRole("heading", { level: 1 });
      expect(screen.queryAllByRole("button", { name: /Approve as|Reject it|Ask for round|The sample has arrived/ })).toHaveLength(0);
      unmount();
    }
  });

  it("a requested sample cannot be approved yet, and the designer cannot mark it received", async () => {
    as("usr-kabir", <SampleDetail id="smp-001" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /Approve as/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "The sample has arrived" })).toBeNull();
    expect(screen.getAllByText("Opens once the sample has arrived.")).toHaveLength(2);
  });
});

describe("SampleDetail: reject", () => {
  it("whitespace-only reason keeps the confirm disabled", async () => {
    as("usr-kabir", <SampleDetail id="smp-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject it" }));
    fireEvent.change(await screen.findByLabelText("Your reason"), { target: { value: "  \t " } });
    expect(screen.getByRole("button", { name: "Reject the sample" })).toBeDisabled();
    expect((await get("smp-002"))?.status).toBe("received");
  });

  it("Keep it closes without rejecting", async () => {
    as("usr-kabir", <SampleDetail id="smp-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject it" }));
    fireEvent.change(await screen.findByLabelText("Your reason"), { target: { value: "Too thin" } });
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByLabelText("Your reason")).toBeNull());
    expect(toast).not.toHaveBeenCalled();
    expect((await get("smp-002"))?.status).toBe("received");
  });

  it("the founder rejects at the founder step; the sample can then not be approved, and a new round is offered", async () => {
    as("usr-sujith", <SampleDetail id="smp-003" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject it" }));
    fireEvent.change(await screen.findByLabelText("Your reason"), { target: { value: "  Shade is off  " } });
    fireEvent.click(screen.getByRole("button", { name: "Reject the sample" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("SMP-000003 is rejected."));
    expect((await get("smp-003"))?.rejection).toMatchObject({ slot: "founder", by: "Sujith", reason: "Shade is off" });
    expect(await screen.findByRole("button", { name: "Ask for round 2" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Approve as/ })).toBeNull();
  });
});

describe("SampleDetail: new round", () => {
  it("the next round shows its round number and links back to the rejected one", async () => {
    as("usr-aditi", <SampleDetail id="smp-006" />);
    expect(await screen.findByRole("heading", { level: 1, name: /round 2$/ })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "SMP-000005" })).toHaveAttribute("href", "/buying/samples/view?id=smp-005");
  });

  it("a new round from a later round increments again and toasts", async () => {
    await sampleRepo.update("smp-006", {
      status: "rejected",
      rejection: { slot: "designer", by: "Kabir Menon", at: "2026-12-09T00:00:00.000Z", reason: "Pilling" },
    });
    as("usr-aditi", <SampleDetail id="smp-006" />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for round 3" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("SMP-000007 is asked for as round 3."));
    const made = (await sampleRepo.list({ pageSize: 50 })).items.find((s) => s.number === "SMP-000007");
    expect(made).toMatchObject({ round: 3, previousSampleId: "smp-006", status: "requested", approvals: {} });
    expect(push).toHaveBeenCalledWith(`/buying/samples/view?id=${made!.id}`);
  });

  it("the designer cannot start a new round", async () => {
    as("usr-kabir", <SampleDetail id="smp-005" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /Ask for round/ })).toBeNull();
  });

  // Seed: SMP-000006 is already round 2 after SMP-000005. Asking again would make a second round 2.
  it("a rejected sample that already has a next round does not start another", async () => {
    as("usr-aditi", <SampleDetail id="smp-005" />);
    await screen.findByRole("heading", { level: 1 });
    const button = screen.queryByRole("button", { name: "Ask for round 2" });
    if (button) fireEvent.click(button);
    await new Promise((r) => setTimeout(r, 50));
    const followUps = (await sampleRepo.list({ pageSize: 50 })).items.filter((s) => s.previousSampleId === "smp-005");
    expect(followUps).toHaveLength(1);
  });
});

describe("SampleDetail: toast on every action", () => {
  it("marking received toasts and moves it to the designer", async () => {
    as("usr-sujith", <SampleDetail id="smp-001" />);
    fireEvent.click(await screen.findByRole("button", { name: "The sample has arrived" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("SMP-000001 is marked as received."));
    expect((await get("smp-001"))?.status).toBe("received");
    expect(await screen.findByText(/Waiting for Kabir Menon, the designer/)).toBeInTheDocument();
  });
});

describe("SampleForm", () => {
  it("nothing chosen: each select shows its own error and nothing is saved", async () => {
    render(<SampleForm />, { wrapper: AppProviders });
    fireEvent.click(screen.getByRole("button", { name: "Ask the supplier for a sample" }));
    expect(await screen.findByText("Choose the supplier")).toBeInTheDocument();
    const alerts = screen.getAllByRole("alert").map((a) => a.textContent);
    expect(alerts).toEqual(expect.arrayContaining(["Choose the material", "Choose the supplier"]));
    expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("combobox", { name: "Material" })).toHaveAccessibleDescription("Choose the material");
    expect(toast).not.toHaveBeenCalled();
    expect(within(document.body).queryByText(/is asked for from/)).toBeNull();
  });
});
