// S3.3.2 edge: the Reviews card on the customer view.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import customerSeed from "@/src/data/seed/selling/customers.json";
import orderSeed from "@/src/data/seed/selling/orders.json";
import shippedSeed from "@/src/data/seed/selling/orders-shipped.json";
import { ALL, reviewRepo } from "./data";
import { CustomerDetail } from "./customer-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const SUPPORT = "usr-neha";
const STORE = "usr-priya";
const READ_ONLY = { auditor: "usr-anil", finance: "usr-farah", sourcing: "usr-aditi", designer: "usr-kabir", qc: "usr-meera", warehouse: "usr-rajesh" };

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});
beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

const allOrders: { customerId: string; number: string }[] = [...orderSeed, ...shippedSeed];
const orderNumbers = (customerId: string) => allOrders.filter((o) => o.customerId === customerId).map((o) => o.number);
const memberWithoutOrders = customerSeed.find((c) => "member" in c && c.member && orderNumbers(c.id).length === 0)!.id;
const reviews = async () => (await reviewRepo.list(ALL)).items;
const openRecord = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Record a review" }));
  return screen.findByRole("dialog");
};
const openSelect = (dialog: HTMLElement, box: string) => fireEvent.keyDown(within(dialog).getByRole("combobox", { name: box }), { key: "Enter" });
const pick = (option: string) => fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
const listedOrders = async (dialog: HTMLElement) => {
  openSelect(dialog, "Order (optional)");
  const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
  fireEvent.keyDown(screen.getByRole("option", { name: "No order" }), { key: "Escape" });
  return names;
};

describe("Reviews card — recording", () => {
  it("opens with no rating preselected and refuses to save without one, even with text", async () => {
    renderAs(<CustomerDetail id="cus-003" />, FOUNDER);
    const dialog = await openRecord();
    const tabs = within(dialog).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["1", "2", "3", "4", "5"]);
    for (const t of tabs) expect(t).toHaveAttribute("aria-selected", "false");
    fireEvent.change(within(dialog).getByLabelText("Review"), { target: { value: "Nice" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save review" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Pick 1 to 5 stars");
    expect(await reviews()).toHaveLength(6);
  });

  it("refuses whitespace-only text after a rating is chosen", async () => {
    renderAs(<CustomerDetail id="cus-003" />, FOUNDER);
    const dialog = await openRecord();
    fireEvent.mouseDown(within(dialog).getByRole("tab", { name: "4" }));
    fireEvent.change(within(dialog).getByLabelText("Review"), { target: { value: "  \n\t " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save review" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Write what the customer said");
    expect(await reviews()).toHaveLength(6);
  });

  it("saves a 5-star review with an order: no Negative pill, order link shown, source defaults to website", async () => {
    renderAs(<CustomerDetail id="cus-003" />, FOUNDER);
    await screen.findByText("Lovely fit and fast delivery.");
    const negBefore = screen.getAllByText("Negative").length;
    const dialog = await openRecord();
    fireEvent.mouseDown(within(dialog).getByRole("tab", { name: "5" }));
    fireEvent.change(within(dialog).getByLabelText("Review"), { target: { value: "Perfect jacket" } });
    openSelect(dialog, "Order (optional)");
    pick("ENZ-100242");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save review" }));
    await waitFor(async () => expect(await reviews()).toHaveLength(7));
    const saved = (await reviews()).find((r) => r.text === "Perfect jacket")!;
    expect(saved).toMatchObject({ customerId: "cus-003", rating: 5, source: "website", orderId: "ord-seed-13" });
    expect(saved.at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(saved.handled).toBeUndefined();
    expect(await screen.findByText("Perfect jacket")).toBeInTheDocument();
    expect(screen.getAllByText("Negative")).toHaveLength(negBefore);
    expect(screen.getByRole("link", { name: "ENZ-100242" })).toHaveAttribute("href", "/selling/orders/view?id=ord-seed-13");
  });

  it("saves without an order when 'No order' is kept (no orderId key)", async () => {
    renderAs(<CustomerDetail id="cus-007" />, SUPPORT);
    const dialog = await openRecord();
    fireEvent.mouseDown(within(dialog).getByRole("tab", { name: "3" }));
    fireEvent.change(within(dialog).getByLabelText("Review"), { target: { value: "Fine" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save review" }));
    await waitFor(async () => expect(await reviews()).toHaveLength(7));
    const saved = (await reviews()).find((r) => r.text === "Fine")!;
    expect(saved).toMatchObject({ customerId: "cus-007", rating: 3 });
    expect("orderId" in saved && saved.orderId !== undefined).toBe(false);
  });

  it("records a review for a guest customer with no orders (picker shows only 'No order')", async () => {
    renderAs(<CustomerDetail id="cus-030" />, STORE);
    expect(await screen.findByText("No reviews yet.")).toBeInTheDocument();
    const dialog = await openRecord();
    expect(await listedOrders(dialog)).toEqual(["No order"]);
    fireEvent.mouseDown(within(dialog).getByRole("tab", { name: "2" }));
    fireEvent.change(within(dialog).getByLabelText("Review"), { target: { value: "Walked in, rude staff" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save review" }));
    await waitFor(async () => expect(await reviews()).toHaveLength(7));
    expect((await reviews()).find((r) => r.customerId === "cus-030")).toMatchObject({ rating: 2, text: "Walked in, rude staff" });
    expect(await screen.findByText("Negative")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark handled" })).toBeInTheDocument();
  });

  it("'Not now' closes without saving, and the form resets after a save (no rating carried over)", async () => {
    renderAs(<CustomerDetail id="cus-003" />, FOUNDER);
    let dialog = await openRecord();
    fireEvent.mouseDown(within(dialog).getByRole("tab", { name: "1" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await reviews()).toHaveLength(6);

    dialog = await openRecord();
    fireEvent.mouseDown(within(dialog).getByRole("tab", { name: "4" }));
    fireEvent.change(within(dialog).getByLabelText("Review"), { target: { value: "Good" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save review" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    dialog = await openRecord();
    for (const t of within(dialog).getAllByRole("tab")) expect(t).toHaveAttribute("aria-selected", "false");
    expect(within(dialog).getByLabelText("Review")).toHaveValue("");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("Reviews card — order picker", () => {
  it("lists only this customer's orders", async () => {
    renderAs(<CustomerDetail id="cus-003" />, FOUNDER);
    const dialog = await openRecord();
    const names = await listedOrders(dialog);
    const own = orderNumbers("cus-003");
    expect(own).toEqual(expect.arrayContaining(["ENZ-100230", "ENZ-100234", "ENZ-100242"]));
    expect([...names].sort()).toEqual(["No order", ...own].sort());
    for (const n of allOrders.filter((o) => o.customerId !== "cus-003").map((o) => o.number)) expect(names).not.toContain(n);
  });
  it("shows only 'No order' for a member with no orders", async () => {
    expect(memberWithoutOrders).toBeDefined();
    renderAs(<CustomerDetail id={memberWithoutOrders} />, FOUNDER);
    const dialog = await openRecord();
    expect(await listedOrders(dialog)).toEqual(["No order"]);
  });
});

describe("Reviews card — listing and handling", () => {
  it("lists newest first, only this customer's reviews, with one Negative pill per negative", async () => {
    renderAs(<CustomerDetail id="cus-003" />, FOUNDER);
    const older = await screen.findByText("Lovely fit and fast delivery.");
    const newer = screen.getByText("Size ran small and the exchange took too long.");
    expect(newer.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("img", { name: "2 out of 5 stars" })).toHaveTextContent("★★☆☆☆");
    expect(screen.getAllByText("Negative")).toHaveLength(1);
    expect(screen.queryByText("Okay for the price.")).not.toBeInTheDocument();
  });

  it("shows the seeded 1-star guest review of cus-035 with its order and Mark handled", async () => {
    renderAs(<CustomerDetail id="cus-035" />, SUPPORT);
    expect(await screen.findByText("Parcel arrived late and the packaging was torn.")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "1 out of 5 stars" })).toBeInTheDocument();
    expect(screen.getByText("Instagram")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ENZ-100235" })).toBeInTheDocument();
    expect(screen.getByText("Negative")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark handled" })).toBeInTheDocument();
  });

  it("does not offer Mark handled on positive or neutral reviews", async () => {
    renderAs(<CustomerDetail id="cus-007" />, FOUNDER);
    expect(await screen.findByText("Okay for the price.")).toBeInTheDocument();
    expect(screen.queryByText("Negative")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark handled" })).not.toBeInTheDocument();
  });

  it("refuses a whitespace note and saves nothing", async () => {
    renderAs(<CustomerDetail id="cus-035" />, SUPPORT);
    fireEvent.click(await screen.findByRole("button", { name: "Mark handled" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "   \t" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Write a note");
    expect((await reviewRepo.get("rev-006"))?.handled).toBeUndefined();
  });

  it("after handling: the trimmed note and handler show, the button is gone, the Negative pill stays, and it persists", async () => {
    const view = renderAs(<CustomerDetail id="cus-035" />, STORE);
    fireEvent.click(await screen.findByRole("button", { name: "Mark handled" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "  Refunded shipping  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Handled by Priya Nair on .*: Refunded shipping$/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark handled" })).not.toBeInTheDocument();
    expect(screen.getByText("Negative")).toBeInTheDocument();
    const saved = await reviewRepo.get("rev-006");
    expect(saved?.handled).toMatchObject({ by: "Priya Nair", note: "Refunded shipping" });
    expect(saved).toMatchObject({ rating: 1, text: "Parcel arrived late and the packaging was torn.", orderId: "ord-seed-06" });
    view.unmount();
    renderAs(<CustomerDetail id="cus-035" />, FOUNDER);
    expect(await screen.findByText(/Refunded shipping/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark handled" })).not.toBeInTheDocument();
  });

  it("'Not now' on Mark handled leaves the review unhandled", async () => {
    renderAs(<CustomerDetail id="cus-003" />, FOUNDER);
    fireEvent.click(await screen.findByRole("button", { name: "Mark handled" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "draft" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect((await reviewRepo.get("rev-005"))?.handled).toBeUndefined();
    expect(screen.getByRole("button", { name: "Mark handled" })).toBeInTheDocument();
  });
});

describe("Reviews card — roles", () => {
  for (const [role, id] of [["founder", FOUNDER], ["support", SUPPORT], ["store", STORE]] as const) {
    it(`${role} sees Record a review and Mark handled`, async () => {
      renderAs(<CustomerDetail id="cus-003" />, id);
      expect(await screen.findByRole("button", { name: "Record a review" })).toBeInTheDocument();
      expect(await screen.findByRole("button", { name: "Mark handled" })).toBeInTheDocument();
    });
  }
  for (const [role, id] of Object.entries(READ_ONLY)) {
    it(`${role} sees the reviews and the Negative pill but neither button`, async () => {
      renderAs(<CustomerDetail id="cus-003" />, id);
      expect(await screen.findByText("Size ran small and the exchange took too long.")).toBeInTheDocument();
      expect(screen.getByText("Negative")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Record a review" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Mark handled" })).not.toBeInTheDocument();
    });
  }
});
