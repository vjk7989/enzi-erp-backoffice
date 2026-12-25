import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { reverseJournal, type Journal, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { draftRepo, journalRepo, postJournals } from "../data";
import { JournalDetail } from "./detail";
import { JournalList } from "./list";
import { ManualJournalForm } from "./manual-form";
import { TrialBalance } from "./trial-balance";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

const AT = "2026-12-14T04:30:00.000Z"; // 10:00 in Kolkata
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const founder: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: AT };
const auditor: Ctx = { user: { id: "usr-anil", name: "Anil", role: "auditor" }, at: AT };

const manual = (over: Partial<NewJournal> = {}): NewJournal => ({
  companyId: "co-sg",
  date: "2026-12-10",
  source: "manual",
  memo: "Opening cash",
  lines: [
    { account: "1100", debit: 5000, credit: 0 },
    { account: "3000", debit: 0, credit: 5000 },
  ],
  by: "usr-farah",
  at: AT,
  ...over,
});

const post = async (j: NewJournal, ctx: Ctx = finance): Promise<Journal> => {
  const r = await postJournals([j], ctx);
  if (!r.ok) throw new Error(r.refusals.map((x) => x.error).join(" "));
  return r.posted[0]!;
};
const reverse = async (j: Journal, date = "2026-12-12"): Promise<Journal> => {
  const all = (await journalRepo.list({ pageSize: 10_000 })).items;
  const made = reverseJournal(j, date, "usr-farah", "Wrong", all, AT);
  if (!made.ok) throw new Error(made.error);
  return post(made.patch.journal);
};
const journals = async () => (await journalRepo.list({ pageSize: 10_000 })).items;

const as = (userId: string, ui: ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const choose = (trigger: HTMLElement, option: string) => {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
};
const combo = (name: string) => screen.getByRole("combobox", { name });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  resetAll();
  push.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("roles × Post / Reverse / Save", () => {
  const users: [string, boolean][] = [
    ["usr-sujith", true],
    ["usr-farah", true],
    ["usr-aditi", false],
    ["usr-kabir", false],
    ["usr-meera", false],
    ["usr-rajesh", false],
    ["usr-priya", false],
    ["usr-neha", false],
    ["usr-anil", false],
  ];

  it.each(users)("%s may write journals: %s", async (userId, allowed) => {
    await post(manual());
    const detail = as(userId, <JournalDetail id="JE-SG-2627-000001" />);
    await screen.findByRole("heading", { level: 1, name: "JE-SG-2627-000001" });
    expect(screen.queryByRole("button", { name: "Reverse" }) !== null).toBe(allowed);
    detail.unmount();

    const form = as(userId, <ManualJournalForm />);
    if (allowed) {
      expect(await screen.findByRole("button", { name: "Post journal" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save draft" })).toBeInTheDocument();
    } else {
      expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Post journal" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    }
    form.unmount();

    as(userId, <JournalList />);
    await screen.findByRole("link", { name: "JE-SG-2627-000001" });
    expect(screen.queryByRole("link", { name: "New manual journal" }) !== null).toBe(allowed);
  });

  it("postJournals refuses a role without money.post and writes nothing", async () => {
    const r = await postJournals([manual()], auditor);
    expect(r.ok).toBe(false);
    expect(await journals()).toHaveLength(0);
  });
});

describe("journal list", () => {
  const seedTwo = async () => {
    await post(manual());
    await post(
      manual({
        companyId: "co-in",
        date: "2026-11-20",
        memo: "Fabric receipt",
        source: { type: "receipt", id: "GRN-IN-1", key: "receipt:GRN-IN-1" },
        lines: [
          { account: "1100", debit: 12345, credit: 0 },
          { account: "2000", debit: 0, credit: 12345 },
        ],
      }),
    );
  };
  const table = () => screen.getByRole("table", { name: /Posted journals/ });

  it("shows number, memo, source and the debit total from minor units for both companies", async () => {
    await seedTwo();
    as("usr-farah", <JournalList />);
    await screen.findByRole("link", { name: "JE-SG-2627-000001" });
    const t = within(table());
    expect(t.getByRole("link", { name: "JE-IN-2627-000001" })).toBeInTheDocument();
    expect(t.getByText("50.00")).toBeInTheDocument();
    expect(t.getByText("123.45")).toBeInTheDocument();
    expect(t.getByText("Manual")).toBeInTheDocument();
    expect(t.getByText("receipt")).toBeInTheDocument();
    expect(t.getByText("Fabric receipt")).toBeInTheDocument();
  });

  it("filters by company, then period, then source; changing company resets the period", async () => {
    await seedTwo();
    as("usr-farah", <JournalList />);
    await screen.findByRole("link", { name: "JE-SG-2627-000001" });

    choose(combo("Company"), "ENZI India");
    expect(within(table()).queryByRole("link", { name: "JE-SG-2627-000001" })).toBeNull();
    expect(within(table()).getByRole("link", { name: "JE-IN-2627-000001" })).toBeInTheDocument();

    fireEvent.keyDown(combo("Period"), { key: "Enter" });
    expect(screen.queryByRole("option", { name: "SG 2026-11" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("option", { name: "IN 2026-12" }), { key: "Enter" });
    expect(screen.getByText("No journal matches.")).toBeInTheDocument();

    choose(combo("Period"), "IN 2026-11");
    expect(within(table()).getByRole("link", { name: "JE-IN-2627-000001" })).toBeInTheDocument();

    choose(combo("Source"), "Manual");
    expect(screen.getByText("No journal matches.")).toBeInTheDocument();
    choose(combo("Source"), "receipt");
    expect(within(table()).getByRole("link", { name: "JE-IN-2627-000001" })).toBeInTheDocument();

    choose(combo("Company"), "ENZI Singapore");
    expect(combo("Period")).toHaveTextContent("All periods");
    choose(combo("Source"), "Manual");
    expect(within(table()).getByRole("link", { name: "JE-SG-2627-000001" })).toBeInTheDocument();
    expect(within(table()).queryByRole("link", { name: "JE-IN-2627-000001" })).toBeNull();
  });

  it("marks only the reversed original with a Reversed chip", async () => {
    const j = await post(manual());
    await reverse(j);
    as("usr-farah", <JournalList />);
    await screen.findByRole("link", { name: "JE-SG-2627-000002" });
    const rows = within(table()).getAllByRole("row");
    const original = rows.find((r) => within(r).queryByRole("link", { name: "JE-SG-2627-000001" }))!;
    const reversal = rows.find((r) => within(r).queryByRole("link", { name: "JE-SG-2627-000002" }))!;
    expect(within(original).getByText("Reversed")).toBeInTheDocument();
    expect(within(reversal).queryByText("Reversed")).toBeNull();
  });

  it("lists drafts separately from posted journals and filters them by company", async () => {
    await post(manual());
    const d = await draftRepo.create({ companyId: "co-in", date: "", memo: "", lines: [{ account: "1100", debit: 10001, credit: 0 }], by: "usr-farah" });
    as("usr-farah", <JournalList />);
    const drafts = await screen.findByRole("table", { name: "Drafts" });
    const link = within(drafts).getByRole("link", { name: "(no memo)" });
    expect(link).toHaveAttribute("href", `/money/journals/manual?id=${encodeURIComponent(d.id)}`);
    expect(within(drafts).getByText("100.01")).toBeInTheDocument();
    expect(within(table()).queryByText("(no memo)")).toBeNull();

    choose(combo("Company"), "ENZI Singapore");
    expect(screen.queryByRole("table", { name: "Drafts" })).toBeNull();
  });

  it("shows no Drafts section when there are none", async () => {
    await post(manual());
    as("usr-farah", <JournalList />);
    await screen.findByRole("link", { name: "JE-SG-2627-000001" });
    expect(screen.queryByRole("heading", { name: "Drafts" })).toBeNull();
  });
});

describe("journal detail", () => {
  it("an unknown id shows not found", async () => {
    as("usr-farah", <JournalDetail id="JE-SG-2627-999999" />);
    expect(await screen.findByText("We could not find that journal.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reverse" })).toBeNull();
  });

  it("shows code + name, debit, credit, fx, memo, placeholder badge and links a receipt source to its record", async () => {
    await post(
      manual({
        placeholder: true,
        source: { type: "receipt", id: "GRN-SG-7", key: "receipt:GRN-SG-7" },
        lines: [
          { account: "1100", debit: 7550, credit: 0, fx: { currency: "USD", amount: 5600 }, memo: "Landed" },
          { account: "2000", debit: 0, credit: 7550 },
        ],
      }),
    );
    as("usr-farah", <JournalDetail id="JE-SG-2627-000001" />);
    const lines = await screen.findByRole("table", { name: "Journal lines" });
    expect(within(lines).getByText("1100 Bank")).toBeInTheDocument();
    expect(within(lines).getByText("2000 Trade payables")).toBeInTheDocument();
    expect(within(lines).getAllByText("75.50")).toHaveLength(2);
    expect(within(lines).getByText("USD 56.00")).toBeInTheDocument();
    expect(within(lines).getByText("Landed")).toBeInTheDocument();
    expect(screen.getByText("Placeholder")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /GRN-SG-7/ })).toHaveAttribute("href", "/buying/receipts/view?id=GRN-SG-7");
  });

  it("a source without a record screen is plain text, and no placeholder badge without the flag", async () => {
    await post(manual({ source: { type: "fx-revaluation", id: "FXR-1", key: "fx-revaluation:FXR-1" } }));
    as("usr-farah", <JournalDetail id="JE-SG-2627-000001" />);
    expect(await screen.findByText("fx-revaluation")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /FXR-1/ })).toBeNull();
    expect(screen.queryByText("Placeholder")).toBeNull();
  });

  it("links original and reversal both ways and disables Reverse on each", async () => {
    const j = await post(manual());
    await reverse(j);
    const a = as("usr-farah", <JournalDetail id="JE-SG-2627-000001" />);
    expect(await screen.findByRole("link", { name: "JE-SG-2627-000002" })).toHaveAttribute("href", "/money/journals/view?id=JE-SG-2627-000002");
    expect(screen.getByRole("button", { name: "Reverse" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reverse" })).toHaveAttribute("title", "This journal is already reversed.");
    a.unmount();

    as("usr-farah", <JournalDetail id="JE-SG-2627-000002" />);
    expect(await screen.findByRole("link", { name: "JE-SG-2627-000001" })).toHaveAttribute("href", "/money/journals/view?id=JE-SG-2627-000001");
    expect(screen.getByRole("button", { name: "Reverse" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reverse" })).toHaveAttribute("title", "A reversal cannot be reversed.");
  });
});

describe("reverse dialog", () => {
  const open = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Reverse" }));
    return screen.findByRole("button", { name: "Reverse journal" });
  };

  it("defaults the date to the local (Kolkata) day, not the UTC day", async () => {
    vi.setSystemTime(new Date("2026-12-13T20:00:00.000Z")); // 01:30 on 14 Dec in Kolkata
    await post(manual());
    as("usr-farah", <JournalDetail id="JE-SG-2627-000001" />);
    await open();
    expect(screen.getByLabelText("Reversal date")).toHaveValue("2026-12-14");
  });

  it("a blank reason keeps Reverse journal disabled", async () => {
    await post(manual());
    as("usr-farah", <JournalDetail id="JE-SG-2627-000001" />);
    const go = await open();
    fireEvent.change(screen.getByLabelText("Your reason"), { target: { value: "   " } });
    expect(go).toBeDisabled();
  });

  it("a date in a closed period is refused, naming the period; nothing is written", async () => {
    await post(manual());
    as("usr-farah", <JournalDetail id="JE-SG-2627-000001" />);
    const go = await open();
    fireEvent.change(screen.getByLabelText("Reversal date"), { target: { value: "2026-10-15" } });
    fireEvent.change(screen.getByLabelText("Your reason"), { target: { value: "Late" } });
    fireEvent.click(go);
    expect(await screen.findByRole("alert")).toHaveTextContent("co-sg-2026-07");
    expect(await journals()).toHaveLength(1);
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps fx and placeholder, swaps sides, leaves the original unchanged", async () => {
    const j = await post(
      manual({
        placeholder: true,
        lines: [
          { account: "1100", debit: 7550, credit: 0, fx: { currency: "USD", amount: 5600 } },
          { account: "2000", debit: 0, credit: 7550 },
        ],
      }),
      founder,
    );
    const before = (await journals())[0]!;
    as("usr-farah", <JournalDetail id={j.number} />);
    const go = await open();
    fireEvent.change(screen.getByLabelText("Your reason"), { target: { value: "Wrong supplier" } });
    fireEvent.click(go);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/journals/view?id=JE-SG-2627-000002"));
    const all = await journals();
    const r = all.find((x) => x.number === "JE-SG-2627-000002")!;
    expect(r.placeholder).toBe(true);
    expect(r.reversalOf).toBe(j.number);
    expect(r.date).toBe("2026-12-14");
    expect(r.lines[0]).toMatchObject({ account: "1100", debit: 0, credit: 7550, fx: { currency: "USD", amount: 5600 } });
    expect(r.lines[1]).toMatchObject({ account: "2000", debit: 7550, credit: 0 });
    expect(all.find((x) => x.number === j.number)).toEqual(before);
  });

  it("a double click on Reverse journal posts one reversal", async () => {
    await post(manual());
    as("usr-farah", <JournalDetail id="JE-SG-2627-000001" />);
    const go = await open();
    fireEvent.change(screen.getByLabelText("Your reason"), { target: { value: "Twice" } });
    fireEvent.click(go);
    fireEvent.click(go);
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await journals()).filter((x) => x.reversalOf === "JE-SG-2627-000001")).toHaveLength(1);
  });

  it("refuses when another tab reversed the journal while the dialog was open", async () => {
    const j = await post(manual());
    as("usr-farah", <JournalDetail id={j.number} />);
    const go = await open();
    await reverse(j); // the other tab
    fireEvent.change(screen.getByLabelText("Your reason"), { target: { value: "Again" } });
    fireEvent.click(go);
    await waitFor(async () => expect((await journals()).length).toBeGreaterThanOrEqual(2));
    await new Promise((r) => setTimeout(r, 50));
    expect((await journals()).filter((x) => x.reversalOf === j.number)).toHaveLength(1);
  });

  it("the domain refuses reversing a reversal or an already-reversed journal", async () => {
    const j = await post(manual());
    const r = await reverse(j);
    const all = await journals();
    expect(reverseJournal(j, "2026-12-14", "usr-farah", "x", all).ok).toBe(false);
    expect(reverseJournal(r, "2026-12-14", "usr-farah", "x", all).ok).toBe(false);
  });
});

describe("manual journal form", () => {
  const amounts = () => screen.getAllByLabelText(/^Amount \(/);
  const line = (i: number, account: string, side: "Debit" | "Credit", amount: string) => {
    choose(combo(`Account ${i + 1}`), account);
    if (side === "Credit") choose(screen.getAllByRole("combobox", { name: "Side" })[i]!, "Credit");
    fireEvent.change(amounts()[i]!, { target: { value: amount } });
  };
  const postBtn = () => screen.getByRole("button", { name: "Post journal" });

  it("0.1 + 0.2 against 0.3 is exact in minor units, posts, and opens the journal", async () => {
    as("usr-farah", <ManualJournalForm />);
    await screen.findByRole("button", { name: "Post journal" });
    fireEvent.click(screen.getByRole("button", { name: "Add a line" }));
    fireEvent.change(screen.getByLabelText("Memo"), { target: { value: "Float check" } });
    line(0, "5000 COGS", "Debit", "0.1");
    line(1, "5000 COGS", "Debit", "0.2");
    line(2, "1100 Bank", "Credit", "0.3");
    expect(screen.getByTestId("mj-totals")).toHaveTextContent("Debit 0.30 · Credit 0.30 · Balanced");
    expect(postBtn()).toBeEnabled();
    fireEvent.click(postBtn());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/journals/view?id=JE-SG-2627-000001"));
    const [j] = await journals();
    expect(j!.lines.map((l) => [l.debit, l.credit])).toEqual([
      [10, 0],
      [20, 0],
      [0, 30],
    ]);
    expect(j!.lines.every((l) => (l.debit > 0) !== (l.credit > 0))).toBe(true);
    expect(j!.source).toBe("manual");
    expect(j!.date).toBe("2026-12-14");
  });

  it("India: unbalanced by one paisa keeps Post disabled and shows the difference", async () => {
    as("usr-farah", <ManualJournalForm />);
    await screen.findByRole("button", { name: "Post journal" });
    expect(await screen.findAllByLabelText("Amount (SGD)")).toHaveLength(2);
    choose(combo("Company"), "ENZI India");
    expect(screen.getAllByLabelText("Amount (INR)")).toHaveLength(2);
    line(0, "1100 Bank", "Debit", "100.00");
    line(1, "3000 Share capital", "Credit", "99.99");
    expect(screen.getByTestId("mj-totals")).toHaveTextContent("Debit 100.00 · Credit 99.99 · Difference 0.01");
    expect(postBtn()).toBeDisabled();
    fireEvent.change(amounts()[1]!, { target: { value: "100" } });
    expect(postBtn()).toBeEnabled();
  });

  it.each(["-5", "abc", "", "0", "1,000"])("amount %j counts as nothing, so Post stays disabled", async (bad) => {
    as("usr-farah", <ManualJournalForm />);
    await screen.findByRole("button", { name: "Post journal" });
    line(0, "1100 Bank", "Debit", bad);
    line(1, "3000 Share capital", "Credit", bad);
    expect(postBtn()).toBeDisabled();
  });

  it("balanced amounts with a line missing its account keep Post disabled", async () => {
    as("usr-farah", <ManualJournalForm />);
    await screen.findByRole("button", { name: "Post journal" });
    line(0, "1100 Bank", "Debit", "5");
    fireEvent.change(amounts()[1]!, { target: { value: "5" } });
    choose(screen.getAllByRole("combobox", { name: "Side" })[1]!, "Credit");
    expect(screen.getByTestId("mj-totals")).toHaveTextContent("Balanced");
    expect(postBtn()).toBeDisabled();
  });

  it("a date in October is refused naming co-sg-2026-07; nothing is written and the draft is kept", async () => {
    const d = await draftRepo.create({
      companyId: "co-sg",
      date: "2026-10-15",
      memo: "Late accrual",
      lines: [
        { account: "5000", debit: 1000, credit: 0 },
        { account: "1100", debit: 0, credit: 1000 },
      ],
      by: "usr-farah",
    });
    as("usr-farah", <ManualJournalForm id={d.id} />);
    await screen.findByRole("heading", { name: "Edit draft journal" });
    fireEvent.click(postBtn());
    expect(await screen.findByRole("alert")).toHaveTextContent("co-sg-2026-07");
    expect(await journals()).toHaveLength(0);
    expect(await draftRepo.get(d.id)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it("edit a draft then post: the journal carries the edit and the draft is deleted", async () => {
    const d = await draftRepo.create({
      companyId: "co-in",
      date: "2026-12-01",
      memo: "Draft memo",
      lines: [
        { account: "5000", debit: 25050, credit: 0 },
        { account: "1100", debit: 0, credit: 25050 },
      ],
      by: "usr-farah",
    });
    as("usr-farah", <ManualJournalForm id={d.id} />);
    await screen.findByRole("heading", { name: "Edit draft journal" });
    expect(amounts()[0]).toHaveValue("250.50");
    fireEvent.change(screen.getByLabelText("Memo"), { target: { value: "Edited memo" } });
    fireEvent.click(postBtn());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/journals/view?id=JE-IN-2627-000001"));
    const [j] = await journals();
    expect(j!.memo).toBe("Edited memo");
    expect(j!.lines[0]!.debit).toBe(25050);
    expect(await draftRepo.get(d.id)).toBeFalsy();
  });

  it("saving a half-filled new draft (second line still blank) creates one draft", async () => {
    as("usr-farah", <ManualJournalForm />);
    await screen.findByRole("button", { name: "Post journal" });
    expect(screen.queryByRole("button", { name: "Delete draft" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Memo"), { target: { value: "Half done" } });
    line(0, "1100 Bank", "Debit", "12.34");
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/journals"));
    const saved = (await draftRepo.list({ pageSize: 100 })).items;
    expect(saved).toHaveLength(1);
    expect(saved[0]!.lines[0]).toMatchObject({ account: "1100", debit: 1234, credit: 0 });
    expect(await journals()).toHaveLength(0);
  });

  it("re-saving an existing draft updates it in place", async () => {
    const d = await draftRepo.create({ companyId: "co-sg", date: "2026-12-01", memo: "v1", lines: [], by: "usr-farah" });
    as("usr-farah", <ManualJournalForm id={d.id} />);
    await screen.findByRole("heading", { name: "Edit draft journal" });
    fireEvent.change(screen.getByLabelText("Memo"), { target: { value: "v2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/journals"));
    const saved = (await draftRepo.list({ pageSize: 100 })).items;
    expect(saved).toHaveLength(1);
    expect(saved[0]!.memo).toBe("v2");
  });

  it("deletes a draft", async () => {
    const d = await draftRepo.create({ companyId: "co-sg", date: "2026-12-01", memo: "Bin me", lines: [], by: "usr-farah" });
    as("usr-farah", <ManualJournalForm id={d.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete draft" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/journals"));
    expect(await draftRepo.get(d.id)).toBeFalsy();
  });

  it("an unknown draft id shows not found", async () => {
    as("usr-farah", <ManualJournalForm id="jd-missing" />);
    expect(await screen.findByText("We could not find that draft.")).toBeInTheDocument();
  });

  it("a double click on Post journal posts one journal", async () => {
    as("usr-farah", <ManualJournalForm />);
    await screen.findByRole("button", { name: "Post journal" });
    line(0, "1100 Bank", "Debit", "1");
    line(1, "3000 Share capital", "Credit", "1");
    fireEvent.click(postBtn());
    fireEvent.click(postBtn());
    await waitFor(() => expect(push).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(await journals()).toHaveLength(1);
  });
});

describe("trial balance", () => {
  const seed = async () => {
    await post(
      manual({
        date: "2026-11-05",
        lines: [
          { account: "1100", debit: 1000, credit: 0 },
          { account: "3000", debit: 0, credit: 1000 },
        ],
      }),
    );
    await post(
      manual({
        date: "2026-12-05",
        lines: [
          { account: "5000", debit: 250, credit: 0 },
          { account: "1100", debit: 0, credit: 250 },
        ],
      }),
    );
  };
  const row = (name: RegExp) => screen.getByRole("row", { name });

  it("defaults to fiscal year to date with zero openings and equal totals", async () => {
    await seed();
    as("usr-farah", <TrialBalance />);
    expect(await screen.findByTestId("tb-totals")).toHaveTextContent("Total debit 12.50 · Total credit 12.50 · Balanced");
    expect(combo("Period")).toHaveTextContent("Fiscal year 2627 to date");
    const bank = within(row(/1100 Bank/)).getAllByRole("cell").map((c) => c.textContent);
    expect(bank).toEqual(["1100 Bank", "0.00", "10.00", "2.50", "7.50"]);
  });

  it("a single period carries earlier movement as the opening balance", async () => {
    await seed();
    as("usr-farah", <TrialBalance />);
    await screen.findByTestId("tb-totals");
    choose(combo("Period"), "2026-12");
    expect(screen.getByTestId("tb-totals")).toHaveTextContent("Total debit 2.50 · Total credit 2.50 · Balanced");
    expect(within(row(/1100 Bank/)).getAllByRole("cell").map((c) => c.textContent)).toEqual(["1100 Bank", "10.00", "0.00", "2.50", "7.50"]);
    expect(within(row(/3000 Share capital/)).getAllByRole("cell").map((c) => c.textContent)).toEqual(["3000 Share capital", "10.00", "0.00", "0.00", "10.00"]);
  });

  it("India with no journals shows the empty text and no totals row", async () => {
    await seed();
    as("usr-farah", <TrialBalance />);
    await screen.findByTestId("tb-totals");
    choose(combo("Company"), "ENZI India");
    expect(await screen.findByText("No account moved in this period.")).toBeInTheDocument();
    expect(screen.queryByTestId("tb-totals")).toBeNull();
  });

  it("a reversal nets every account to zero and stays balanced", async () => {
    const j = await post(manual());
    await reverse(j);
    as("usr-farah", <TrialBalance />);
    expect(await screen.findByTestId("tb-totals")).toHaveTextContent("Total debit 100.00 · Total credit 100.00 · Balanced");
    expect(within(row(/1100 Bank/)).getAllByRole("cell").at(-1)).toHaveTextContent("0.00");
  });
});
