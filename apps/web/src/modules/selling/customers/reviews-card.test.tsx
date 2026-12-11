import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ReviewSchema, isNegative } from "@enzi/domain/sales/review";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import reviewSeed from "@/src/data/seed/selling/reviews.json";
import customerSeed from "@/src/data/seed/selling/customers.json";
import orderSeed from "@/src/data/seed/selling/orders.json";
import { ALL, reviewRepo } from "./data";
import { CustomerDetail } from "./customer-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const AUDITOR = "usr-anil";
// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});
beforeEach(() => localStorage.clear());
const choose = (box: string, option: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: box }), { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
};

describe("reviews seed", () => {
  it("has 6 valid reviews from seeded customers, 2 negative and unhandled, orders matching the customer", () => {
    expect(reviewSeed).toHaveLength(6);
    for (const r of reviewSeed) {
      expect(ReviewSchema.safeParse({ ...r, createdAt: "x", updatedAt: "x" }).success, r.id).toBe(true);
      expect(customerSeed.some((c) => c.id === r.customerId)).toBe(true);
      if ("orderId" in r) expect(orderSeed.find((o) => o.id === r.orderId)?.customerId).toBe(r.customerId);
    }
    const neg = reviewSeed.filter(isNegative);
    expect(neg).toHaveLength(2);
    expect(neg.every((r) => !("handled" in r))).toBe(true);
  });
});

describe("ReviewsCard", () => {
  it("lists the customer's reviews with stars, source, order link and the Negative pill", async () => {
    renderAs(<CustomerDetail id="cus-003" />, FOUNDER);
    expect(await screen.findByText("Lovely fit and fast delivery.")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "5 out of 5 stars" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ENZ-100230" })).toHaveAttribute("href", "/selling/orders/view?id=ord-seed-01");
    expect(screen.getAllByText("Negative")).toHaveLength(1);
    expect(screen.queryByText("Parcel arrived late and the packaging was torn.")).not.toBeInTheDocument();
  });
  it("records a review with rating, source, text and order", async () => {
    renderAs(<CustomerDetail id="cus-003" />, FOUNDER);
    fireEvent.click(await screen.findByRole("button", { name: "Record a review" }));
    fireEvent.click(screen.getByRole("button", { name: "Save review" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Pick 1 to 5 stars");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "1" }));
    choose("Where", "Instagram");
    fireEvent.change(screen.getByLabelText("Review"), { target: { value: "  Torn seam " } });
    choose("Order (optional)", "ENZ-100230");
    fireEvent.click(screen.getByRole("button", { name: "Save review" }));
    await waitFor(async () => expect((await reviewRepo.list(ALL)).items).toHaveLength(7));
    const saved = (await reviewRepo.list(ALL)).items.find((r) => r.text === "Torn seam")!;
    expect(saved).toMatchObject({ customerId: "cus-003", rating: 1, source: "instagram", orderId: "ord-seed-01" });
    expect(await screen.findAllByText("Negative")).toHaveLength(2);
  });
  it("marks a negative review handled only with a note", async () => {
    renderAs(<CustomerDetail id="cus-003" />, FOUNDER);
    fireEvent.click(await screen.findByRole("button", { name: "Mark handled" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Write a note");
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "Sent a replacement" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Handled by .*Sent a replacement/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark handled" })).not.toBeInTheDocument();
    expect((await reviewRepo.get("rev-005"))?.handled?.note).toBe("Sent a replacement");
  });
  it("is read-only for the auditor", async () => {
    renderAs(<CustomerDetail id="cus-003" />, AUDITOR);
    expect(await screen.findByText("Lovely fit and fast delivery.")).toBeInTheDocument();
    expect(screen.getByText("Negative")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record a review" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark handled" })).not.toBeInTheDocument();
  });
  it("shows an empty state for a customer with no reviews", async () => {
    renderAs(<CustomerDetail id="cus-001" />, FOUNDER);
    expect(await screen.findByText("No reviews yet.")).toBeInTheDocument();
  });
});
