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

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  toast.mockClear();
});

describe("SampleList", () => {
  it("says who samples are waiting for and filters by it", async () => {
    render(<SampleList />, { wrapper: AppProviders });
    expect(await screen.findByRole("heading", { level: 1, name: "1 waiting for the designer, 1 for the founder" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Awaiting founder" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "SMP-000002" })).toBeNull());
    expect(screen.getByRole("link", { name: "SMP-000003" })).toBeInTheDocument();
  });
});

describe("SampleDetail: two approval slots", () => {
  it("the founder cannot approve the designer's step, and the designer then the founder approve in turn", async () => {
    const { unmount } = as("usr-sujith", <SampleDetail id="smp-002" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /Approve as/ })).toBeNull();
    expect(screen.getByText(/Waiting for Kabir Menon, the designer/)).toBeInTheDocument();
    unmount();

    const k = as("usr-kabir", <SampleDetail id="smp-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve as designer" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("SMP-000002 is approved as designer."));
    expect(await screen.findByText(/Waiting for Sujith, the founder/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Approve as/ })).toBeNull();
    k.unmount();

    as("usr-sujith", <SampleDetail id="smp-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve as founder" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("SMP-000002 is approved as founder."));
    expect(await screen.findByText(/Both approvals are in/)).toBeInTheDocument();
  });

  it("sourcing and QC cannot approve at all", async () => {
    as("usr-aditi", <SampleDetail id="smp-003" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /Approve as/ })).toBeNull();
  });

  it("reject needs a reason and ends the round", async () => {
    as("usr-kabir", <SampleDetail id="smp-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject it" }));
    const confirm = await screen.findByRole("button", { name: "Reject the sample" });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Your reason"), { target: { value: "Too thin" } });
    fireEvent.click(confirm);
    expect(await screen.findByText(/Rejected by Kabir Menon.*Too thin/)).toBeInTheDocument();
  });

  it("sourcing marks a requested sample as received", async () => {
    as("usr-aditi", <SampleDetail id="smp-001" />);
    fireEvent.click(await screen.findByRole("button", { name: "The sample has arrived" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("SMP-000001 is marked as received."));
  });

  it("a rejected sample can start a new round", async () => {
    // SMP-000005 already has its round 2, so start from a rejected sample with no later round.
    await sampleRepo.update("smp-003", {
      status: "rejected",
      rejection: { slot: "founder", by: "Sujith", at: "2026-12-09T00:00:00.000Z", reason: "Too stiff" },
    });
    as("usr-aditi", <SampleDetail id="smp-003" />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for round 2" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const all = (await sampleRepo.list({ pageSize: 50 })).items;
    expect(all.find((x) => x.number === "SMP-000007")).toMatchObject({ round: 2, previousSampleId: "smp-003" });
  });

  it("shows photo placeholders and a missing sample", async () => {
    const { unmount } = as("usr-aditi", <SampleDetail id="smp-004" />);
    expect(await screen.findAllByText(/no photo yet/)).toHaveLength(3);
    unmount();
    as("usr-aditi", <SampleDetail id="nope" />);
    expect(await screen.findByText("We could not find that sample.")).toBeInTheDocument();
  });
});

describe("SampleForm", () => {
  it("asks for the material and supplier before saving", async () => {
    render(<SampleForm />, { wrapper: AppProviders });
    fireEvent.click(screen.getByRole("button", { name: "Ask the supplier for a sample" }));
    const form = await screen.findByText("Choose the material");
    expect(within(form.closest("div")!).getByText("Choose the material")).toBeInTheDocument();
    expect(screen.getByText("Choose the supplier")).toBeInTheDocument();
    expect((await sampleRepo.list()).total).toBe(6);
  });
});
