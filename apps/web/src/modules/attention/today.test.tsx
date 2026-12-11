import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";

import { TodayScreen } from "./today";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const as = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<TodayScreen />, { wrapper: AppProviders });
};

describe("TodayScreen", () => {
  beforeEach(() => {
    localStorage.clear();
    toast.mockClear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 10, 14, 0));
  });
  afterEach(() => vi.useRealTimers());

  it("greets the current user by time of day and says how many things need them", async () => {
    as("usr-aditi");
    expect(await screen.findByRole("heading", { level: 1, name: "Good afternoon, Aditi" })).toBeInTheDocument();
    expect(screen.getByText("Thursday 10 December")).toBeInTheDocument();
    expect(screen.getByText(/8 things need you today\. Everything else is running as planned\./)).toBeInTheDocument();
    expect(screen.getByText("0 done · 0 for later · 8 to go")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "0 done, 0 for later, 8 to go" })).toBeInTheDocument();
  });

  it("morning and evening greetings", async () => {
    vi.setSystemTime(new Date(2026, 11, 10, 8, 0));
    const a = as("usr-kabir");
    expect(await screen.findByRole("heading", { level: 1, name: "Good morning, Kabir" })).toBeInTheDocument();
    a.unmount();
    vi.setSystemTime(new Date(2026, 11, 10, 19, 0));
    as("usr-kabir");
    expect(await screen.findByRole("heading", { level: 1, name: "Good evening, Kabir" })).toBeInTheDocument();
  });

  it("shows one open card, the rest as Up next, and what is coming up this week", async () => {
    as("usr-aditi");
    const card = await screen.findByLabelText("Needs you now");
    expect(within(card).getByRole("heading", { level: 2 })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Later today" })).toBeInTheDocument();
    expect(screen.getByText(/Up next/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Approve REQ-000007/ })[0]).toHaveAttribute("href", "/buying/requisitions/view?id=req-007");
    expect(screen.getByRole("heading", { name: "Coming up this week" })).toBeInTheDocument();
    expect(screen.getByText(/Rib 1x1 220 gsm due from Shree Textiles Surat/)).toBeInTheDocument();
  });

  it("someone with nothing waiting is told so", async () => {
    as("usr-meera");
    expect(await screen.findByRole("heading", { level: 1, name: "Good afternoon, Meera" })).toBeInTheDocument();
    expect(screen.getAllByText(/Nothing needs you right now/).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Needs you now")).toBeNull();
  });

  it("Later today moves the card to the end and updates the counts", async () => {
    as("usr-aditi");
    const card = await screen.findByLabelText("Needs you now");
    const first = within(card).getByRole("heading", { level: 2 }).textContent;
    fireEvent.click(within(card).getByRole("button", { name: "Later today" }));
    await screen.findByText("0 done · 1 for later · 7 to go");
    expect(within(screen.getByLabelText("Needs you now")).getByRole("heading", { level: 2 }).textContent).not.toBe(first);
    expect(screen.getByText(/7 things need you today/)).toBeInTheDocument();
  });

  it("approving from the card runs the requisition rule, lists it under Done today and moves on", async () => {
    as("usr-aditi");
    // Put the contract card and any link-only card off until the requisition approval is open.
    const later = async () => fireEvent.click(within(await screen.findByLabelText("Needs you now")).getByRole("button", { name: "Later today" }));
    await later();
    const approve = await screen.findByRole("button", { name: "Approve this requisition" });
    fireEvent.click(approve);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("REQ-000002 is approved."));
    await screen.findByText("1 done · 1 for later · 6 to go");
    expect(within(screen.getByRole("heading", { name: "Done today" }).parentElement!).getByText("REQ-000002 is approved.")).toBeInTheDocument();
  });

  it("the credit note action opens the returns form, and accepting a short delivery closes the order and is remembered", async () => {
    as("usr-aditi");
    const later = async () => fireEvent.click(within(await screen.findByLabelText("Needs you now")).getByRole("button", { name: "Later today" }));
    await later();
    await later();
    const credit = await screen.findByRole("link", { name: /for a credit note/ });
    expect(credit.getAttribute("href")).toMatch(/^\/buying\/returns\/new\?po=.+&kind=short$/);

    fireEvent.click(await screen.findByRole("button", { name: "Accept the short delivery" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/accepted\. PO-.* is closed\./)));
    const closed = (await poRepo.list({ pageSize: 100 })).items.filter((p) => p.history[0]?.text === "Accepted the short delivery");
    expect(closed).toHaveLength(1);
    expect(closed[0].status).toBe("closed");
  });

  it("selling items reach their owners: warehouse, support and finance, and not a store user", async () => {
    const view = as("usr-farah");
    expect((await screen.findAllByText(/till closed ₹200 short/))[0]).toBeInTheDocument();
    view.unmount();
    const neha = as("usr-neha");
    expect((await screen.findAllByText(/Shipment SHP-00000[5-8]/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/till closed/)).toBeNull();
    neha.unmount();
    const rajesh = as("usr-rajesh");
    expect((await screen.findAllByText(/not shipped/)).length).toBeGreaterThan(0);
    rajesh.unmount();
    as("usr-priya");
    expect(await screen.findByRole("heading", { level: 1, name: "Good afternoon, Priya" })).toBeInTheDocument();
    expect(screen.queryByText(/not shipped|till closed|Shipment SHP/)).toBeNull();
  });

  it("switching to the founder shows everyone's items", async () => {
    as("usr-sujith");
    expect(await screen.findByRole("heading", { level: 1, name: "Good afternoon, Sujith" })).toBeInTheDocument();
    expect(screen.getByText(/things need you today/)).toBeInTheDocument();
  });
});
