// E32.5 edges: Needs attention for corrective actions, late for the owner and quality, done for quality, then gone (AC 3, 4).
import type { CorrectiveAction } from "@enzi/domain/production/corrective-action";

import { readUsers } from "@/src/data/users";

import { makingItems } from "./making-items";

const AT = "2026-12-01T09:00:00.000Z";
const action = (over: Partial<CorrectiveAction> = {}): CorrectiveAction => ({
  id: "ca-x", createdAt: AT, updatedAt: AT, number: "CA-000009", supplierId: "sup-kavya", problem: "Holes.", ownerId: "usr-aditi", dueOn: "2026-12-20", status: "open", history: [], ...over,
});
const items = (a: CorrectiveAction, today: string, users = readUsers()) =>
  makingItems({ users, actions: [a], supplierName: () => "Kavya" } as unknown as Parameters<typeof makingItems>[0], today);
const who = (a: CorrectiveAction, today: string, users = readUsers()) => items(a, today, users).map((i) => [i.kind, i.ownerId]);

beforeEach(() => localStorage.clear());

describe("corrective actions on Needs attention", () => {
  it("late from the day after: once for the owner and once for quality, and only once when the owner is quality", () => {
    expect(who(action(), "2026-12-20")).toEqual([]);
    expect(who(action(), "2026-12-21")).toEqual([["action-late", "usr-aditi"], ["action-late", "usr-meera"]]);
    expect(who(action({ ownerId: "usr-meera" }), "2026-12-21")).toEqual([["action-late", "usr-meera"]]);
    const all = items(action(), "2026-12-21");
    expect(new Set(all.map((i) => i.id)).size).toBe(2);
    expect(all[0].recordHref).toBe("/making/actions/view?id=ca-x");
  });

  it("done past its due date asks only quality to check, never says late; reopened with a new date or closed it is gone", () => {
    expect(who(action({ status: "done", fix: "Mended" }), "2026-12-25")).toEqual([["action-check", "usr-meera"]]);
    expect(who(action({ fix: "Mended", dueOn: "2026-12-25" }), "2026-12-25")).toEqual([]);
    expect(who(action({ status: "closed", fix: "Mended" }), "2026-12-25")).toEqual([]);
  });

  it("an owner who was switched off gets nothing; quality still does", () => {
    const users = readUsers().map((u) => (u.id === "usr-aditi" ? { ...u, status: "inactive" as const } : u));
    expect(who(action(), "2026-12-21", users)).toEqual([["action-late", "usr-meera"]]);
  });
});
