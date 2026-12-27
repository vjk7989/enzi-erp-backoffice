// E31.5 edges: control accounts in manual journals (rule R4), in the data layer, on the form and through the Roles screen.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { readRights } from "@/src/data/role-permissions";
import { SESSION_KEY } from "@/src/data/session";

import type { NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { RoleEdit } from "../../settings/role-edit";
import { accountRepo } from "../chart/data";
import { draftRepo, journalRepo, postJournals } from "../data";
import { postOpening } from "../opening/data";
import { postNewEvents } from "../posting";
import { JournalDetail } from "./detail";
import { ManualJournalForm } from "./manual-form";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

const AT = "2026-12-14T04:30:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const founder: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: AT };

const KEPT = [
  ["1200", "Trade receivables"],
  ["1250", "IC receivable"],
  ["1300", "Inventory finished goods"],
  ["1310", "Inventory raw materials"],
  ["1320", "Goods in transit (SG)"],
  ["1330", "Work in progress"],
  ["2000", "Trade payables"],
  ["2100", "GRNI"],
  ["2300", "Customer advances"],
  ["2400", "Store credit liability"],
  ["2410", "Points liability"],
  ["2500", "IC payable"],
] as const;
const SENTENCE = "This account is kept by the system. Say why you are changing it.";

/** A manual journal of 1.00 from one account to another. */
const manual = (debit: string, credit: string, over: Partial<NewJournal> = {}): NewJournal => ({
  companyId: "co-sg",
  date: "2026-12-10",
  source: "manual",
  memo: "Count correction",
  lines: [
    { account: debit, debit: 100, credit: 0 },
    { account: credit, debit: 0, credit: 100 },
  ],
  by: "usr-farah",
  at: AT,
  ...over,
});
const refused = (error: string, index = 0) => ({ ok: false, refusals: [{ index, error }] });
const journals = async () => (await journalRepo.list({ pageSize: 10_000 })).items;

const as = (userId: string, ui: ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const choose = (trigger: HTMLElement, option: string) => {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
};
const account = (n: number) => screen.getByRole("combobox", { name: `Account ${n}` });
const offered = () => {
  fireEvent.keyDown(account(1), { key: "Enter" });
  return screen.getAllByRole("option").map((o) => o.textContent);
};
const postBtn = () => screen.findByRole("button", { name: "Post journal" });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  resetAll();
  push.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("posting to a control account (AC 1, AC 2)", () => {
  it.each(KEPT)("finance is refused on %s %s, by code and name", async (code, name) => {
    expect(await postJournals([manual(code, "3000")], finance)).toEqual(refused(`Only the founder can post to ${code} ${name}.`));
    expect(await journals()).toEqual([]);
  });

  it("an inventory account added to the chart is refused too, and the open tax and freight accounts are not", async () => {
    await accountRepo.create({ code: "1340", name: "Samples stock", type: "asset", subType: "inventory", status: "active" });
    expect(await postJournals([manual("1340", "3000")], finance)).toEqual(refused("Only the founder can post to 1340 Samples stock."));
    expect(await postJournals([manual("2150", "1100"), manual("2160", "1100"), manual("2170", "1100")], finance)).toMatchObject({ ok: true });
  });

  it("a control account on the second line only is found", async () => {
    expect(await postJournals([manual("1100", "2100")], finance)).toEqual(refused("Only the founder can post to 2100 GRNI."));
    expect(await postJournals([manual("1100", "2100", { memo: "" })], founder)).toEqual(refused("Say why in the memo: 2100 GRNI is kept by the system."));
  });

  it.each(["", "  \t "])("the founder with memo %j is refused", async (memo) => {
    expect(await postJournals([manual("1310", "3000", { memo })], founder)).toEqual(
      refused("Say why in the memo: 1310 Inventory raw materials is kept by the system."),
    );
    expect(await journals()).toEqual([]);
  });

  it("the founder with a reason posts; open accounts still need no memo", async () => {
    expect(await postJournals([manual("1310", "2100"), manual("1100", "3000", { memo: "" })], founder)).toMatchObject({ ok: true });
    expect((await journals()).map((j) => j.memo).sort()).toEqual(["", "Count correction"]);
  });

  it("E25.4: 1200 needs the founder and a reason; 4020 and 6600 stay open to finance", async () => {
    const own = { companyId: "co-in" };
    expect(await postJournals([manual("6600", "1200", own)], finance)).toEqual(refused("Only the founder can post to 1200 Trade receivables."));
    expect(await postJournals([manual("6600", "1200", { ...own, memo: " " })], founder)).toEqual(refused("Say why in the memo: 1200 Trade receivables is kept by the system."));
    expect(await journals()).toEqual([]);
    expect(await postJournals([manual("6600", "1200", own)], founder)).toMatchObject({ ok: true });
    expect(await postJournals([manual("6600", "4020", own)], finance)).toMatchObject({ ok: true });
  });

  it("one control account in a batch stops the whole batch", async () => {
    const batch = [manual("1100", "3000"), manual("1310", "3000"), manual("6100", "1100")];
    expect(await postJournals(batch, finance)).toEqual(refused("Only the founder can post to 1310 Inventory raw materials.", 1));
    expect(await journals()).toEqual([]);
  });
});

describe("what the rule leaves alone (AC 3)", () => {
  it("finance reverses the founder's control account journal from its page", async () => {
    expect((await postJournals([manual("1310", "2100")], founder)).ok).toBe(true);
    as("usr-farah", <JournalDetail id="JE-SG-2627-000001" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reverse" }));
    fireEvent.change(await screen.findByLabelText("Your reason"), { target: { value: "Wrong count" } });
    fireEvent.click(screen.getByRole("button", { name: "Reverse journal" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/journals/view?id=JE-SG-2627-000002"));
    const back = (await journals()).find((j) => j.reversalOf === "JE-SG-2627-000001")!;
    expect(back.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["1310", 0, 100], ["2100", 100, 0]]);
  });

  it("finance posts opening balances on stock and payables", async () => {
    const rows = [
      { account: "1300", debit: "100", credit: "" },
      { account: "2000", debit: "", credit: "100" },
    ];
    expect(await postOpening("co-in", rows, finance)).toMatchObject({ ok: true });
  });

  it("Post new events by finance still reaches control accounts, with no new exception", async () => {
    const run = await postNewEvents(finance);
    expect(run.refusal).toBeUndefined();
    expect(run.exceptions.map((e) => e.sourceId)).toEqual(["ses-seed-13"]);
    const used = new Set((await journals()).flatMap((j) => j.lines.map((l) => l.account)));
    expect(KEPT.some(([code]) => used.has(code))).toBe(true);
  });
});

describe("the manual journal form", () => {
  it("finance is not offered any control account, and still sees the open ones", async () => {
    as("usr-farah", <ManualJournalForm />);
    await postBtn();
    const names = offered();
    for (const [code, name] of KEPT) expect(names).not.toContain(`${code} ${name}`);
    expect(names).toEqual(expect.arrayContaining(["1100 Bank", "2160 Customs duty payable", "3000 Share capital"]));
  });

  it("the founder is offered all of them, and sees the sentence only while one is chosen", async () => {
    as("usr-sujith", <ManualJournalForm />);
    await postBtn();
    expect(offered()).toEqual(expect.arrayContaining(KEPT.map(([code, name]) => `${code} ${name}`)));
    fireEvent.keyDown(screen.getByRole("option", { name: "1100 Bank" }), { key: "Enter" });
    expect(screen.queryByText(SENTENCE)).toBeNull();
    choose(account(2), "2000 Trade payables");
    expect(screen.getByText(SENTENCE)).toBeInTheDocument();
    choose(account(2), "3000 Share capital");
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it("finance posting an old draft with a control account is refused by name, and the draft stays", async () => {
    const d = await draftRepo.create({ companyId: "co-sg", date: "2026-12-10", memo: "Old", lines: manual("1310", "3000").lines, by: "usr-farah" });
    as("usr-farah", <ManualJournalForm id={d.id} />);
    fireEvent.click(await postBtn());
    expect(await screen.findByRole("alert")).toHaveTextContent("Only the founder can post to 1310 Inventory raw materials.");
    expect(screen.queryByText(SENTENCE)).toBeNull();
    expect(await draftRepo.get(d.id)).toBeTruthy();
    expect(await journals()).toEqual([]);
  });
});

describe("the right on the Roles screen", () => {
  it("switched on for finance it works with a reason; switched off again it is refused", async () => {
    const toggle = async (stored: number) => {
      const page = as("usr-sujith", <RoleEdit />);
      choose(screen.getByRole("combobox", { name: "Role" }), "Finance");
      const box = screen.getByRole("checkbox", { name: "Post to control accounts" });
      await waitFor(() => expect(box).toBeEnabled());
      fireEvent.click(box);
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(readRights()).toHaveLength(stored));
      page.unmount();
    };

    await toggle(1);
    expect(await postJournals([manual("1310", "3000", { memo: " " })], finance)).toEqual(
      refused("Say why in the memo: 1310 Inventory raw materials is kept by the system."),
    );
    expect((await postJournals([manual("1310", "3000")], finance)).ok).toBe(true);
    const form = as("usr-farah", <ManualJournalForm />);
    await postBtn();
    expect(offered()).toContain("1310 Inventory raw materials");
    form.unmount();

    await toggle(0);
    expect(await postJournals([manual("1310", "3000")], finance)).toEqual(refused("Only the founder can post to 1310 Inventory raw materials."));
  });
});
