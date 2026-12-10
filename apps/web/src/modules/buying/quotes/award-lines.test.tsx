import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { poRepo } from "../purchase-orders/data";
import { QuoteCompare } from "./compare";
import { quoteRepo } from "./data";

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
  toast.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
});
afterEach(() => vi.useRealTimers());

describe("QuoteCompare per-line award", () => {
  it("shows lead time, terms, validity and the last-paid chip", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByText("Payment terms")).toBeInTheDocument();
    expect(screen.getByText("Lead time")).toBeInTheDocument();
    expect((await screen.findAllByText(/Last paid/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/vs last paid|same as last/).length).toBeGreaterThan(0);
  });

  it("creates one draft PO per awarded supplier with only its lines, and saves reject reasons", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    const before = (await poRepo.list({ pageSize: 500 })).items.length;
    // Defaults send both lines to Bursa (cheapest); move the Navy line to Shree (fastest).
    fireEvent.click(await screen.findByRole("radio", { name: /Award French terry 280 gsm · Navy to Shree/ }));
    fireEvent.change(screen.getByLabelText(/Why not Kavya/), { target: { value: "Navy not available" } });
    fireEvent.click(screen.getByRole("button", { name: "Award" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("2 draft purchase orders are ready")));
    const rfq = await quoteRepo.get("rfq-001");
    expect(rfq).toMatchObject({ status: "awarded", awards: { l1: "sup-bursa", l2: "sup-shree" } });
    expect(rfq!.poIds).toHaveLength(2);
    expect(rfq!.quotes.find((q) => q.supplierId === "sup-kavya")?.rejectReason).toBe("Navy not available");
    const pos = (await poRepo.list({ pageSize: 500 })).items;
    expect(pos).toHaveLength(before + 2);
    const made = rfq!.poIds!.map((id) => pos.find((p) => p.id === id)!);
    const bursa = made.find((p) => p.supplierId === "sup-bursa")!;
    const shree = made.find((p) => p.supplierId === "sup-shree")!;
    expect(bursa).toMatchObject({ status: "draft", currency: "USD" });
    expect(bursa.lines.map((l) => [l.materialId, l.rate])).toEqual([["mat-try-charcoal", 6.1]]);
    expect(shree.lines.map((l) => [l.materialId, l.rate])).toEqual([["mat-try-navy", 540]]);
    expect(shree.notes).toContain("fastest");
  });

  it("an expired quote is labelled and its radio is disabled", async () => {
    vi.setSystemTime(new Date("2027-01-09T09:00:00Z")); // Bursa (to 5 Jan) and Kavya (to 8 Jan) have lapsed
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    const radio = await screen.findByRole("radio", { name: /Award French terry 280 gsm · Navy to Bursa/ }).catch(() => null);
    expect(radio === null || (radio as HTMLInputElement).disabled).toBe(true);
    expect((await screen.findAllByText("Expired")).length).toBeGreaterThan(0);
  });
});
