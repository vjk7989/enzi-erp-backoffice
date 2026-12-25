import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders, useResetDemoData } from "@/src/data/providers";
import { SESSION_KEY, useSession } from "@/src/data/session";
import sampleSeed from "@/src/data/seed/buying/samples.json";
import { requisitionRepo } from "@/src/modules/buying/requisitions/data";
import { Sidebar } from "@/src/shell/sidebar";

import { TodayScreen } from "./today";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));
vi.mock("next/navigation", () => ({ usePathname: () => "/today", useRouter: () => ({ push: vi.fn() }) }));

function Controls() {
  const { setUser } = useSession();
  const reset = useResetDemoData();
  return (
    <div>
      <button type="button" onClick={() => setUser("usr-kabir")}>be Kabir</button>
      <button type="button" onClick={() => setUser("usr-aditi")}>be Aditi</button>
      <button type="button" onClick={reset}>Reset demo data</button>
    </div>
  );
}

const as = (userId: string, extra = false) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(
    <>
      {extra && <Sidebar />}
      {extra && <Controls />}
      <TodayScreen />
    </>,
    { wrapper: AppProviders },
  );
};

/**
 * Finance's items are invoice differences, unacknowledged notes, orders waiting for their approval and (S2.3.2) the carrier
 * claim on the seeded GRN-000018 (short 2, damaged 1); S3.4.2 adds the Khan Market till difference. With those stores empty, Farah has nothing.
 * S6.23: the stock ledger goes too, or the seeded customs transfer loses its cost source and becomes a posting exception (finance's).
 */
const noInvoiceOrNoteItems = () => {
  for (const name of ["supplier-invoices", "returns", "purchase-orders", "receipts", "money-landed-costs", "till-sessions", "stock-movements", "money-settlements"]) localStorage.setItem(`enzi:v${name === "purchase-orders" ? 2 : 1}:${name}`, "[]");
};

/** S5.5 seeds smp-009 (a fit sample waiting on the designer); without it Kabir has exactly one item, the smp-002 approval. */
const kabirHasOneThing = () =>
  localStorage.setItem(
    "enzi:v1:samples",
    JSON.stringify(sampleSeed.filter((s) => s.id !== "smp-009").map((s) => ({ ...s, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z" }))),
  );

const progress = () => {
  const text = screen.getByText(/^\d+ done · \d+ for later · \d+ to go$/).textContent!;
  const [done, later, toGo] = text.match(/\d+/g)!.map(Number);
  return { done, later, toGo, total: done + later + toGo };
};
const card = () => screen.getByLabelText("Needs you now");
const later = async () => fireEvent.click(within(await screen.findByLabelText("Needs you now")).getByRole("button", { name: "Later today" }));
const badge = () => screen.getByRole("link", { name: /^Today/ }).textContent!.replace(/^Today/, "");

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 10, 14, 0));
});
afterEach(() => vi.useRealTimers());

describe("greeting by time of day", () => {
  it.each([
    [0, 0, "Good morning"],
    [11, 59, "Good morning"],
    [12, 0, "Good afternoon"],
    [16, 59, "Good afternoon"],
    [17, 0, "Good evening"],
    [23, 59, "Good evening"],
  ])("%i:%i reads '%s, Aditi' (first name only, as in 'Good afternoon, Aditi')", async (h, m, hello) => {
    vi.setSystemTime(new Date(2026, 11, 10, h, m));
    as("usr-aditi");
    expect(await screen.findByRole("heading", { level: 1, name: `${hello}, Aditi` })).toBeInTheDocument();
  });

  it("the eyebrow is the date as 'Weekday day Month'", async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 9, 0));
    as("usr-aditi");
    expect(await screen.findByText("Friday 1 January")).toBeInTheDocument();
  });
});

describe("how many things need you", () => {
  it("one thing reads singular", async () => {
    kabirHasOneThing();
    as("usr-kabir");
    expect(await screen.findByText("1 thing needs you today. Everything else is running as planned.")).toBeInTheDocument();
    expect(progress()).toMatchObject({ done: 0, later: 0, toGo: 1 });
  });

  it("several read plural", async () => {
    as("usr-aditi");
    expect(await screen.findByText(/^\d+ things need you today\. Everything else is running as planned\.$/)).toBeInTheDocument();
  });

  it("the progress counts add up after later and done, and match the aria-label", async () => {
    as("usr-aditi");
    await screen.findByLabelText("Needs you now");
    const start = progress();
    expect(start.done).toBe(0);
    await later();
    await waitFor(() => expect(progress().later).toBe(1));
    expect(progress().total).toBe(start.total);
    fireEvent.click(await screen.findByRole("button", { name: "Approve this requisition" }));
    await waitFor(() => expect(progress().done).toBe(1));
    const now = progress();
    expect(now.total).toBe(start.total);
    expect(screen.getByRole("img", { name: `${now.done} done, ${now.later} for later, ${now.toGo} to go` })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`^${now.toGo} things? needs? you today`))).toBeInTheDocument();
  });
});

describe("done today and later today persist per user and per day", () => {
  it("survive a remount the same day", async () => {
    const a = as("usr-aditi");
    await later();
    await screen.findByText(/1 for later/);
    a.unmount();
    as("usr-aditi");
    await screen.findByLabelText("Needs you now");
    expect(progress().later).toBe(1);
  });

  it("are kept per user", async () => {
    const a = as("usr-aditi");
    await later();
    await screen.findByText(/1 for later/);
    a.unmount();
    as("usr-kabir");
    await screen.findByLabelText("Needs you now");
    expect(progress()).toMatchObject({ done: 0, later: 0 });
  });

  it("reset the next day", async () => {
    const a = as("usr-aditi");
    await later();
    await screen.findByText(/1 for later/);
    a.unmount();
    vi.setSystemTime(new Date(2026, 11, 11, 9, 0));
    as("usr-aditi");
    await screen.findByLabelText("Needs you now");
    expect(progress()).toMatchObject({ done: 0, later: 0 });
    expect(screen.getByText("Nothing finished yet today.")).toBeInTheDocument();
  });

  it("are cleared by Reset demo data", async () => {
    as("usr-aditi", true);
    await later();
    fireEvent.click(await screen.findByRole("button", { name: "Approve this requisition" }));
    await waitFor(() => expect(progress().done).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: "Reset demo data" }));
    await waitFor(() => expect(progress()).toMatchObject({ done: 0, later: 0 }));
    expect(await screen.findByText("Nothing finished yet today.")).toBeInTheDocument();
    expect((await requisitionRepo.get("req-002"))!.status).toBe("submitted");
  });
});

describe("the queue follows the user", () => {
  it("switching user changes the greeting, the count and the card", async () => {
    kabirHasOneThing();
    as("usr-aditi", true);
    await screen.findByRole("heading", { level: 1, name: "Good afternoon, Aditi" });
    const aditiFirst = within(card()).getByRole("heading", { level: 2 }).textContent;
    fireEvent.click(screen.getByRole("button", { name: "be Kabir" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Good afternoon, Kabir" })).toBeInTheDocument();
    expect(screen.getByText(/^1 thing needs you today/)).toBeInTheDocument();
    expect(within(card()).getByRole("heading", { level: 2 }).textContent).not.toBe(aditiFirst);
    expect(within(card()).getByRole("button", { name: "Approve as designer" })).toBeInTheDocument();
  });

  it("an empty queue shows the empty state 'Nothing needs you right now.'", async () => {
    noInvoiceOrNoteItems();
    as("usr-farah");
    expect(await screen.findByRole("heading", { level: 2, name: "Nothing needs you right now." })).toBeInTheDocument();
    expect(screen.queryByLabelText("Needs you now")).toBeNull();
    expect(screen.queryByText(/\d+ done · \d+ for later/)).toBeNull();
    expect(screen.queryByText(/Up next/)).toBeNull();
  });

  it("putting off the only thing does not claim nothing needs you", async () => {
    kabirHasOneThing();
    as("usr-kabir");
    await later();
    await screen.findByText("Only what you put off for later is left.");
    expect(screen.queryByRole("heading", { level: 2, name: "Nothing needs you right now." })).toBeNull();
  });
});

describe("double-clicking an action", () => {
  it("runs it once: one toast, one Done today entry, one history line", async () => {
    as("usr-aditi");
    await later();
    const approve = await screen.findByRole("button", { name: "Approve this requisition" });
    await act(async () => {
      fireEvent.click(approve);
      fireEvent.click(approve);
    });
    await waitFor(() => expect(toast).toHaveBeenCalled());
    await waitFor(() => expect(progress().done).toBeGreaterThan(0));
    expect(toast).toHaveBeenCalledTimes(1);
    expect(progress().done).toBe(1);
    const history = (await requisitionRepo.get("req-002"))!.history.filter((h) => /approved/i.test(h.text));
    expect(history).toHaveLength(1);
  });
});

describe("a refused action", () => {
  it("toasts the reason and does not mark the item done", async () => {
    as("usr-aditi");
    await later();
    const approve = await screen.findByRole("button", { name: "Approve this requisition" });
    // Someone else approves it on the record screen first.
    await requisitionRepo.update("req-002", { status: "approved" });
    fireEvent.click(approve);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0][0]).toMatch(/cannot become approved/);
    expect(progress().done).toBe(0);
    expect(screen.getByText("Nothing finished yet today.")).toBeInTheDocument();
  });
});

describe("Coming up this week", () => {
  it("lists only the next seven days, each with a weekday", async () => {
    as("usr-sujith");
    const section = (await screen.findByRole("heading", { name: "Coming up this week" })).parentElement!;
    const days = within(section).queryAllByRole("listitem").map((li) => li.querySelector("span")!.textContent);
    expect(days.length).toBeGreaterThan(0);
    for (const d of days) expect(["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"]).toContain(d);
  });
});

describe("the sidebar badge", () => {
  // The badge loads after the menu (E37.3): have its code ready, and wait for it below.
  beforeAll(() => import("@/src/shell/today-count"));

  it("equals the to-go count and updates after Later and after an action", async () => {
    as("usr-aditi", true);
    await screen.findByLabelText("Needs you now");
    await waitFor(() => expect(Number(badge())).toBe(progress().toGo));
    await later();
    await waitFor(() => expect(Number(badge())).toBe(progress().toGo));
    const before = progress().toGo;
    fireEvent.click(await screen.findByRole("button", { name: "Approve this requisition" }));
    await waitFor(() => expect(progress().toGo).toBe(before - 1));
    await waitFor(() => expect(Number(badge())).toBe(before - 1));
  });

  it("is hidden when nothing is to go", async () => {
    noInvoiceOrNoteItems();
    as("usr-farah", true);
    await screen.findByRole("heading", { level: 2, name: "Nothing needs you right now." });
    expect(badge()).toBe("");
  });

  it("follows a user switch", async () => {
    kabirHasOneThing();
    as("usr-aditi", true);
    await screen.findByLabelText("Needs you now");
    fireEvent.click(screen.getByRole("button", { name: "be Kabir" }));
    await screen.findByRole("heading", { level: 1, name: "Good afternoon, Kabir" });
    await waitFor(() => expect(badge()).toBe("1"));
  });
});
