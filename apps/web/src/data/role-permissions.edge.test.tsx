import { applyRight, can, canSee, rightProblem, type Right } from "@enzi/domain/access";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { AUDIT_KEY, resetAll, type AuditRow } from "./local-store";
import { ROLE_PERMISSIONS_KEY, readRights, saveRights } from "./role-permissions";
import { SESSION_KEY, SessionProvider, useSession } from "./session";
import { notifySessionChange, readUsers } from "./users";

const right = (role: Right["role"], kind: Right["kind"], key: string, allowed: boolean): Right => ({ role, kind, key, allowed });
const stamp = "2026-12-24T00:00:00.000Z";
const row = (r: Right) => ({ ...r, id: `${r.role}:${r.kind}:${r.key}`, createdAt: stamp, updatedAt: stamp });
const store = (rows: unknown) => window.localStorage.setItem(ROLE_PERMISSIONS_KEY, JSON.stringify(rows));
const trail = () => (window.localStorage.getItem(AUDIT_KEY) ?? "").split("\n").filter(Boolean).map((l) => JSON.parse(l) as AuditRow);
const change = (c: Right) => saveRights(applyRight(readRights(), c));

beforeEach(() => window.localStorage.clear());

function Raise() {
  const { user, can: may } = useSession();
  return <p>{`${user.role} ${may("po.raise") ? "may" : "may not"} raise`}</p>;
}

describe("stored rights, edges", () => {
  it("changes an open screen for the signed-in person at once, and back again on a demo reset", async () => {
    const buyer = readUsers().find((u) => u.role === "sourcing" && u.status === "active")!;
    window.localStorage.setItem(SESSION_KEY, buyer.id);
    render(<SessionProvider><Raise /></SessionProvider>);
    expect(screen.getByText("sourcing may raise")).toBeTruthy();
    await act(() => change(right("sourcing", "action", "po.raise", false)));
    expect(screen.getByText("sourcing may not raise")).toBeTruthy();
    act(() => {
      resetAll();
      window.localStorage.setItem(SESSION_KEY, buyer.id);
      notifySessionChange();
    });
    expect(screen.getByText("sourcing may raise")).toBeTruthy();
    expect(window.localStorage.getItem(ROLE_PERMISSIONS_KEY)).toBeNull();
    expect(readRights()).toEqual([]);
  });

  it("saves an area and its actions together, one audit row each, with who did it", async () => {
    window.localStorage.setItem(SESSION_KEY, "u-test");
    await change(right("warehouse", "area", "buying", false));
    const ids = ["warehouse:area:buying", "warehouse:action:receipt.post", "warehouse:action:return.raise", "warehouse:action:requisition.raise"].sort();
    expect(trail().map((r) => r.recordId).sort()).toEqual(ids);
    for (const r of trail()) expect(r).toMatchObject({ store: "role-permissions", action: "create", by: "u-test" });
    expect(canSee({ role: "warehouse" }, "buying")).toBe(false);
    expect(can({ role: "warehouse" }, "receipt.post")).toBe(false);
  });

  it("removes only the row that is back at its default, and audits the removal", async () => {
    await change(right("sourcing", "action", "stock.adjust", false));
    await change(right("finance", "action", "po.raise", true));
    await change(right("sourcing", "action", "stock.adjust", true));
    expect(readRights().map((r) => `${r.role} ${r.key}`)).toEqual(["finance po.raise"]);
    expect(trail().at(-1)).toMatchObject({ recordId: "sourcing:action:stock.adjust", action: "remove" });
  });

  it("writes and audits nothing when the same rights are saved again", async () => {
    await change(right("finance", "action", "po.raise", true));
    const before = window.localStorage.getItem(ROLE_PERMISSIONS_KEY);
    await saveRights(readRights());
    expect(window.localStorage.getItem(ROLE_PERMISSIONS_KEY)).toBe(before);
    expect(trail()).toHaveLength(1);
  });

  it("reads unreadable data as the defaults, and the next save repairs it", async () => {
    const good = row(right("sourcing", "action", "po.raise", false));
    for (const raw of ["", "null", "[null]", "not json", JSON.stringify([good, { ...good, allowed: "no" }]), JSON.stringify([{ ...good, role: "ghost" }])]) {
      window.localStorage.setItem(ROLE_PERMISSIONS_KEY, raw);
      expect(readRights(), raw).toEqual([]);
      expect(can({ role: "sourcing" }, "po.raise"), raw).toBe(true);
    }
    await change(right("finance", "action", "po.raise", true));
    expect(readRights()).toHaveLength(1);
    expect(can({ role: "finance" }, "po.raise")).toBe(true);
  });

  it("ignores hand-edited rows for fixed rights, so the founder still manages users", () => {
    store([
      row(right("founder", "action", "users.manage", false)),
      row(right("founder", "area", "settings", false)),
      row(right("finance", "action", "users.manage", true)),
      row(right("auditor", "action", "money.post", true)),
      row(right("qc", "area", "today", false)),
      row(right("finance", "action", "made.up", true)),
    ]);
    expect(readRights()).toHaveLength(6);
    expect(can({ role: "founder" }, "users.manage")).toBe(true);
    expect(canSee({ role: "founder" }, "settings")).toBe(true);
    expect(can({ role: "finance" }, "users.manage")).toBe(false);
    expect(can({ role: "auditor" }, "money.post")).toBe(false);
    expect(canSee({ role: "qc" }, "today")).toBe(true);
    expect(can({ role: "finance" }, "made.up")).toBe(false);
  });

  it("checks a change against the stored rights, not only the defaults", async () => {
    await change(right("sourcing", "action", "inspection.reinspect", true));
    await change(right("qc", "action", "inspection.reinspect", false));
    expect(rightProblem(readRights(), right("sourcing", "action", "inspection.reinspect", false), [])).toContain("only role");
  });
});
