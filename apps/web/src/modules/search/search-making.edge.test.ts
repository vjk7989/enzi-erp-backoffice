import { USER_ROLES, type Location, type UserRole } from "@enzi/domain";
import type { CorrectiveAction } from "@enzi/domain/production/corrective-action";
import type { Inspection } from "@enzi/domain/production/inspection";
import type { ProductionOrder } from "@enzi/domain/production/order";
import type { TechPack } from "@enzi/domain/production/tech-pack";
import { describe, expect, it } from "vitest";

import locationsSeed from "@/src/data/seed/locations.json";
import actionsSeed from "@/src/data/seed/making/corrective-actions.json";
import inspectionsSeed from "@/src/data/seed/making/inspections.json";
import ordersSeed from "@/src/data/seed/making/production-orders.json";
import packsSeed from "@/src/data/seed/making/tech-packs.json";
import stylesSeed from "@/src/data/seed/stock/styles.json";
import users from "@/src/data/seed/users.json";

import { PER_GROUP, searchAll, type SearchData, type SearchResult } from "./search";

/** Edge cases for S5.18: the box searches tech packs, production orders and inspections. */

const PACKS = packsSeed as unknown as TechPack[];
const ORDERS = ordersSeed as unknown as ProductionOrder[];
const INSPECTIONS = inspectionsSeed as unknown as Inspection[];
const LOCATIONS = locationsSeed as unknown as Location[];

const base = (over: Partial<SearchData> = {}): SearchData => ({
  pos: [],
  suppliers: [],
  materials: [],
  requisitions: [],
  rfqs: [],
  samples: [],
  styles: stylesSeed as unknown as SearchData["styles"],
  locations: LOCATIONS,
  techPacks: PACKS,
  productionOrders: ORDERS,
  inspections: INSPECTIONS,
  ...over,
});

const as = (role: UserRole, status: "active" | "inactive" = "active") => ({ role, status });
const FOUNDER = as("founder");
const group = (out: SearchResult[], g: string) => out.filter((r) => r.group === g);
const labels = (out: SearchResult[], g: string) => group(out, g).map((r) => r.label);
const MAKING_GROUPS = ["Tech packs", "Production orders", "Inspections"];
const ALLOWED: UserRole[] = ["founder", "sourcing", "designer", "qc", "auditor"];
const DENIED: UserRole[] = USER_ROLES.filter((r) => !ALLOWED.includes(r));

describe("AC1 tech packs: found by number, style name or style code", () => {
  it.each(["Pace Tee", "pace tee", "PACE", "pace", "pace-tee", "  pace  "])("%j finds both Pace Tee packs, newest number first", (q) => {
    expect(labels(searchAll(base(), q, FOUNDER), "Tech packs")).toEqual(["TP-000002", "TP-000001"]);
  });

  it.each(["TP-000003", "tp-000003", "tp-0000", "000003"])("%j finds TP-000003 by number (partial, any case)", (q) => {
    expect(labels(searchAll(base(), q, FOUNDER), "Tech packs")).toContain("TP-000003");
  });

  it("the whole result row for a pack: TP label, '<style> v<N> · <Status>' subtitle, making link", () => {
    const [hit] = group(searchAll(base(), "TP-000001", FOUNDER), "Tech packs");
    expect(hit).toEqual({ id: "tp-tp-pace-tee-v1", group: "Tech packs", label: "TP-000001", sub: "Pace Tee v1 · Approved", href: "/making/tech-packs/view?id=tp-pace-tee-v1" });
  });

  it.each([
    ["TP-000002", "Pace Tee v2 · Draft"],
    ["TP-000003", "Flex Jogger v1 · Approved"],
    ["TP-000004", "Shift Hoodie v1 · In review"],
  ])("%s subtitle is %j (status in sentence case, no hyphen)", (num, sub) => {
    expect(group(searchAll(base(), num, FOUNDER), "Tech packs")[0]?.sub).toBe(sub);
  });

  it("a superseded pack reads 'Superseded'", () => {
    const packs = [{ ...PACKS[0]!, status: "superseded" as const }];
    expect(group(searchAll(base({ techPacks: packs }), "TP-000001", FOUNDER), "Tech packs")[0]?.sub).toBe("Pace Tee v1 · Superseded");
  });

  it("a pack whose style is gone still shows without 'undefined'", () => {
    const packs = [{ ...PACKS[0]!, styleId: "sty-missing" }];
    const [hit] = group(searchAll(base({ techPacks: packs }), "TP-000001", FOUNDER), "Tech packs");
    expect(hit?.label).toBe("TP-000001");
    expect(hit?.sub).not.toMatch(/undefined/);
    expect(hit?.sub).toMatch(/v1 · Draft|v1 · Approved/);
  });

  it("a style with more than five packs shows only five, newest numbers first", () => {
    const packs = Array.from({ length: 7 }, (_, i) => ({ ...PACKS[0]!, id: `tp-x${i + 1}`, number: `TP-00010${i + 1}`, version: i + 1 }));
    const got = labels(searchAll(base({ techPacks: packs }), "pace tee", FOUNDER), "Tech packs");
    expect(PER_GROUP).toBe(5);
    expect(got).toEqual(["TP-000107", "TP-000106", "TP-000105", "TP-000104", "TP-000103"]);
  });

  it("exactly five packs: all five shown", () => {
    const packs = Array.from({ length: 5 }, (_, i) => ({ ...PACKS[0]!, id: `tp-x${i + 1}`, number: `TP-00010${i + 1}`, version: i + 1 }));
    expect(labels(searchAll(base({ techPacks: packs }), "pace tee", FOUNDER), "Tech packs")).toHaveLength(5);
  });

  it("does not match on status or version text", () => {
    expect(labels(searchAll(base(), "approved", FOUNDER), "Tech packs")).toEqual([]);
    expect(labels(searchAll(base(), "v2", FOUNDER), "Tech packs")).toEqual([]);
  });
});

describe("AC1 production orders: found by PRD number or style", () => {
  it.each(["PRD-000003", "prd-000003", "prd-0000", "000003"])("%j finds PRD-000003", (q) => {
    expect(labels(searchAll(base(), q, FOUNDER), "Production orders")).toContain("PRD-000003");
  });

  it("'prd-0000' finds all four orders, newest first", () => {
    expect(labels(searchAll(base(), "prd-0000", FOUNDER), "Production orders")).toEqual(["PRD-000004", "PRD-000003", "PRD-000002", "PRD-000001"]);
  });

  it.each(["Flex Jogger", "flex-jogger", "JOGGER"])("style %j finds both Flex Jogger orders", (q) => {
    expect(labels(searchAll(base(), q, FOUNDER), "Production orders")).toEqual(["PRD-000003", "PRD-000002"]);
  });

  it("the whole row for an order: style name and status in words, making link", () => {
    const [hit] = group(searchAll(base(), "PRD-000001", FOUNDER), "Production orders");
    expect(hit).toEqual({ id: "prd-prd-000001", group: "Production orders", label: "PRD-000001", sub: "Pace Tee · In production", href: "/making/production-orders/view?id=prd-000001" });
  });

  it("a closed order reads 'Closed'", () => {
    expect(group(searchAll(base(), "PRD-000004", FOUNDER), "Production orders")[0]?.sub).toBe("Pace Tee · Closed");
  });

  it("more than five orders for one style are capped at five, newest first", () => {
    const orders = Array.from({ length: 6 }, (_, i) => ({ ...ORDERS[0]!, id: `prd-x${i}`, number: `PRD-00020${i}` }));
    expect(labels(searchAll(base({ productionOrders: orders }), "pace", FOUNDER), "Production orders")).toEqual(["PRD-000205", "PRD-000204", "PRD-000203", "PRD-000202", "PRD-000201"]);
  });

  it("an order whose style is gone has no 'undefined' in its subtitle", () => {
    const orders = [{ ...ORDERS[0]!, styleId: "sty-missing" }];
    const [hit] = group(searchAll(base({ productionOrders: orders }), "PRD-000001", FOUNDER), "Production orders");
    expect(hit?.sub).not.toMatch(/undefined/);
  });
});

describe("AC1 a style query shows the style and each making group separately", () => {
  it("'pace tee' lists the Styles row, both tech packs and both production orders", () => {
    const out = searchAll(base(), "pace tee", FOUNDER);
    expect(labels(out, "Styles")).toContain("Pace Tee");
    expect(labels(out, "Tech packs")).toEqual(["TP-000002", "TP-000001"]);
    expect(labels(out, "Production orders")).toEqual(["PRD-000004", "PRD-000001"]);
  });

  it("a style query does not pull in inspections (they match by INS number only)", () => {
    expect(labels(searchAll(base(), "pace tee", FOUNDER), "Inspections")).toEqual([]);
  });
});

describe("AC1 inspections: found by INS number, subtitle kind + place name", () => {
  it.each(["INS-000007", "ins-000007", "ins-0000", "000007"])("%j finds INS-000007", (q) => {
    expect(labels(searchAll(base(), q, FOUNDER), "Inspections")).toContain("INS-000007");
  });

  it("'ins-7' is not a substring of 'INS-000007', so nothing (same rule as every other number)", () => {
    expect(labels(searchAll(base(), "ins-7", FOUNDER), "Inspections")).toEqual([]);
  });

  it("the whole row for INS-000007: 'Mill · Shree Textiles Surat', making link", () => {
    const [hit] = group(searchAll(base(), "INS-000007", FOUNDER), "Inspections");
    expect(hit).toEqual({ id: "ins-ins-000007", group: "Inspections", label: "INS-000007", sub: "Mill · Shree Textiles Surat", href: "/making/inspections/view?id=ins-000007" });
  });

  it("'ins-0000' shows only five of seven, newest first", () => {
    expect(labels(searchAll(base(), "ins-0000", FOUNDER), "Inspections")).toEqual(["INS-000007", "INS-000006", "INS-000005", "INS-000004", "INS-000003"]);
  });

  it("every seeded inspection subtitle is '<Kind> · <place name>' and never a raw loc- id", () => {
    for (const ins of INSPECTIONS) {
      const [hit] = group(searchAll(base(), ins.number, FOUNDER), "Inspections");
      const place = LOCATIONS.find((l) => l.id === ins.locationId)!.name;
      expect(hit?.sub).toBe(`${ins.kind.charAt(0).toUpperCase()}${ins.kind.slice(1)} · ${place}`);
      expect(hit?.sub).not.toMatch(/loc-/);
    }
  });

  it("an inspection at an unknown place still never shows a raw loc- id", () => {
    const inspections = [{ ...INSPECTIONS[6]!, locationId: "loc-gone" }];
    const [hit] = group(searchAll(base({ inspections }), "INS-000007", FOUNDER), "Inspections");
    expect(hit?.label).toBe("INS-000007");
    expect(hit?.sub).not.toMatch(/loc-/);
  });
});

describe("AC2 only making-area roles get the making groups", () => {
  it.each(ALLOWED)("%s sees all three making groups", (role) => {
    const out = searchAll(base(), "pace", as(role));
    expect(group(out, "Tech packs").length).toBeGreaterThan(0);
    expect(group(out, "Production orders").length).toBeGreaterThan(0);
    expect(group(searchAll(base(), "ins-0000", as(role)), "Inspections").length).toBeGreaterThan(0);
  });

  it.each(DENIED)("%s gets no making group", (role) => {
    for (const q of ["pace", "tp-0000", "prd-0000", "ins-0000"]) {
      const out = searchAll(base(), q, as(role));
      expect(out.filter((r) => MAKING_GROUPS.includes(r.group))).toEqual([]);
    }
  });

  it.each(users.map((u) => [u.id, u.role as UserRole] as const))("seeded user %s (%s) follows the making rule", (_id, role) => {
    const out = searchAll(base(), "prd-0000", as(role));
    expect(group(out, "Production orders").length > 0).toBe(ALLOWED.includes(role));
  });

  it("an inactive founder and no user get nothing", () => {
    expect(searchAll(base(), "pace", as("founder", "inactive"))).toEqual([]);
    expect(searchAll(base(), "pace", null)).toEqual([]);
    expect(searchAll(base(), "pace", undefined)).toEqual([]);
  });

  it("a designer (making only) still gets making results though no other area is open", () => {
    const out = searchAll(base(), "TP-000004", as("designer"));
    expect(labels(out, "Tech packs")).toEqual(["TP-000004"]);
  });
});

describe("AC3 empty or whitespace query gives nothing", () => {
  it.each(["", " ", "   ", "\t", "\n "])("%j → []", (q) => {
    expect(searchAll(base(), q, FOUNDER)).toEqual([]);
  });
});

describe("AC4 links go to /making/<kind>/view?id=", () => {
  it("every making result links to its own kind's view with the record id", () => {
    const out = [...searchAll(base(), "pace", FOUNDER), ...searchAll(base(), "ins-0000", FOUNDER)];
    const kinds: Record<string, string> = { "Tech packs": "tech-packs", "Production orders": "production-orders", Inspections: "inspections" };
    const making = out.filter((r) => MAKING_GROUPS.includes(r.group));
    expect(making.length).toBeGreaterThan(0);
    for (const r of making) expect(r.href).toMatch(new RegExp(`^/making/${kinds[r.group]}/view\\?id=[\\w-]+$`));
  });

  it("result ids stay unique across making groups (React keys)", () => {
    const out = searchAll(base(), "0000", FOUNDER);
    expect(new Set(out.map((r) => r.id)).size).toBe(out.length);
  });
});

describe("no making repos → no making groups", () => {
  it("empty arrays give no making group and do not hide other groups", () => {
    const out = searchAll(base({ techPacks: [], productionOrders: [], inspections: [] }), "pace", FOUNDER);
    expect(out.filter((r) => MAKING_GROUPS.includes(r.group))).toEqual([]);
    expect(labels(out, "Styles")).toContain("Pace Tee");
  });

  it("missing (undefined) making data does not throw", () => {
    const d = base();
    delete d.techPacks;
    delete d.productionOrders;
    delete d.inspections;
    expect(() => searchAll(d, "pace", FOUNDER)).not.toThrow();
    expect(searchAll(d, "ins-0000", FOUNDER).filter((r) => MAKING_GROUPS.includes(r.group))).toEqual([]);
  });

  it("missing locations: inspection subtitle has no 'undefined'", () => {
    const d = base();
    delete d.locations;
    const [hit] = group(searchAll(d, "INS-000007", FOUNDER), "Inspections");
    expect(hit?.sub).toMatch(/^Mill · /);
    expect(hit?.sub).not.toMatch(/undefined/);
  });
});

/** Edge cases for E38.12: corrective actions by number. */
describe("E38.12 corrective actions in search", () => {
  const ACTIONS = actionsSeed as unknown as CorrectiveAction[];
  const G = "Corrective actions";
  const find = (q: string, actions = ACTIONS, role: UserRole = "founder") => group(searchAll(base({ actions }), q, as(role)), G);

  it.each(["CA-000002", "ca-000002", "  CA-000002 ", "a-000002", "000002"])("%j finds only CA-000002, linked to its own record", (q) => {
    expect(find(q).map((r) => [r.label, r.href])).toEqual([["CA-000002", "/making/actions/view?id=ca-000002"]]);
  });

  it("matches the number only, and comes right after Inspections", () => {
    expect(find("waistband")).toEqual([]);
    expect(find("CA-000009")).toEqual([]);
    const groups = [...new Set(searchAll(base({ actions: ACTIONS }), "0000", FOUNDER).map((r) => r.group))];
    expect(groups[groups.indexOf("Inspections") + 1]).toBe(G);
  });

  it.each(USER_ROLES.map((r) => [r, ALLOWED.includes(r)] as const))("%s: finds actions = %s", (role, sees) => {
    expect(find("ca-0000", ACTIONS, role)).toHaveLength(sees ? 3 : 0);
  });

  it.each([
    [5, 5],
    [6, 5],
  ])("%i matching actions show %i, newest first", (n, shown) => {
    const many = Array.from({ length: n }, (_, i) => ({ ...ACTIONS[0]!, id: `ca-x${i + 1}`, number: `CA-00010${i + 1}` }));
    const got = find("CA-0001", many).map((r) => r.label);
    expect(got).toHaveLength(shown);
    expect(got[0]).toBe(`CA-00010${n}`);
  });

  it("a short problem is shown whole; one letter over the limit is cut and marked", () => {
    const sub = (problem: string) => find("CA-000001", [{ ...ACTIONS[0]!, problem }])[0]?.sub;
    expect(sub("Broken needle")).toBe("Open · Broken needle");
    expect(sub("x".repeat(60))).toBe(`Open · ${"x".repeat(60)}`);
    expect(sub("x".repeat(61))).toBe(`Open · ${"x".repeat(60)}…`);
    // cut at a space: none is left before the mark
    expect(sub(`${"x".repeat(59)} tail`)).toBe(`Open · ${"x".repeat(59)}…`);
  });
});
