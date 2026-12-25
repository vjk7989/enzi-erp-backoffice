// E36.1 edges: the stored policies: foreign data, refusals, the audit trail, other tabs and Reset demo data.
import { ROLES } from "@enzi/domain/access";
import { POLICIES, policy, type PolicyKey } from "@enzi/domain/policy";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { AUDIT_KEY, type AuditRow } from "./local-store";
import { POLICIES_KEY, savePolicy } from "./policies";
import { AppProviders, useResetDemoData } from "./providers";
import { ROLE_PERMISSIONS_KEY } from "./role-permissions";
import { SESSION_KEY, useSession } from "./session";
import { notifySessionChange, readUsers } from "./users";

const founder = { role: "founder" } as const;
const DAYS = "selling.returnWindowDays";
const KEYS = Object.keys(POLICIES) as PolicyKey[];
const stamp = "2026-12-24T00:00:00.000Z";
const row = (id: string, value: unknown) => ({ id, value, createdAt: stamp, updatedAt: stamp });
const store = (rows: unknown) => window.localStorage.setItem(POLICIES_KEY, JSON.stringify(rows));
const stored = () => JSON.parse(window.localStorage.getItem(POLICIES_KEY) ?? "null") as { id: string; value: number }[];
const trail = () => (window.localStorage.getItem(AUDIT_KEY) ?? "").split("\n").filter(Boolean).map((l) => JSON.parse(l) as AuditRow);

beforeEach(() => window.localStorage.clear());

function Screen() {
  const { can } = useSession();
  const reset = useResetDemoData();
  return (
    <>
      <p>{`${policy(DAYS)} days, ${can("policy.manage") ? "may" : "may not"} change`}</p>
      <button type="button" onClick={reset}>Reset demo data</button>
    </>
  );
}

describe("reading stored policies", () => {
  it("gives every default on unreadable storage, and the next save repairs it", async () => {
    const huge = JSON.stringify([row(DAYS, 20)]).replace("20,", "1e999,");
    for (const raw of ["", "null", "not json", "[null]", "5", huge, JSON.stringify([row(DAYS, null)]), JSON.stringify([{ id: DAYS, value: 20 }])]) {
      window.localStorage.setItem(POLICIES_KEY, raw);
      for (const key of KEYS) expect(policy(key), `${raw} ${key}`).toBe(POLICIES[key].default);
    }
    expect(await savePolicy(DAYS, 20, founder)).toBeUndefined();
    expect(policy(DAYS)).toBe(20);
  });

  it("ignores foreign keys and values out of range, and keeps the good row beside them", () => {
    store([row("made.up", 7), row("__proto__", 7), row("toString", 7), row("selling.deliveryAttempts", 11), row("selling.shipWithinDays", 1.5), row(DAYS, 20)]);
    for (const key of KEYS) expect(policy(key), key).toBe(key === DAYS ? 20 : POLICIES[key].default);
  });

  it("follows a direct write or another tab at once, and an open screen on the next notice", () => {
    render(<AppProviders><Screen /></AppProviders>);
    expect(screen.getByText("15 days, may change")).toBeInTheDocument();
    store([row(DAYS, 45)]);
    expect(policy(DAYS)).toBe(45);
    act(() => notifySessionChange());
    expect(screen.getByText("45 days, may change")).toBeInTheDocument();
  });
});

describe("saving a policy", () => {
  it("shows the new value on an open screen without a reload; Reset demo data brings the default back", async () => {
    render(<AppProviders><Screen /></AppProviders>);
    await act(() => savePolicy(DAYS, 0, founder));
    expect(screen.getByText("0 days, may change")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset demo data" }));
    expect(screen.getByText("15 days, may change")).toBeInTheDocument();
    expect(window.localStorage.getItem(POLICIES_KEY)).toBeNull();
  });

  it("refuses every other role, a switched-off founder and nobody, even with a stored grant, and changes nothing", async () => {
    await savePolicy(DAYS, 20, founder);
    const others = ROLES.map((r) => r.id).filter((r) => r !== "founder");
    window.localStorage.setItem(
      ROLE_PERMISSIONS_KEY,
      JSON.stringify(others.map((role) => ({ role, kind: "action", key: "policy.manage", allowed: true, id: `${role}:action:policy.manage`, createdAt: stamp, updatedAt: stamp }))),
    );
    const before = { ...window.localStorage };
    for (const user of [...others.map((role) => ({ role })), { role: "founder", status: "inactive" } as const, null, undefined]) {
      // 15 is the default, which would remove the row.
      for (const value of [30, 15]) expect(await savePolicy(DAYS, value, user), JSON.stringify(user)).toBe("Only the founder can change policies.");
    }
    expect({ ...window.localStorage }).toEqual(before);
  });

  it("refuses a wrong value from the founder and keeps the stored one and the trail", async () => {
    await savePolicy(DAYS, 20, founder);
    const before = { ...window.localStorage };
    for (const value of [366, -1, 1.5, Number.NaN, Infinity]) expect(await savePolicy(DAYS, value, founder), `${value}`).toBe("Enter a whole number from 0 to 365.");
    expect(await savePolicy("invoice.tolerancePct", 1.005, founder)).toBe("Enter a number with up to 2 decimals from 0 to 10.");
    expect({ ...window.localStorage }).toEqual(before);
  });

  it("removes only the row that is back at its default", async () => {
    await savePolicy(DAYS, 20, founder);
    await savePolicy("invoice.tolerancePct", 0.29, founder);
    await savePolicy(DAYS, 15, founder);
    expect(stored().map((r) => [r.id, r.value])).toEqual([["invoice.tolerancePct", 0.29]]);
    expect(policy("invoice.tolerancePct")).toBe(0.29);
  });

  it("writes one audit line per real change: who, which policy, before and after", async () => {
    const me = readUsers().find((u) => u.role === "founder" && u.status === "active")!;
    window.localStorage.setItem(SESSION_KEY, me.id);
    await savePolicy(DAYS, 15, me); // already the default
    await savePolicy(DAYS, 20, me);
    await savePolicy(DAYS, 20, me); // no change
    await savePolicy(DAYS, 25, me);
    await savePolicy(DAYS, 15, me);
    const lines = trail();
    expect(lines.map((l) => l.action)).toEqual(["create", "update", "remove"]);
    for (const line of lines) expect(line).toMatchObject({ store: "policies", recordId: DAYS, by: me.id });
    expect(lines.map((l) => l.changes.find((c) => c.field === "value"))).toEqual([
      { field: "value", after: 20 },
      { field: "value", before: 20, after: 25 },
      { field: "value", before: 25 },
    ]);
  });

  it("keeps both when two policies are saved at the same time", async () => {
    await Promise.all([savePolicy(DAYS, 20, founder), savePolicy("selling.onlineBuffer", 4, founder)]);
    expect([policy(DAYS), policy("selling.onlineBuffer")]).toEqual([20, 4]);
  });

  it("two quick saves of one policy both finish, and the last one wins", async () => {
    const results = await Promise.allSettled([savePolicy(DAYS, 20, founder), savePolicy(DAYS, 25, founder)]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(policy(DAYS)).toBe(25);
  });
});
