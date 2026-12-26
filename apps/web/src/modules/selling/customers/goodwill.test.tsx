import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { OrderForm } from "../orders/order-form";
import { sessionRepo } from "../till/data";
import { TillPage } from "../till/till-page";
import { CustomerDetail } from "./customer-detail";
import { ALL, creditRepo, customerRepo, pointsRepo } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const FOUNDER = "usr-sujith";
const PRIYA = "usr-priya"; // store manager, Bandra

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 11, 12));
});
afterEach(() => vi.useRealTimers());

const member = async () => (await customerRepo.list(ALL)).items.find((c) => c.member)!;

describe("points that wait", () => {
  it("shows what can be used now and one part per date", async () => {
    const c = await member();
    for (const [at, ref, points] of [["2026-12-05", "BD-R-9002", 20], ["2026-12-01", "BD-R-9001", 126]] as const) await pointsRepo.create({ at, customerId: c.id, kind: "earn", points, ref });
    renderAs(<CustomerDetail id={c.id} />, FOUNDER);
    expect(await screen.findByText(/^Balance \d+ points · \d+ can be used now · 126 from 17 Dec · 20 from 21 Dec$/)).toBeInTheDocument();
  });
});

describe("till and order form", () => {
  const wait = async () => {
    const c = (await customerRepo.list(ALL)).items.find((x) => x.phone === "+919800010001")!;
    await pointsRepo.create({ at: "2026-12-05", customerId: c.id, kind: "earn", points: 126, ref: "BD-R-9001" });
  };

  it("shows the waiting points as a hint at the till", async () => {
    await wait();
    await sessionRepo.create({ storeId: "loc-store-bandra", openedAt: "2026-12-11T09:00:00.000Z", openedBy: "x", float: 2000, status: "open" });
    renderAs(<TillPage />, PRIYA);
    fireEvent.change(await screen.findByLabelText("Customer mobile number"), { target: { value: "9800010001" } });
    fireEvent.click(screen.getByRole("button", { name: "Find customer" }));
    expect(await screen.findByText(/ points · \d+ can be used now · 126 from 21 Dec · store credit/)).toBeInTheDocument();
  });

  it("offers only usable points on the order form", async () => {
    await wait();
    renderAs(<OrderForm />, FOUNDER);
    fireEvent.change(await screen.findByLabelText("Customer mobile number"), { target: { value: "9800010001" } });
    expect(await screen.findByText(/^\d+ available, .* each · 126 from 21 Dec$/)).toBeInTheDocument();
  });
});

describe("goodwill credit", () => {
  it("is not offered to store staff", async () => {
    renderAs(<CustomerDetail id={(await member()).id} />, PRIYA);
    expect(await screen.findByRole("heading", { name: "Store credit" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Give goodwill credit" })).not.toBeInTheDocument();
  });

  it("shows the refusal and keeps what was typed, then lists the reason and giver", async () => {
    const c = await member();
    renderAs(<CustomerDetail id={c.id} />, FOUNDER);
    fireEvent.click(await screen.findByRole("button", { name: "Give goodwill credit" }));
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText("₹1,000.00 can still be given to this customer in 30 days.")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Amount (₹)"), { target: { value: "1000.01" } });
    fireEvent.change(within(dialog).getByLabelText("Reason"), { target: { value: "Late parcel" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Only ₹1000.00 goodwill can still be given");
    expect(within(dialog).getByLabelText("Reason")).toHaveValue("Late parcel");

    fireEvent.change(within(dialog).getByLabelText("Amount (₹)"), { target: { value: "100" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByText(/^GW-000001 · Late parcel · by \S/)).toBeInTheDocument();
    expect((await creditRepo.list(ALL)).items.filter((e) => e.goodwill)).toHaveLength(1);
  });
});
