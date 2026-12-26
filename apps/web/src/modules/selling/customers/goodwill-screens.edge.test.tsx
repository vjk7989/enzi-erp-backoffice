// E35.4 edges on the customer page: the wording of waiting points, the goodwill dialog, who sees its button, and the credit list.
import type { PointEntry } from "@enzi/domain/sales/loyalty";
import type { CreditEntry } from "@enzi/domain/sales/store-credit";
import { toast } from "@enzi/ui";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { CustomerDetail } from "./customer-detail";
import { ALL, creditRepo } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const SUPPORT = "usr-neha";
const AARAV = "cus-001"; // member
const GUEST = "cus-030";
const PAID_ONLY = "ENZ-100230"; // demo web order, nothing sent yet

const stamps = { createdAt: "2026-12-01T06:00:00.000Z", updatedAt: "2026-12-01T06:00:00.000Z" };
const store = (key: string, rows: object[]) => localStorage.setItem(`enzi:v1:${key}`, JSON.stringify(rows.map((r, i) => ({ id: `row-${i}`, ...stamps, ...r }))));
const setPoints = (...rows: [at: string, points: number, ref: string, kind?: PointEntry["kind"]][]) =>
  store("loyalty-entries", rows.map(([at, points, ref, kind = "earn"]) => ({ at, points, ref, kind, customerId: AARAV })));
const setCredit = (...rows: Partial<CreditEntry>[]) => store("credit-entries", rows.map((r) => ({ kind: "issue", customerId: AARAV, ...r })));
const OLD = ["2026-10-01", 300, "demo-old"] as const;

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:30:00Z") }); // 12:00 in India
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("points on the customer page", () => {
  const section = async () => within(await screen.findByRole("region", { name: "Points" }));

  it("says exactly what the plan says, and the expiry count keeps its own line", async () => {
    setPoints([...OLD], ["2026-12-01", 126, "BD-R-9001"]);
    renderAs(<CustomerDetail id={AARAV} />, FOUNDER);
    const s = await section();
    expect(await s.findByText("Balance 426 points · 300 can be used now · 126 from 17 Dec")).toBeInTheDocument();
    expect(s.getByText("Expiring soon: 0 points")).toBeInTheDocument();
  });

  it("several dates: earliest first whatever the entry order, one part per day, a web order on its way last", async () => {
    setPoints([...OLD], ["2026-12-09", 50, PAID_ONLY], ["2026-12-05", 20, "BD-R-9003"], ["2026-12-01", 100, "BD-R-9001"], ["2026-12-01", 26, "BD-R-9002"]);
    renderAs(<CustomerDetail id={AARAV} />, FOUNDER);
    expect(await (await section()).findByText("Balance 496 points · 300 can be used now · 126 from 17 Dec · 20 from 21 Dec · 50 after delivery")).toBeInTheDocument();
  });

  it("nothing waits any more on 17 Dec: the line is the old one, on one line", async () => {
    vi.setSystemTime(new Date("2026-12-17T06:30:00Z"));
    setPoints([...OLD], ["2026-12-01", 126, "BD-R-9001"]);
    renderAs(<CustomerDetail id={AARAV} />, FOUNDER);
    const s = await section();
    expect(await s.findByText("Balance: 426 points · Expiring soon: 0 points")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 100)); // orders and shipments are in by now
    expect(s.getByText("Balance: 426 points · Expiring soon: 0 points")).toBeInTheDocument();
    expect(s.queryByText(/can be used now/)).not.toBeInTheDocument();
  });
});

describe("the goodwill button", () => {
  it("only the founder and customer service see it, of all nine roles", async () => {
    const users = { founder: FOUNDER, support: SUPPORT, store: "usr-priya", auditor: "usr-anil", finance: "usr-farah", sourcing: "usr-aditi", designer: "usr-kabir", qc: "usr-meera", warehouse: "usr-rajesh" };
    const sees: string[] = [];
    for (const [role, id] of Object.entries(users)) {
      const view = renderAs(<CustomerDetail id={AARAV} />, id);
      await screen.findByRole("heading", { name: "Store credit" });
      if (screen.queryByRole("button", { name: "Give goodwill credit" })) sees.push(role);
      view.unmount();
    }
    expect(sees).toEqual(["founder", "support"]);
  });
});

describe("the goodwill dialog", () => {
  const gifts = async () => (await creditRepo.list(ALL)).items.filter((e) => e.goodwill).map((e) => [e.customerId, e.amount, e.goodwill!.reason]);
  const open = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Give goodwill credit" }));
    return within(await screen.findByRole("dialog"));
  };
  type Box = Awaited<ReturnType<typeof open>>;
  const fill = (d: Box, amount: string, reason = "Late parcel") => {
    fireEvent.change(d.getByLabelText("Amount (₹)"), { target: { value: amount } });
    fireEvent.change(d.getByLabelText("Reason"), { target: { value: reason } });
  };
  const save = (d: Box) => fireEvent.click(d.getByRole("button", { name: "Save" }));
  const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const gift = (amount: number, at = "2026-12-01") => ({ at, amount, ref: "GW-000001", goodwill: { reason: "Torn seam", by: "Neha" } });

  it("part of the limit left: a refund does not count, a guest can get it, and balance and left follow the gift", async () => {
    setCredit({ ...gift(400), customerId: GUEST }, { at: "2026-12-02", amount: 2500, ref: "demo-refund-9", customerId: GUEST });
    renderAs(<CustomerDetail id={GUEST} />, SUPPORT);
    expect(await screen.findByText("Balance: ₹2,900.00")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Points" })).not.toBeInTheDocument(); // no member, no points
    const d = await open();
    expect(await d.findByText("₹600.00 can still be given to this customer in 30 days.")).toBeInTheDocument();
    fill(d, "250.50");
    save(d);
    await closed();
    expect(await screen.findByText("Balance: ₹3,150.50")).toBeInTheDocument();
    const again = await open();
    expect(await again.findByText("₹349.50 can still be given to this customer in 30 days.")).toBeInTheDocument();
    expect(again.getByLabelText("Amount (₹)")).toHaveValue("");
  });

  it("nothing left: says ₹0.00 and shows the refusal with what was typed", async () => {
    setCredit(gift(1000));
    renderAs(<CustomerDetail id={AARAV} />, FOUNDER);
    const d = await open();
    expect(await d.findByText("₹0.00 can still be given to this customer in 30 days.")).toBeInTheDocument();
    fill(d, "1");
    save(d);
    expect(await d.findByRole("alert")).toHaveTextContent("Only ₹0.00 goodwill can still be given to this customer in 30 days.");
    expect(d.getByLabelText("Amount (₹)")).toHaveValue("1");
    expect(d.getByLabelText("Reason")).toHaveValue("Late parcel");
    expect(await gifts()).toHaveLength(1);
  });

  it.each(["", "   ", "1,000", "abc", "₹500"])("an amount of %j is refused in the dialog and gives nothing", async (amount) => {
    renderAs(<CustomerDetail id={AARAV} />, FOUNDER);
    const d = await open();
    fill(d, amount);
    save(d);
    expect(await d.findByRole("alert")).toHaveTextContent("Enter an amount above zero, in rupees and paise");
    expect(d.getByLabelText("Amount (₹)")).toHaveValue(amount);
    expect(d.getByLabelText("Reason")).toHaveValue("Late parcel");
    expect(await gifts()).toEqual([]);
  });

  it("Enter saves, and a quick second Enter does not give it twice", async () => {
    renderAs(<CustomerDetail id={AARAV} />, FOUNDER);
    const d = await open();
    fill(d, "1000"); // the whole limit
    const form = (d.getByLabelText("Reason") as HTMLInputElement).form!;
    // What Enter in a field does: the browser submits through the form's submit button.
    expect(d.getByRole("button", { name: "Save" })).toHaveAttribute("type", "submit");
    form.requestSubmit();
    form.requestSubmit();
    await closed();
    await new Promise((r) => setTimeout(r, 50));
    expect(await gifts()).toEqual([[AARAV, 1000, "Late parcel"]]);
  });

  it("Escape and Cancel give nothing and forget what was typed", async () => {
    renderAs(<CustomerDetail id={AARAV} />, FOUNDER);
    let d = await open();
    fill(d, "500");
    fireEvent.keyDown(d.getByLabelText("Amount (₹)"), { key: "Escape" });
    await closed();
    d = await open();
    expect(d.getByLabelText("Amount (₹)")).toHaveValue("");
    fill(d, "500");
    fireEvent.click(d.getByRole("button", { name: "Cancel" }));
    await closed();
    expect(await gifts()).toEqual([]);
  });

  it("a save that fails says so, keeps the dialog and its values, and Save works again", async () => {
    vi.spyOn(creditRepo, "create").mockRejectedValueOnce(new Error("The disk is busy."));
    renderAs(<CustomerDetail id={AARAV} />, FOUNDER);
    const d = await open();
    fill(d, "200");
    save(d);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The disk is busy."));
    expect(d.getByLabelText("Amount (₹)")).toHaveValue("200");
    expect(d.getByLabelText("Reason")).toHaveValue("Late parcel");
    expect(await gifts()).toEqual([]);
    await waitFor(() => expect(d.getByRole("button", { name: "Save" })).toBeEnabled());
    save(d);
    await closed();
    expect(await gifts()).toEqual([[AARAV, 200, "Late parcel"]]);
  });
});

it("the credit list: a goodwill row has its reason and giver, a refund its return number, an unknown reference stays as it is", async () => {
  setCredit(
    { at: "2026-12-01", amount: 400, ref: "GW-000001", goodwill: { reason: "Torn seam", by: "Neha Kulkarni" } },
    { at: "2026-12-03", amount: 2999, ref: "ret-seed-01" },
    { at: "2026-12-04", amount: 1500, ref: "demo-refund-001" },
    { at: "2026-12-05", kind: "spend", amount: 100, ref: "ENZ-100999" },
  );
  renderAs(<CustomerDetail id={AARAV} />, FOUNDER);
  const list = within(await screen.findByRole("region", { name: "Store credit" }));
  await list.findByRole("cell", { name: "RET-000001" });
  const rows = list.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
  expect(rows.map((r) => [r[0], r[2], r[3]])).toEqual([
    ["1 Dec", "₹400.00", "GW-000001 · Torn seam · by Neha Kulkarni"],
    ["3 Dec", "₹2,999.00", "RET-000001"],
    ["4 Dec", "₹1,500.00", "demo-refund-001"],
    ["5 Dec", "₹100.00", "ENZ-100999"],
  ]);
});
