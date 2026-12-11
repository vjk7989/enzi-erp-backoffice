import { LOYALTY_RULES } from "@enzi/domain/sales/customer";
import { earn } from "@enzi/domain/sales/loyalty";
import { toast } from "@enzi/ui";
import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { customerReturnRepo } from "../customer-returns/data";
import { messageRepo } from "../messages/data";
import { RulesPage } from "../membership/rules-page";
import { ALL, creditRepo, customerRepo, pointsRepo, useEnrol } from "./data";
import { CustomerDetail } from "./customer-detail";
import { CustomerList } from "./customer-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const SOURCING = "usr-aditi";
const FINANCE = "usr-farah";
const STORE = "usr-priya";
const SUPPORT = "usr-neha";
const AUDITOR = "usr-anil";
const OTP = "246810";

const customers = async () => (await customerRepo.list(ALL)).items;
const messages = async () => (await messageRepo.list({ pageSize: 10_000 })).items;
const addPoints = (customerId: string, at: string, points = 10) => pointsRepo.create({ at, customerId, kind: "earn", points, ref: `edge-${customerId}` });

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
});
afterEach(() => vi.useRealTimers());

describe("list: search", () => {
  const searchAll = async (q: string) => {
    renderAs(<CustomerList />);
    fireEvent.click(await screen.findByRole("radio", { name: "All" }));
    await screen.findByText("40 of 40 customers");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: q } });
  };
  it("finds by a partial phone", async () => {
    await searchAll("10033");
    expect(await screen.findByRole("link", { name: "Anika Sharma" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Aarav Shah" })).not.toBeInTheDocument();
  });
  it("finds by name in any case", async () => {
    await searchAll("aNiKa sHaRmA");
    expect(await screen.findByRole("link", { name: "Anika Sharma" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Aarav Shah" })).not.toBeInTheDocument();
  });
  it("finds by a phone typed with spaces", async () => {
    await searchAll("98000 10033");
    expect(await screen.findByRole("link", { name: "Anika Sharma" })).toBeInTheDocument();
  });
  it("finds by a phone typed with +91 and spaces", async () => {
    await searchAll("+91 98000 10033");
    expect(await screen.findByRole("link", { name: "Anika Sharma" })).toBeInTheDocument();
  });
  it("finds by a phone typed with a leading 0 and a dash", async () => {
    await searchAll("098000-10033");
    expect(await screen.findByRole("link", { name: "Anika Sharma" })).toBeInTheDocument();
    expect(screen.getByText("1 of 40 customers")).toBeInTheDocument();
  });
  it("shows the empty text when nothing matches", async () => {
    await searchAll("zzzz-no-such-customer");
    expect(await screen.findByText("No customer matches this filter.")).toBeInTheDocument();
  });
});

describe("list: points expiring soon chip at the 30-day edge", () => {
  it("counts a lot lapsing on day 30, not day 31 and not one lapsing today", async () => {
    await addPoints("cus-024", "2026-01-10"); // lapses 2027-01-10 = today + 30
    await addPoints("cus-026", "2026-01-11"); // lapses 2027-01-11 = today + 31
    await addPoints("cus-028", "2025-12-11"); // lapses today
    renderAs(<CustomerList />);
    fireEvent.click(await screen.findByRole("radio", { name: "Points expiring soon" }));
    expect(await screen.findByText("7 of 40 customers")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mira Pillai" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sneha Das" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Omkar Jadhav" })).not.toBeInTheDocument();
  });
});

describe("list: buttons per role", () => {
  it.each([
    [FOUNDER, true],
    [SUPPORT, true],
    [STORE, true],
    [FINANCE, false],
    [SOURCING, false],
    [AUDITOR, false],
  ])("%s sees Enrol and reminders: %s", async (user, shown) => {
    renderAs(<CustomerList />, user);
    await screen.findByText("28 of 40 customers");
    expect(!!screen.queryByRole("button", { name: "Enrol a member" })).toBe(shown);
    expect(!!screen.queryByRole("button", { name: "Send expiry reminders (demo)" })).toBe(shown);
  });
});

describe("reminders", () => {
  const run = async (user = FOUNDER) => {
    renderAs(<CustomerList />, user);
    const btn = await screen.findByRole("button", { name: "Send expiry reminders (demo)" });
    await waitFor(() => expect(btn).toBeEnabled());
    return btn;
  };

  it("writes one reminder each for the 6 expiring members with consent, with points and the earliest date", async () => {
    const btn = await run();
    fireEvent.click(btn);
    await waitFor(async () => expect(await messages()).toHaveLength(6));
    const msgs = await messages();
    expect(msgs.map((m) => m.customerId).sort()).toEqual(["cus-003", "cus-007", "cus-011", "cus-015", "cus-019", "cus-023"]);
    const m3 = msgs.find((m) => m.customerId === "cus-003")!;
    expect(m3).toMatchObject({ channel: "whatsapp", event: "points-expiring", refType: "customer", refId: "cus-003", status: "demo – not sent" });
    expect(m3.text).toBe("83 points expire on 2026-12-12. Use them on your next order.");
    expect(msgs.find((m) => m.customerId === "cus-011")!.text).toBe("51 points expire on 2026-12-20. Use them on your next order.");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("6 reminders written to the outbox (demo – not sent)."));
  });

  it("sends cus-007 by email (its consented, preferred channel)", async () => {
    fireEvent.click(await run());
    await waitFor(async () => expect(await messages()).toHaveLength(6));
    expect((await messages()).find((m) => m.customerId === "cus-007")?.channel).toBe("email");
  });

  it("skips a member whose preferred channel lost its consent", async () => {
    const c = (await customerRepo.get("cus-007"))!;
    await customerRepo.update("cus-007", { member: { ...c.member!, consent: { whatsapp: true, email: false } } });
    fireEvent.click(await run());
    await waitFor(async () => expect(await messages()).toHaveLength(5));
    expect((await messages()).some((m) => m.customerId === "cus-007")).toBe(false);
  });

  it("a second run the same day writes nothing and says so", async () => {
    const btn = await run();
    fireEvent.click(btn);
    await waitFor(async () => expect(await messages()).toHaveLength(6));
    vi.mocked(toast).mockClear();
    fireEvent.click(btn);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^No reminder was written/)));
    expect(await messages()).toHaveLength(6);
  });

  it("the next day writes them again", async () => {
    const btn = await run();
    fireEvent.click(btn);
    await waitFor(async () => expect(await messages()).toHaveLength(6));
    vi.setSystemTime(new Date(2026, 11, 12, 12));
    fireEvent.click(btn);
    await waitFor(async () => expect((await messages()).length).toBeGreaterThan(6));
  });

  it("skips a member who chose email but has no email address", async () => {
    const c = (await customerRepo.get("cus-011"))!;
    await customerRepo.update("cus-011", { email: undefined, member: { ...c.member!, preferredChannel: "email" } });
    fireEvent.click(await run());
    await waitFor(async () => expect(await messages()).toHaveLength(5));
    expect((await messages()).some((m) => m.customerId === "cus-011")).toBe(false);
  });

  it("never writes to a guest, even one with expiring points", async () => {
    await addPoints("cus-029", "2026-01-01");
    fireEvent.click(await run());
    await waitFor(async () => expect(await messages()).toHaveLength(6));
    expect((await messages()).some((m) => m.customerId === "cus-029")).toBe(false);
  });

  it("says nothing was written when no expiring member has consent", async () => {
    for (const id of ["cus-003", "cus-007", "cus-011", "cus-015", "cus-019", "cus-023"]) {
      const c = (await customerRepo.get(id))!;
      await customerRepo.update(id, { member: { ...c.member!, consent: { whatsapp: false, email: false } } });
    }
    fireEvent.click(await run());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^No reminder was written/)));
    expect(await messages()).toHaveLength(0);
  });

  it("a store user can send them too", async () => {
    fireEvent.click(await run(STORE));
    await waitFor(async () => expect(await messages()).toHaveLength(6));
  });
});

describe("enrol dialog edges", () => {
  const open = async (user = FOUNDER) => {
    renderAs(<CustomerList />, user);
    fireEvent.click(await screen.findByRole("button", { name: "Enrol a member" }));
    return screen.findByRole("dialog");
  };
  const toCode = async (d: HTMLElement, phone: string) => {
    fireEvent.change(within(d).getByLabelText("Mobile number"), { target: { value: phone } });
    fireEvent.click(within(d).getByRole("button", { name: "Send code" }));
    expect(await within(d).findByText(`Code sent (demo): ${OTP}`)).toBeInTheDocument();
  };
  const submit = (d: HTMLElement, otp: string) => {
    fireEvent.change(within(d).getByLabelText("Code"), { target: { value: otp } });
    fireEvent.click(within(d).getByRole("button", { name: "Enrol" }));
  };

  it.each([[""], ["      "], ["24681"], ["2468100"]])("refuses the code %j and saves nothing", async (otp) => {
    const d = await open();
    await toCode(d, "9876500001");
    submit(d, otp);
    expect(await within(d).findByRole("alert")).toHaveTextContent("The code is not right");
    expect(await customers()).toHaveLength(40);
  });

  it("refuses an empty or whitespace phone before sending a code", async () => {
    const d = await open();
    fireEvent.click(within(d).getByRole("button", { name: "Send code" }));
    expect(await within(d).findByRole("alert")).toHaveTextContent("10-digit");
    fireEvent.change(within(d).getByLabelText("Mobile number"), { target: { value: "   " } });
    fireEvent.click(within(d).getByRole("button", { name: "Send code" }));
    expect(within(d).queryByText(/Code sent/)).not.toBeInTheDocument();
  });

  it.each([["+91 98000-10001"], ["098000 10001"], ["9800010028"]])("refuses %s, already a member, in any format", async (phone) => {
    const d = await open();
    fireEvent.change(within(d).getByLabelText("Mobile number"), { target: { value: phone } });
    fireEvent.click(within(d).getByRole("button", { name: "Send code" }));
    expect(await within(d).findByRole("alert")).toHaveTextContent("Already a member");
    expect(within(d).queryByText(/Code sent/)).not.toBeInTheDocument();
  });

  it("updates an existing guest in place, typed in another format, keeping id, name, email and addresses", async () => {
    const before = (await customerRepo.get("cus-033"))!;
    const d = await open(STORE);
    await toCode(d, "098000 10033");
    submit(d, OTP);
    await waitFor(async () => expect((await customerRepo.get("cus-033"))?.member).toBeDefined());
    const after = (await customerRepo.get("cus-033"))!;
    expect(after).toMatchObject({ id: "cus-033", phone: before.phone, name: before.name, email: before.email, addresses: before.addresses });
    expect(await customers()).toHaveLength(40);
    expect((await customers()).filter((c) => c.phone === "+919800010033")).toHaveLength(1);
  });

  it("gives a new phone a new cus-<uuid> id", async () => {
    const d = await open();
    await toCode(d, "9876500002");
    submit(d, OTP);
    await waitFor(async () => expect((await customers()).find((c) => c.phone === "+919876500002")).toBeDefined());
    const c = (await customers()).find((x) => x.phone === "+919876500002")!;
    expect(c.id).toMatch(/^cus-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(c.member).toMatchObject({ tier: "founding", joinedAt: "2026-12-11", otpVerifiedAt: "2026-12-11", via: "online" });
    expect(c.addresses).toEqual([]);
  });

  it("a double click on Enrol makes one member", async () => {
    const d = await open();
    await toCode(d, "9876500003");
    fireEvent.change(within(d).getByLabelText("Code"), { target: { value: OTP } });
    const btn = within(d).getByRole("button", { name: "Enrol" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(async () => expect((await customers()).some((c) => c.phone === "+919876500003")).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect((await customers()).filter((c) => c.phone === "+919876500003")).toHaveLength(1);
    expect(await customers()).toHaveLength(41);
  });

  describe("consent against the preferred channel", () => {
    const radios = (d: HTMLElement) => ({ wa: within(d).getByLabelText("WhatsApp") as HTMLInputElement, em: within(d).getByLabelText("Email") as HTMLInputElement });
    const saved = async (phone: string) => (await customers()).find((c) => c.phone === phone)?.member;

    it("no consent: WhatsApp checked and only it enabled", async () => {
      const d = await open();
      await toCode(d, "9876500010");
      const { wa, em } = radios(d);
      expect(wa).toBeChecked();
      expect(wa).toBeEnabled();
      expect(em).toBeDisabled();
    });
    it("WhatsApp only: saves WhatsApp, email radio disabled", async () => {
      const d = await open();
      await toCode(d, "9876500011");
      fireEvent.click(within(d).getByLabelText("WhatsApp messages"));
      expect(radios(d).em).toBeDisabled();
      submit(d, OTP);
      await waitFor(async () => expect(await saved("+919876500011")).toMatchObject({ preferredChannel: "whatsapp", consent: { whatsapp: true, email: false } }));
    });
    it("both: either can be picked and email is saved when chosen", async () => {
      const d = await open();
      await toCode(d, "9876500012");
      fireEvent.click(within(d).getByLabelText("WhatsApp messages"));
      fireEvent.click(within(d).getByLabelText("Email messages"));
      const { wa, em } = radios(d);
      expect(wa).toBeEnabled();
      expect(em).toBeEnabled();
      expect(wa).toBeChecked();
      fireEvent.click(em);
      expect(em).toBeChecked();
      submit(d, OTP);
      await waitFor(async () => expect(await saved("+919876500012")).toMatchObject({ preferredChannel: "email", consent: { whatsapp: true, email: true } }));
    });
    it("both, email chosen, then email consent removed: falls back to WhatsApp", async () => {
      const d = await open();
      await toCode(d, "9876500013");
      fireEvent.click(within(d).getByLabelText("WhatsApp messages"));
      fireEvent.click(within(d).getByLabelText("Email messages"));
      fireEvent.click(radios(d).em);
      fireEvent.click(within(d).getByLabelText("Email messages"));
      expect(radios(d).wa).toBeChecked();
      expect(radios(d).em).toBeDisabled();
      submit(d, OTP);
      await waitFor(async () => expect(await saved("+919876500013")).toMatchObject({ preferredChannel: "whatsapp", consent: { whatsapp: true, email: false } }));
    });
    it("consent ticked then unticked: back to no consent and WhatsApp", async () => {
      const d = await open();
      await toCode(d, "9876500014");
      fireEvent.click(within(d).getByLabelText("Email messages"));
      fireEvent.click(within(d).getByLabelText("Email messages"));
      submit(d, OTP);
      await waitFor(async () => expect(await saved("+919876500014")).toMatchObject({ preferredChannel: "whatsapp", consent: { whatsapp: false, email: false } }));
    });
  });
});

describe("useEnrol (hook)", () => {
  const hook = () => {
    localStorage.setItem(SESSION_KEY, FOUNDER);
    return renderHook(() => useEnrol(), { wrapper: AppProviders }).result.current;
  };
  const input = { via: "store" as const, consent: { whatsapp: true, email: false }, preferredChannel: "whatsapp" as const };

  it("refuses a phone that is already a member and changes nothing", async () => {
    const res = await hook()("+919800010012", OTP, input);
    expect(res).toEqual({ ok: false, error: "Already a member" });
    expect(await customers()).toHaveLength(40);
  });
  it("refuses a bad phone", async () => {
    expect((await hook()("12345", OTP, input)).ok).toBe(false);
  });
  it("two calls at once for one new phone make one member and refuse the second", async () => {
    const enrol = hook();
    let res: Awaited<ReturnType<typeof enrol>>[] = [];
    await act(async () => {
      res = await Promise.all([enrol("9876500020", OTP, input), enrol("9876500020", OTP, input)]);
    });
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect((await customers()).filter((c) => c.phone === "+919876500020")).toHaveLength(1);
  });
});

describe("view edges", () => {
  it("an empty id is the not-found state", async () => {
    renderAs(<CustomerDetail id="" />);
    expect(await screen.findByText("We could not find this customer.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to customers" })).toHaveAttribute("href", "/selling/customers");
  });
  it("a guest has no member section, no points, no credit and no messages", async () => {
    renderAs(<CustomerDetail id="cus-029" />, AUDITOR);
    expect(await screen.findByRole("heading", { name: "Ira Sengupta" })).toBeInTheDocument();
    expect(screen.getByText("Guest")).toBeInTheDocument();
    for (const label of ["Tier", "Joined", "Consent", "Channel"]) expect(screen.queryByText(label)).not.toBeInTheDocument();
    expect(screen.queryByText("Founding member")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Points" })).not.toBeInTheDocument();
    expect(await screen.findByText("No store credit.")).toBeInTheDocument();
    expect(screen.getByText("No messages yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See orders" })).toHaveAttribute("href", "/selling/orders?customer=cus-029");
  });
  it("a plain member: no Founding badge, consent None, and the credit balance after spending", async () => {
    renderAs(<CustomerDetail id="cus-012" />);
    expect(await screen.findByRole("heading", { name: "Tara Banerjee" })).toBeInTheDocument();
    expect(screen.queryByText("Founding member")).not.toBeInTheDocument();
    expect(await screen.findByText(/Balance: ₹1,499\.00/)).toBeInTheDocument();
    renderAs(<CustomerDetail id="cus-014" />);
    expect(await screen.findByText("None")).toBeInTheDocument();
  });
  it("shows only this customer's messages, newest first, as not sent", async () => {
    const base = { customerId: "cus-001", channel: "whatsapp" as const, event: "delivered" as const, refType: "order", refId: "o1", status: "demo – not sent" as const };
    await messageRepo.create({ ...base, at: "2026-12-01T10:00:00.000Z", text: "Older message" });
    await messageRepo.create({ ...base, at: "2026-12-10T10:00:00.000Z", text: "Newer message", channel: "email" });
    await messageRepo.create({ ...base, customerId: "cus-002", at: "2026-12-05T10:00:00.000Z", text: "Someone else" });
    renderAs(<CustomerDetail id="cus-001" />);
    const newer = await screen.findByText("Newer message");
    const older = screen.getByText("Older message");
    expect(newer.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Someone else")).not.toBeInTheDocument();
    expect(screen.queryByText("No messages yet.")).not.toBeInTheDocument();
    expect(screen.getAllByText(/demo – not sent/)).toHaveLength(2);
    expect(screen.getByText(/^Email ·/)).toBeInTheDocument();
  });
});

describe("rules page edges", () => {
  it.each([SOURCING, SUPPORT, STORE, AUDITOR, FINANCE])("%s sees it read-only with the banner", async (user) => {
    renderAs(<RulesPage />, user);
    expect(await screen.findByText("Placeholder values — ENZI to decide")).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save the rules" })).not.toBeInTheDocument();
    expect(screen.getByText("Founding members at launch")).toBeInTheDocument();
    expect(screen.getByText("500")).toBeInTheDocument();
  });

  it.each([
    ["Points expire after (months)", "12.5"],
    ["Points expire after (months)", ""],
    ["Founding members at launch", "-1"],
    ["Rupee value of one point", "0"],
  ])("refuses %s = %j and stores nothing", async (label, value) => {
    renderAs(<RulesPage />, FOUNDER);
    fireEvent.change(await screen.findByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Save the rules" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(label);
    const stored = JSON.parse(localStorage.getItem("enzi:v1:loyalty-rules") ?? "null");
    expect(stored?.[0]?.expiryMonths ?? 12).toBe(12);
    expect(stored?.[0]?.launchOfferMembers ?? 500).toBe(500);
  });

  it("the founder saves a decimal for a non-whole field; behaviour still uses LOYALTY_RULES", async () => {
    renderAs(<RulesPage />, FOUNDER);
    fireEvent.change(await screen.findByLabelText("Rupee value of one point"), { target: { value: "0.5" } });
    fireEvent.change(screen.getByLabelText("Rupees paid for one point"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the rules" }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem("enzi:v1:loyalty-rules") ?? "[]")[0]).toMatchObject({ pointValue: 0.5, rupeesPerPoint: 10 }));
    expect(LOYALTY_RULES.rupeesPerPoint).toBe(100);
    expect(earn("c1", 1000, "member", "o", "2026-12-11")?.points).toBe(10);
  });
});

describe("detail: store-credit reference (fix round S3.5.1)", () => {
  const credit = (ref: string, amount: number) => creditRepo.create({ at: "2026-12-11", customerId: "cus-033", kind: "issue", amount, ref });
  const refCells = async () => {
    renderAs(<CustomerDetail id="cus-033" />);
    const table = await screen.findByRole("table", { name: /store credit entries$/ });
    await waitFor(() => expect(within(table).getAllByRole("row").length).toBeGreaterThan(3));
    return within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").at(-1)!.textContent);
  };

  it("a return with no number, an unknown ret- ref and a non-return ref all show the stored ref; never 'undefined'", async () => {
    await customerReturnRepo.createWithId("ret-no-number", {
      orderId: "ord-seed-25", orderNumber: "ENZ-100254", customerId: "cus-033", type: "web", status: "refunded",
      lines: [{ skuId: "sku-flex-jogger-sage-s", qty: 1, reason: "too-small" }], locationId: "loc-bhiwandi",
    } as never);
    await credit("ret-no-number", 11);
    await credit("ret-does-not-exist", 12);
    await credit("demo-ord-12e", 13);
    await credit("RET-000001", 14); // already a number: not mapped again
    const refs = await refCells();
    expect(refs).toEqual(expect.arrayContaining(["ret-no-number", "ret-does-not-exist", "demo-ord-12e", "RET-000001"]));
    expect(refs.join(" ")).not.toMatch(/undefined|null/);
  });

  it("a known return id maps to its RET- number, exactly once per entry", async () => {
    await credit("ret-seed-02", 21);
    await credit("ret-seed-02", 22);
    const refs = await refCells();
    expect(refs.filter((r) => r === "RET-000002")).toHaveLength(2);
    expect(refs).not.toContain("ret-seed-02");
  });
});
