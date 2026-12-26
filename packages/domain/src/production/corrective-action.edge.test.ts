// E32.5 edges: due date limits in local days, every step in every wrong status and for every wrong role, history kept (R6, R7; AC 1, 3, 5).
import { localToday } from "../dates";
import type { UserRole } from "../masters";
import type { Ctx } from "../procurement/requisition";
import {
  CorrectiveActionSchema,
  canOwnAction,
  changeAction,
  checkAction,
  isLate,
  markDone,
  openAction,
  type ActionInput,
  type CorrectiveAction,
} from "./corrective-action";

const NOON = new Date(2026, 11, 20, 12).toISOString();
const as = (role: UserRole, status: "active" | "inactive" = "active", at = NOON): Ctx => ({ user: { id: `u-${role}`, name: role, role, status } as Ctx["user"], at });
const users = [
  { id: "u-qc", name: "Meera", role: "qc" as const, status: "active" as const },
  { id: "u-src", name: "Aditi", role: "sourcing" as const, status: "active" as const },
  { id: "u-gone", name: "Gone", role: "qc" as const, status: "inactive" as const },
];
const input: ActionInput = { supplierId: "sup-1", problem: "Skipped stitches", ownerId: "u-qc", dueOn: "2026-12-24" };
const action = (over: Partial<CorrectiveAction> = {}): CorrectiveAction => ({
  id: "ca-1",
  createdAt: NOON,
  updatedAt: NOON,
  number: "CA-000001",
  ...input,
  status: "open",
  history: [{ at: NOON, by: "Meera", text: "Meera opened the action." }],
  ...over,
});

describe("due date limits", () => {
  it("opening, changing and reopening all take today and refuse yesterday", () => {
    const steps = (dueOn: string) => [
      openAction({ ...input, dueOn }, as("qc"), [], users),
      changeAction(action(), { ownerId: "u-qc", dueOn }, as("qc"), users),
      checkAction(action({ status: "done", fix: "x" }), false, as("qc"), dueOn),
    ];
    for (const r of steps("2026-12-20")) expect(r.ok).toBe(true);
    for (const r of steps("2026-12-19")) expect(r).toEqual({ ok: false, error: "The due date must be today or later." });
  });

  it("today is the local day, just after and just before midnight", () => {
    const early = new Date(2026, 11, 20, 0, 1).toISOString();
    const late = new Date(2026, 11, 20, 23, 59).toISOString();
    for (const at of [early, late]) {
      expect(openAction({ ...input, dueOn: "2026-12-20" }, as("qc", "active", at), [], users).ok, at).toBe(true);
      expect(openAction({ ...input, dueOn: "2026-12-19" }, as("qc", "active", at), [], users).ok, at).toBe(false);
    }
  });

  it("an empty date asks for one", () => {
    const wanted = { ok: false, error: "Pick a due date." };
    expect(openAction({ ...input, dueOn: "" }, as("qc"), [], users)).toEqual(wanted);
    expect(changeAction(action(), { ownerId: "u-src", dueOn: "" }, as("qc"), users)).toEqual(wanted);
    expect(checkAction(action({ status: "done" }), false, as("qc"), "")).toEqual(wanted);
  });

  it("a late date stays when only the owner changes, but cannot move to another past day", () => {
    const a = action({ dueOn: "2026-12-10" });
    const r = changeAction(a, { ownerId: "u-src", dueOn: "2026-12-10" }, as("qc"), users);
    expect(r).toMatchObject({ ok: true, patch: { ownerId: "u-src", dueOn: "2026-12-10" } });
    expect(changeAction(a, { ownerId: "u-src", dueOn: "2026-12-19" }, as("qc"), users)).toEqual({ ok: false, error: "The due date must be today or later." });
  });

  it("is late the day after, over a month end and a year end", () => {
    expect(isLate({ status: "open", dueOn: "2026-12-31" }, "2026-12-31")).toBe(false);
    expect(isLate({ status: "open", dueOn: "2026-12-31" }, "2027-01-01")).toBe(true);
    expect(isLate({ status: "closed", dueOn: "2026-11-30" }, localToday(new Date(NOON)))).toBe(false);
  });
});

describe("who and when", () => {
  it.each([
    ["mark done", "done", (a: CorrectiveAction) => markDone(a, "again", as("qc"))],
    ["mark done", "closed", (a: CorrectiveAction) => markDone(a, "again", as("qc"))],
    ["change", "done", (a: CorrectiveAction) => changeAction(a, { ownerId: "u-src", dueOn: "2026-12-30" }, as("qc"), users)],
    ["change", "closed", (a: CorrectiveAction) => changeAction(a, { ownerId: "u-src", dueOn: "2026-12-30" }, as("qc"), users)],
    ["close", "open", (a: CorrectiveAction) => checkAction(a, true, as("qc"))],
    ["reopen", "open", (a: CorrectiveAction) => checkAction(a, false, as("qc"), "2026-12-30")],
    ["close", "closed", (a: CorrectiveAction) => checkAction(a, true, as("qc"))],
    ["reopen", "closed", (a: CorrectiveAction) => checkAction(a, false, as("qc"), "2026-12-30")],
  ] as const)("%s is refused on a(n) %s action with a sentence, and the action is untouched", (_step, status, run) => {
    const a = action({ status, ...(status === "open" ? {} : { fix: "First fix" }) });
    const before = structuredClone(a);
    expect(run(a)).toEqual({ ok: false, error: expect.stringMatching(/^Only an .+\.$/) });
    expect(a).toEqual(before);
  });

  it("only quality, sourcing and the founder open, change and mark done; only quality and the founder check", () => {
    const roles: UserRole[] = ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "store", "support", "auditor"];
    const allowed = (run: (c: Ctx) => { ok: boolean }) => roles.filter((r) => run(as(r)).ok);
    const manage = ["founder", "sourcing", "qc"];
    expect(allowed((c) => openAction(input, c, [], users))).toEqual(manage);
    expect(allowed((c) => changeAction(action(), { ownerId: "u-src", dueOn: input.dueOn }, c, users))).toEqual(manage);
    expect(allowed((c) => markDone(action(), "Fixed", c))).toEqual(manage);
    expect(allowed((c) => checkAction(action({ status: "done" }), true, c))).toEqual(["founder", "qc"]);
    expect(allowed((c) => checkAction(action({ status: "done" }), false, c, "2026-12-30"))).toEqual(["founder", "qc"]);
  });

  it("someone switched off can do no step, own nothing and be given nothing", () => {
    const off = as("qc", "inactive");
    for (const r of [
      openAction(input, off, [], users),
      changeAction(action(), { ownerId: "u-src", dueOn: input.dueOn }, off, users),
      markDone(action(), "Fixed", off),
      checkAction(action({ status: "done" }), true, off),
      openAction({ ...input, ownerId: "u-gone" }, as("qc"), [], users),
      openAction({ ...input, ownerId: "" }, as("qc"), [], users),
      changeAction(action(), { ownerId: "u-gone", dueOn: input.dueOn }, as("qc"), users),
    ]) expect(r.ok).toBe(false);
    expect(canOwnAction({ role: "qc", status: "inactive" })).toBe(false);
    expect(canOwnAction(undefined)).toBe(false);
  });
});

it("open, done, not fixed, done again, closed: every line stays and the row stays valid", () => {
  const opened = openAction({ ...input, problem: "  Holes\n" }, as("sourcing"), [{ number: "CA-000009" }], users);
  if (!opened.ok) throw new Error(opened.error);
  let a: CorrectiveAction = { ...opened.patch, id: "ca-1", createdAt: NOON, updatedAt: NOON };
  expect(a).toMatchObject({ number: "CA-000010", problem: "Holes" });
  expect(markDone(a, " \n\t", as("sourcing"))).toEqual({ ok: false, error: "Say what was fixed." });
  for (const run of [
    () => markDone(a, " First fix ", as("sourcing")),
    () => checkAction(a, false, as("qc"), "2026-12-30"),
    () => markDone(a, "Second fix", as("sourcing")),
    () => checkAction(a, true, as("qc")),
  ]) {
    const before = a.history;
    const r = run();
    if (!r.ok) throw new Error(r.error);
    a = CorrectiveActionSchema.parse({ ...a, ...r.patch });
    expect(a.history.slice(0, -1)).toEqual(before);
  }
  expect(a).toMatchObject({ status: "closed", dueOn: "2026-12-30", fix: "Second fix" });
  expect(a.history.map((h) => h.text)).toEqual([
    "sourcing opened the action.",
    "sourcing marked it done: First fix",
    "qc checked it: not fixed. New due date 2026-12-30.",
    "sourcing marked it done: Second fix",
    "qc checked it and closed the action.",
  ]);
});
