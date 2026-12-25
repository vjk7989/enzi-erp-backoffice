import { fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { messageRepo } from "../messages/data";
import { RulesPage } from "../membership/rules-page";
import { AppProviders } from "@/src/data/providers";
import { ALL, creditRepo, customerRepo, pointsRepo, useEnrol } from "./data";
import { CustomerDetail } from "./customer-detail";
import { CustomerList } from "./customer-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const AUDITOR = "usr-anil";

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
});
afterEach(() => vi.useRealTimers());

describe("CustomerList", () => {
  it("shows members first, then guests, expiring and all through the chips", async () => {
    renderAs(<CustomerList />);
    expect(await screen.findByText("28 of 40 customers")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Guests" }));
    expect(await screen.findByText("12 of 40 customers")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Points expiring soon" }));
    expect(await screen.findByText("6 of 40 customers")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(await screen.findByText("40 of 40 customers")).toBeInTheDocument();
  });
  it("searches by phone and by name", async () => {
    renderAs(<CustomerList />);
    fireEvent.click(await screen.findByRole("radio", { name: "All" }));
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "+919800010033" } });
    expect(await screen.findByRole("link", { name: "Anika Sharma" })).toHaveAttribute("href", "/selling/customers/view?id=cus-033");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Diya" } });
    await waitFor(() => expect(screen.queryByRole("link", { name: "Anika Sharma" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Diya Menon" })).toBeInTheDocument();
  });
  it("hides the buttons from the auditor and shows them to the founder", async () => {
    const { unmount } = renderAs(<CustomerList />, AUDITOR);
    await screen.findByText("28 of 40 customers");
    expect(screen.queryByRole("button", { name: "Enrol a member" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Send expiry reminders/ })).not.toBeInTheDocument();
    unmount();
    renderAs(<CustomerList />, FOUNDER);
    expect(await screen.findByRole("button", { name: "Enrol a member" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send expiry reminders (demo)" })).toBeInTheDocument();
  });
  it("writes reminders to the outbox only for members who agreed to the channel", async () => {
    renderAs(<CustomerList />, FOUNDER);
    fireEvent.click(await screen.findByRole("radio", { name: "Points expiring soon" }));
    await screen.findByText("6 of 40 customers");
    fireEvent.click(screen.getByRole("button", { name: "Send expiry reminders (demo)" }));
    await waitFor(async () => expect((await messageRepo.list({ pageSize: 1000 })).items.length).toBeGreaterThan(0));
    const msgs = (await messageRepo.list({ pageSize: 1000 })).items;
    const customers = (await customerRepo.list(ALL)).items;
    expect(msgs.every((m) => m.event === "points-expiring" && m.status === "demo – not sent")).toBe(true);
    for (const m of msgs) expect(customers.find((c) => c.id === m.customerId)?.member?.consent[m.channel]).toBe(true);
    expect(msgs.length).toBeLessThanOrEqual(6);
  });
});

describe("enrol dialog", () => {
  const open = async () => {
    renderAs(<CustomerList />, FOUNDER);
    fireEvent.click(await screen.findByRole("button", { name: "Enrol a member" }));
    const dialog = await screen.findByRole("dialog");
    return dialog;
  };
  const sendCode = (d: HTMLElement, phone: string) => {
    fireEvent.change(within(d).getByLabelText("Mobile number"), { target: { value: phone } });
    fireEvent.click(within(d).getByRole("button", { name: "Send code" }));
  };

  it("enrols a new phone as a Founding member with the right code", async () => {
    const d = await open();
    sendCode(d, "98765 43210");
    expect(await within(d).findByText("Code sent (demo): 246810")).toBeInTheDocument();
    fireEvent.change(within(d).getByLabelText("Code"), { target: { value: "246810" } });
    fireEvent.click(within(d).getByLabelText("WhatsApp messages"));
    fireEvent.click(within(d).getByRole("button", { name: "Enrol" }));
    await waitFor(async () => expect((await customerRepo.list(ALL)).items.find((c) => c.phone === "+919876543210")?.member?.tier).toBe("founding"));
    const saved = (await customerRepo.list(ALL)).items.find((c) => c.phone === "+919876543210");
    expect(saved?.member?.consent).toEqual({ whatsapp: true, email: false });
  });
  it("turns an existing guest into a member without a second record", async () => {
    const d = await open();
    sendCode(d, "+919800010033");
    fireEvent.change(await within(d).findByLabelText("Code"), { target: { value: "246810" } });
    fireEvent.click(within(d).getByRole("button", { name: "Enrol" }));
    await waitFor(async () => expect((await customerRepo.get("cus-033"))?.member).toBeDefined());
    expect((await customerRepo.list(ALL)).total).toBe(40);
  });
  it("refuses a wrong code and saves nothing", async () => {
    const d = await open();
    sendCode(d, "9876543210");
    fireEvent.change(await within(d).findByLabelText("Code"), { target: { value: "111111" } });
    fireEvent.click(within(d).getByRole("button", { name: "Enrol" }));
    expect(await within(d).findByRole("alert")).toHaveTextContent("The code is not right");
    expect((await customerRepo.list(ALL)).total).toBe(40);
  });
  it("refuses a bad phone and an existing member", async () => {
    const d = await open();
    sendCode(d, "12345");
    expect(await within(d).findByRole("alert")).toHaveTextContent("10-digit");
    sendCode(d, "+919800010001");
    expect(await within(d).findByRole("alert")).toHaveTextContent("Already a member");
    expect(within(d).queryByText(/Code sent/)).not.toBeInTheDocument();
  });
});

describe("CustomerDetail", () => {
  it("shows the profile, Founding badge, ledgers and a link to orders", async () => {
    renderAs(<CustomerDetail id="cus-003" />, AUDITOR);
    expect(await screen.findByRole("heading", { name: "Kabir Malhotra" })).toBeInTheDocument();
    expect(screen.getAllByText("Founding member").length).toBeGreaterThan(0);
    expect(screen.getByText(/Balance: \d+ points · Expiring soon: [1-9]\d* points/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See orders" })).toHaveAttribute("href", "/selling/orders?customer=cus-003");
    expect(screen.getByRole("heading", { name: "Messages" })).toBeInTheDocument();
    expect(screen.getByText("No messages yet.")).toBeInTheDocument();
  });
  it("shows store credit for a customer with credit and no points for a guest", async () => {
    renderAs(<CustomerDetail id="cus-033" />);
    expect(await screen.findByText("Guest")).toBeInTheDocument();
    expect(screen.getByText(/Balance: ₹999\.50/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Points" })).not.toBeInTheDocument();
  });
  it("shows the return number, not the internal id, as the store credit reference", async () => {
    await creditRepo.create({ at: "2026-12-11", customerId: "cus-033", kind: "issue", amount: 10, ref: "ret-seed-01" });
    await creditRepo.create({ at: "2026-12-11", customerId: "cus-033", kind: "issue", amount: 20, ref: "ret-unknown" });
    renderAs(<CustomerDetail id="cus-033" />);
    expect(await screen.findByText("RET-000001")).toBeInTheDocument();
    expect(screen.queryByText("ret-seed-01")).not.toBeInTheDocument();
    expect(screen.getByText("ret-unknown")).toBeInTheDocument();
  });
  it("says so when the customer is not found", async () => {
    renderAs(<CustomerDetail id="nope" />);
    expect(await screen.findByText("We could not find this customer.")).toBeInTheDocument();
  });
});

describe("RulesPage", () => {
  it("lets the founder edit and keeps the new value", async () => {
    renderAs(<RulesPage />, FOUNDER);
    expect(screen.queryByText("Placeholder values — ENZI to decide")).toBeNull();
    expect(await screen.findByText("Placeholder values — ENZI to decide")).toBeInTheDocument();
    const input = screen.getByLabelText("Founding member points multiplier");
    expect(input).toHaveValue(2);
    fireEvent.change(input, { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the rules" }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem("enzi:v1:loyalty-rules") ?? "[]")[0]?.foundingEarnMultiplier).toBe(3));
  });
  it("refuses a value that is not above zero", async () => {
    renderAs(<RulesPage />, FOUNDER);
    fireEvent.change(await screen.findByLabelText("Points expire after (months)"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the rules" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Points expire after (months)");
  });
  it("is read-only for everyone without loyalty.manage", async () => {
    renderAs(<RulesPage />, "usr-neha");
    expect(await screen.findByText("Placeholder values — ENZI to decide")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save the rules" })).not.toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(screen.getByText("Rupee value of one point")).toBeInTheDocument();
  });
});

describe("fixes", () => {
  it("only offers a preferred channel the customer agreed to", async () => {
    renderAs(<CustomerList />, FOUNDER);
    fireEvent.click(await screen.findByRole("button", { name: "Enrol a member" }));
    const d = await screen.findByRole("dialog");
    fireEvent.change(within(d).getByLabelText("Mobile number"), { target: { value: "9876543211" } });
    fireEvent.click(within(d).getByRole("button", { name: "Send code" }));
    const wa = await within(d).findByLabelText("WhatsApp");
    const em = within(d).getByLabelText("Email");
    expect(wa).toBeEnabled();
    expect(em).toBeDisabled();
    fireEvent.click(within(d).getByLabelText("Email messages"));
    expect(wa).toBeDisabled();
    expect(em).toBeEnabled();
    expect(em).toBeChecked();
    fireEvent.change(within(d).getByLabelText("Code"), { target: { value: "246810" } });
    fireEvent.click(within(d).getByRole("button", { name: "Enrol" }));
    await waitFor(async () => expect((await customerRepo.list(ALL)).items.find((c) => c.phone === "+919876543211")?.member?.preferredChannel).toBe("email"));
  });
  it("enrols with no consent as WhatsApp", async () => {
    renderAs(<CustomerList />, FOUNDER);
    fireEvent.click(await screen.findByRole("button", { name: "Enrol a member" }));
    const d = await screen.findByRole("dialog");
    fireEvent.change(within(d).getByLabelText("Mobile number"), { target: { value: "9876543212" } });
    fireEvent.click(within(d).getByRole("button", { name: "Send code" }));
    fireEvent.change(await within(d).findByLabelText("Code"), { target: { value: "246810" } });
    fireEvent.click(within(d).getByRole("button", { name: "Enrol" }));
    await waitFor(async () => {
      const m = (await customerRepo.list(ALL)).items.find((c) => c.phone === "+919876543212")?.member;
      expect(m?.preferredChannel).toBe("whatsapp");
      expect(m?.consent).toEqual({ whatsapp: false, email: false });
    });
  });
  it("disables the reminder button until the data has loaded, and writes the earliest expiry", async () => {
    renderAs(<CustomerList />, FOUNDER);
    const btn = await screen.findByRole("button", { name: "Send expiry reminders (demo)" });
    expect(btn).toBeDisabled();
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    await waitFor(async () => expect((await messageRepo.list({ pageSize: 1000 })).items.length).toBeGreaterThan(0));
    const m = (await messageRepo.list({ pageSize: 1000 })).items.find((x) => x.customerId === "cus-003");
    expect(m?.text).toMatch(/points expire on 2026-12-\d\d\./);
  });
});

describe("round 1", () => {
  it("finds a customer by a phone typed with spaces, dashes, 0 or +91, and by name in any case", async () => {
    renderAs(<CustomerList />);
    fireEvent.click(await screen.findByRole("radio", { name: "All" }));
    const box = await screen.findByRole("searchbox");
    for (const q of ["98000 10033", "+91 98000 10033", "098000-10033", "9800010033"]) {
      fireEvent.change(box, { target: { value: q } });
      expect(await screen.findByRole("link", { name: "Anika Sharma" }), q).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Diya Menon" })).not.toBeInTheDocument();
    }
    fireEvent.change(box, { target: { value: "dIYA mEnon" } });
    expect(await screen.findByRole("link", { name: "Diya Menon" })).toBeInTheDocument();
  });
  it("makes one member when two enrolments for one phone overlap", async () => {
    const { result } = renderHook(() => useEnrol(), { wrapper: AppProviders });
    const input = { via: "online" as const, consent: { whatsapp: true, email: false }, preferredChannel: "whatsapp" as const };
    const [a, b] = await Promise.all([result.current("9876500001", "246810", input), result.current("9876500001", "246810", input)]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect([a, b].find((r) => !r.ok)).toMatchObject({ error: "Already a member" });
    expect((await customerRepo.list(ALL)).items.filter((c) => c.phone === "+919876500001")).toHaveLength(1);
  });
  it("writes a reminder once a day per customer", async () => {
    renderAs(<CustomerList />, FOUNDER);
    fireEvent.click(await screen.findByRole("radio", { name: "Points expiring soon" }));
    await screen.findByText("6 of 40 customers");
    const btn = screen.getByRole("button", { name: "Send expiry reminders (demo)" });
    fireEvent.click(btn);
    await waitFor(async () => expect((await messageRepo.list({ pageSize: 1000 })).total).toBe(6));
    fireEvent.click(btn);
    await new Promise((r) => setTimeout(r, 50));
    fireEvent.click(btn);
    await new Promise((r) => setTimeout(r, 50));
    expect((await messageRepo.list({ pageSize: 1000 })).total).toBe(6);
  });
  it("refuses impossible dates in points and credit entries", async () => {
    await expect(pointsRepo.create({ at: "2025-12-32", customerId: "cus-001", kind: "earn", points: 1, ref: "x" })).rejects.toThrow();
    await expect(creditRepo.create({ at: "2026-02-30", customerId: "cus-001", kind: "issue", amount: 1, ref: "x" })).rejects.toThrow();
    await expect(pointsRepo.create({ at: "2026-12-11", customerId: "cus-001", kind: "earn", points: 1, ref: "x" })).resolves.toBeTruthy();
  });
});
