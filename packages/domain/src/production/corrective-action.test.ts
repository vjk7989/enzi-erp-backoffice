import { describe, expect, it } from "vitest";

import type { Ctx } from "../procurement/requisition";
import { changeAction, checkAction, isLate, markDone, openAction, type ActionInput, type CorrectiveAction } from "./corrective-action";

const AT = "2026-12-20T09:00:00.000Z";
const as = (role: string): Ctx => ({ user: { id: `u-${role}`, name: role, role } as Ctx["user"], at: AT });
const users = [
  { id: "u-qc", name: "Meera", role: "qc" as const },
  { id: "u-src", name: "Aditi", role: "sourcing" as const },
  { id: "u-wh", name: "Rajesh", role: "warehouse" as const },
  { id: "u-gone", name: "Gone", role: "qc" as const, status: "inactive" as const },
];
const input: ActionInput = { supplierId: "sup-1", problem: " Skipped stitches ", ownerId: "u-qc", dueOn: "2026-12-20" };
const open = () => {
  const r = openAction(input, as("sourcing"), [{ number: "CA-000002" }], users);
  if (!r.ok) throw new Error(r.error);
  return { ...r.patch, id: "ca-1", createdAt: AT, updatedAt: AT } as CorrectiveAction;
};
const after = (a: CorrectiveAction, r: ReturnType<typeof markDone>) => {
  if (!r.ok) throw new Error(r.error);
  return { ...a, ...r.patch };
};

describe("corrective actions", () => {
  it("opens with the next number, and refuses a past date, a missing problem, an inactive owner and other roles", () => {
    expect(open()).toMatchObject({ number: "CA-000003", status: "open", problem: "Skipped stitches" });
    for (const bad of [{ dueOn: "2026-12-19" }, { dueOn: "2026-02-30" }, { problem: " " }, { supplierId: "" }, { ownerId: "u-gone" }, { ownerId: "u-wh" }]) {
      expect(openAction({ ...input, ...bad }, as("qc"), [], users).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(openAction(input, as("finance"), [], users).ok).toBe(false);
  });

  it("goes open, done, closed, and refuses steps out of order with a sentence", () => {
    const a = open();
    expect(checkAction(a, true, as("qc"))).toEqual({ ok: false, error: "Only an action marked done can be checked." });
    expect(markDone(a, "  ", as("qc")).ok).toBe(false);
    const done = after(a, markDone(a, "Retrained the line", as("sourcing")));
    expect(markDone(done, "again", as("qc"))).toEqual({ ok: false, error: "Only an open action can be marked done." });
    expect(checkAction(done, true, as("sourcing")).ok).toBe(false);
    const closed = after(done, checkAction(done, true, as("qc")));
    expect(closed.status).toBe("closed");
    expect(checkAction(closed, false, as("qc"), "2026-12-30").ok).toBe(false);
  });

  it("goes back to open with a new due date when not fixed", () => {
    const done = after(open(), markDone(open(), "Fixed", as("qc")));
    expect(checkAction(done, false, as("qc")).ok).toBe(false);
    expect(after(done, checkAction(done, false, as("qc"), "2026-12-30"))).toMatchObject({ status: "open", dueOn: "2026-12-30" });
  });

  it("changes the owner or date of an open action, saying from what to what", () => {
    const a = { ...open(), dueOn: "2026-12-01" };
    const to = (ownerId: string, dueOn: string) => changeAction(a, { ownerId, dueOn }, as("sourcing"), users);
    expect(after(a, to("u-src", "2026-12-01")).history.at(-1)!.text).toBe("sourcing changed the owner from Meera to Aditi.");
    expect(after(a, to("u-qc", "2026-12-24")).history.at(-1)!.text).toBe("sourcing changed the due date from 2026-12-01 to 2026-12-24.");
    expect(to("u-qc", "2026-12-01")).toEqual({ ok: false, error: "Nothing was changed." });
    for (const bad of [to("u-qc", "2026-12-19"), to("u-wh", "2026-12-24"), to("u-gone", "2026-12-24")]) expect(bad.ok).toBe(false);
    expect(changeAction(a, { ownerId: "u-src", dueOn: a.dueOn }, as("finance"), users).ok).toBe(false);
    expect(changeAction({ ...a, status: "done" }, { ownerId: "u-src", dueOn: a.dueOn }, as("qc"), users).ok).toBe(false);
  });

  it("is late from the day after the due date, only while open", () => {
    expect(isLate({ status: "open", dueOn: "2026-12-20" }, "2026-12-20")).toBe(false);
    expect(isLate({ status: "open", dueOn: "2026-12-20" }, "2026-12-21")).toBe(true);
    expect(isLate({ status: "done", dueOn: "2026-12-20" }, "2026-12-21")).toBe(false);
  });
});
