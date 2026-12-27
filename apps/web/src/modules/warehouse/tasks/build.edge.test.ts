import type { UserRole } from "@enzi/domain";
import { describe, expect, it } from "vitest";
import { buildTasks, type Task, type TaskData } from "./build";

/* S4.3.5 edge cases: per-source gates, place, exclusions, ordering, purity, display. */

const W = "loc-bhiwandi";
const BANDRA = "loc-store-bandra";
const KHAN = "loc-store-khan";

const mv = (o: Record<string, unknown>) => ({ id: "m", at: "2026-12-01T00:00:00.000Z", ownerId: "co-in", kind: "receipt", by: "t", createdAt: "", updatedAt: "", ...o }) as never;
const empty = (): TaskData => ({ warehouseId: W, arrivals: [], receipts: [], ledger: [], transfers: [], batches: [], shipments: [], manifests: [], returns: [], counts: [] });
const withData = (o: Partial<TaskData>): TaskData => ({ ...empty(), ...o });
const as = (role: UserRole, extra: { status?: "active" | "inactive"; locationId?: string } = {}) => ({ role, ...extra });
const ids = (d: TaskData, user: ReturnType<typeof as>) => buildTasks(d, user).map((t) => t.id);
const task = (d: TaskData, id: string, user = as("founder")) => buildTasks(d, user).find((t) => t.id === id);

/** One of every source, all at the warehouse except one transfer to Bandra and one count/return at Bandra. */
const full = (): TaskData => ({
  warehouseId: W,
  arrivals: [{ id: "a1", number: "ARR-0001" }],
  receipts: [],
  ledger: [
    mv({ skuId: "s1", locationId: W, state: "awaiting-inspection", qty: 4 }),
    mv({ skuId: "s2", locationId: W, state: "ready", qty: 3 }),
    mv({ skuId: "s3", locationId: BANDRA, state: "awaiting-inspection", qty: 2 }),
  ],
  transfers: [
    { id: "t1", number: "TR-000001", status: "dispatched", toLocationId: BANDRA },
    { id: "t2", number: "TR-000002", status: "dispatched", toLocationId: W },
  ],
  batches: [
    { id: "b1", number: "TB-000001", status: "open", dispatchDay: "Tue", transferIds: ["x"] },
    { id: "b2", number: "TB-000002", status: "picked", dispatchDay: "Fri", transferIds: ["y"] },
  ],
  shipments: [{ id: "s1", status: "pick" }, { id: "s2", status: "picked" }, { id: "s3", status: "packed" }],
  manifests: [{ id: "m1", status: "open", shipmentIds: [] }],
  returns: [
    { id: "r1", status: "received", locationId: W },
    { id: "r2", status: "received", locationId: BANDRA },
  ],
  counts: [
    { id: "c1", status: "counting", locationId: W, dueDate: "2026-12-20" },
    { id: "c2", status: "counting", locationId: BANDRA, dueDate: "2026-12-15" },
  ],
});

const WAREHOUSE_ONLY = ["arrivals", "putaway", "batch-pick-b1", "batch-dispatch-b2", "online-pick", "online-pack", "unmanifested", "manifests"];

describe("buildTasks: arrivals to receive (receipt.post)", () => {
  it("zero, one and many arrivals", () => {
    expect(task(empty(), "arrivals")).toBeUndefined();
    expect(task(withData({ arrivals: [{ id: "a1", number: "ARR-1" }] }), "arrivals")?.count).toBe(1);
    expect(task(withData({ arrivals: [1, 2, 3].map((i) => ({ id: `a${i}`, number: `ARR-${i}` })) }), "arrivals")?.count).toBe(3);
  });
  it("a fully received arrival drops out; a draft receipt or a receipt for another arrival does not clear it", () => {
    const d = withData({
      arrivals: [{ id: "a1", number: "ARR-1" }, { id: "a2", number: "ARR-2" }, { id: "a3", number: "ARR-3" }],
      receipts: [{ arrivalId: "a1", status: "posted" }, { arrivalId: "a2", status: "draft" }, { status: "posted" }],
    });
    expect(task(d, "arrivals")).toMatchObject({ count: 2, href: "/warehouse/arrivals", group: "Receiving", unit: "arrivals" });
    expect(task(withData({ arrivals: [{ id: "a1", number: "A" }], receipts: [{ arrivalId: "a1", status: "posted" }] }), "arrivals")).toBeUndefined();
  });
});

describe("buildTasks: awaiting inspection (stock.release)", () => {
  it("sums whole pieces in that state only, with no float residue", () => {
    const d = withData({
      ledger: [
        mv({ skuId: "s1", locationId: W, state: "awaiting-inspection", qty: 7 }),
        mv({ skuId: "s1", locationId: W, state: "awaiting-inspection", qty: -3 }),
        mv({ skuId: "s2", locationId: W, state: "awaiting-inspection", qty: 1 }),
        mv({ skuId: "s3", locationId: W, state: "awaiting-inspection", qty: 1 }),
        mv({ skuId: "s4", locationId: W, state: "held", qty: 9 }),
        mv({ skuId: "s5", locationId: W, state: "ready", binId: "A-01", qty: 9 }),
      ],
    });
    const qc = task(d, "qc");
    expect(qc).toMatchObject({ count: 6, unit: "pieces", href: "/stock/inspection" });
    expect(Number.isInteger(qc!.count)).toBe(true);
  });
  it("a negative row does not eat another SKU's pieces; nothing left means no task", () => {
    const d = withData({
      ledger: [
        mv({ skuId: "s1", locationId: W, state: "awaiting-inspection", qty: -2 }),
        mv({ skuId: "s2", locationId: W, state: "awaiting-inspection", qty: 5 }),
      ],
    });
    expect(task(d, "qc")?.count).toBe(5);
    expect(task(withData({ ledger: [mv({ skuId: "s1", locationId: W, state: "awaiting-inspection", qty: 2 }), mv({ skuId: "s1", locationId: W, state: "awaiting-inspection", qty: -2 })] }), "qc")).toBeUndefined();
  });
});

describe("buildTasks: put away (stock.move)", () => {
  it("counts no-bin pieces at the warehouse only, never binned or awaiting-inspection pieces", () => {
    const d = withData({
      ledger: [
        mv({ skuId: "s1", locationId: W, state: "ready", qty: 2 }),
        mv({ skuId: "s2", locationId: W, state: "held", qty: 1 }),
        mv({ skuId: "s3", locationId: W, state: "ready", binId: "A-01", qty: 50 }),
        mv({ skuId: "s4", locationId: W, state: "awaiting-inspection", qty: 50 }),
        mv({ skuId: "s5", locationId: BANDRA, state: "ready", qty: 50 }),
      ],
    });
    expect(task(d, "putaway")).toMatchObject({ count: 3, href: "/warehouse/putaway" });
  });
  it("no warehouse known means no put-away task", () => {
    expect(task(withData({ warehouseId: undefined, ledger: [mv({ skuId: "s1", locationId: W, state: "ready", qty: 2 })] }), "putaway")).toBeUndefined();
  });
});

describe("buildTasks: transfer batches (transfer.dispatch)", () => {
  it("one task per open batch, one Pack and dispatch task per picked batch, none for a dispatched batch", () => {
    const d = withData({
      batches: [
        { id: "b1", number: "TB-000001", status: "open", dispatchDay: "Tue", transferIds: ["t1", "t2", "t3"] },
        { id: "b2", number: "TB-000002", status: "open", dispatchDay: "Fri", transferIds: ["t4"] },
        { id: "b3", number: "TB-000003", status: "picked", dispatchDay: "Fri", transferIds: ["t5", "t6"] },
        { id: "b4", number: "TB-000004", status: "dispatched", dispatchDay: "Tue", transferIds: ["t7"] },
      ],
    });
    const tasks = buildTasks(d, as("warehouse"));
    expect(tasks.map((t) => [t.id, t.count])).toEqual([
      ["batch-pick-b1", 3],
      ["batch-pick-b2", 1],
      ["batch-dispatch-b3", 2],
    ]);
    expect(tasks.find((t) => t.id === "batch-dispatch-b3")).toMatchObject({ title: "Pack and dispatch TB-000003", due: "Dispatch Fri", group: "Dispatch" });
    expect(tasks.some((t) => t.id.endsWith("b4"))).toBe(false);
  });
  it("URL-encodes the batch id in the link", () => {
    const d = withData({ batches: [{ id: "b 1&x=y/z", number: "TB-9", status: "open", dispatchDay: "Tue", transferIds: ["t"] }] });
    expect(buildTasks(d, as("founder"))[0]!.href).toBe("/warehouse/transfer-batches/view?id=b%201%26x%3Dy%2Fz");
  });
});

describe("buildTasks: online orders and manifests (order.fulfil)", () => {
  it("pick and pack both link to the order picks screen; shipped and later shipments are not work", () => {
    const d = withData({
      shipments: [
        { id: "s1", status: "pick" },
        { id: "s2", status: "pick" },
        { id: "s3", status: "picked" },
        { id: "s4", status: "shipped" },
        { id: "s5", status: "delivered" },
        { id: "s6", status: "out-for-delivery" },
      ],
    });
    const tasks = buildTasks(d, as("warehouse"));
    expect(tasks.map((t) => [t.id, t.count, t.href])).toEqual([
      ["online-pick", 2, "/warehouse/order-picks"],
      ["online-pack", 1, "/warehouse/order-picks"],
    ]);
  });
  it("packed shipments on an open manifest are not 'not on a manifest'; a closed manifest is not open work", () => {
    const d = withData({
      shipments: [{ id: "s1", status: "packed" }, { id: "s2", status: "packed" }, { id: "s3", status: "packed" }, { id: "s9", status: "shipped" }],
      manifests: [
        { id: "m1", status: "open", shipmentIds: ["s1"] },
        { id: "m2", status: "open", shipmentIds: [] },
        { id: "m3", status: "closed", shipmentIds: ["s9"] },
      ],
    });
    expect(task(d, "unmanifested")).toMatchObject({ count: 2, href: "/warehouse/manifests" });
    expect(task(d, "manifests")).toMatchObject({ count: 2, href: "/warehouse/manifests" });
    expect(task(withData({ manifests: [{ id: "m3", status: "closed", shipmentIds: [] }] }), "manifests")).toBeUndefined();
  });
});

describe("buildTasks: customer returns (salesReturn.inspect)", () => {
  it("only received returns wait for inspection", () => {
    const d = withData({
      returns: (["requested", "approved", "declined", "in-transit", "received", "received", "inspected", "refunded"] as const).map((status, i) => ({ id: `r${i}`, status, locationId: W })),
    });
    expect(task(d, "returns")).toMatchObject({ count: 2, href: "/selling/customer-returns", group: "Counts and returns" });
  });
});

describe("buildTasks: counts in progress (canCountAt)", () => {
  it("only counting counts; planned, submitted, review, approved and cancelled are not in progress", () => {
    const d = withData({
      counts: (["planned", "submitted", "review", "recount-requested", "approved", "cancelled"] as const).map((status, i) => ({ id: `c${i}`, status, locationId: W, dueDate: "2026-12-01" })),
    });
    expect(task(d, "counts")).toBeUndefined();
  });
  it("due is the earliest counting count, ignoring an earlier non-counting one", () => {
    const d = withData({
      counts: [
        { id: "c1", status: "counting", locationId: W, dueDate: "2026-12-20" },
        { id: "c2", status: "counting", locationId: W, dueDate: "2026-12-09" },
        { id: "c3", status: "counting", locationId: W, dueDate: "2026-12-31" },
        { id: "c4", status: "planned", locationId: W, dueDate: "2026-11-01" },
      ],
    });
    expect(task(d, "counts")).toMatchObject({ count: 3, due: "Due 2026-12-09", href: "/stock/counts" });
  });
  it("a due date is the local calendar day as stored, not shifted to UTC (00:30 IST on the due day)", () => {
    // 2026-12-12T00:30+05:30 is 2026-12-11 in UTC; the stored local due day must come through unchanged.
    const d = withData({ counts: [{ id: "c1", status: "counting", locationId: W, dueDate: "2026-12-12" }] });
    expect(task(d, "counts")?.due).toBe("Due 2026-12-12");
  });
});

describe("buildTasks: transfers to receive (transfer.receive)", () => {
  it("only dispatched transfers; requested, picked, received and closed are not", () => {
    const d = withData({
      transfers: (["requested", "picked", "dispatched", "dispatched", "received", "received-short", "closed", "cancelled"] as const).map((status, i) => ({ id: `t${i}`, number: `TR-${i}`, status, toLocationId: BANDRA })),
    });
    expect(task(d, "receive")).toMatchObject({ count: 2, href: "/stock/transfers", unit: "transfers" });
  });
});

describe("buildTasks: roles", () => {
  const all = ["arrivals", "qc", "putaway", "batch-pick-b1", "batch-dispatch-b2", "online-pick", "online-pack", "unmanifested", "manifests", "returns", "counts", "receive"];
  const expected: Record<UserRole, string[]> = {
    founder: all,
    sourcing: ["arrivals"],
    designer: [],
    qc: ["qc"],
    finance: [],
    warehouse: all.filter((id) => id !== "qc"),
    support: [],
    hr: [],
    auditor: [],
    store: [], // set per place below
  };
  for (const role of Object.keys(expected) as UserRole[]) {
    if (role === "store") continue;
    it(`${role} gets exactly ${expected[role].length ? expected[role].join(", ") : "nothing"}`, () => {
      expect(ids(full(), as(role)).sort()).toEqual([...expected[role]].sort());
    });
  }
  it("an inactive user gets nothing, whatever the role", () => {
    for (const role of Object.keys(expected) as UserRole[]) expect(ids(full(), as(role, { status: "inactive" }))).toEqual([]);
  });
});

describe("buildTasks: place", () => {
  it("a store user sees only their own store's transfers, returns and counts", () => {
    const tasks = buildTasks(full(), as("store", { locationId: BANDRA }));
    expect(tasks.map((t) => [t.id, t.count]).sort()).toEqual([
      ["counts", 1],
      ["receive", 1],
      ["returns", 1],
    ]);
    expect(tasks.find((t) => t.id === "counts")?.due).toBe("Due 2026-12-15");
  });
  it("a store user at another store sees nothing from Bandra or the warehouse", () => {
    expect(ids(full(), as("store", { locationId: KHAN }))).toEqual([]);
  });
  it("a store user never gets warehouse-only work, even with no place set", () => {
    for (const locationId of [BANDRA, undefined]) {
      const got = ids(full(), as("store", locationId ? { locationId } : {}));
      for (const id of WAREHOUSE_ONLY) expect(got, `store@${locationId} got ${id}`).not.toContain(id);
    }
  });
  it("a store user with no place gets no other store's transfers, returns or counts", () => {
    const got = ids(full(), as("store"));
    expect(got).toEqual([]);
  });
  it("a warehouse user with their own place gets only work at that place (no store counts, returns, transfers or inspection)", () => {
    const tasks = buildTasks(full(), as("warehouse", { locationId: W }));
    expect(tasks.find((t) => t.id === "counts")).toMatchObject({ count: 1, due: "Due 2026-12-20" });
    expect(tasks.find((t) => t.id === "returns")?.count).toBe(1);
    expect(tasks.find((t) => t.id === "receive")?.count).toBe(1);
  });
  it("a founder tied to a store sees inspection stock at that store only", () => {
    const tasks = buildTasks(full(), as("founder", { locationId: BANDRA }));
    expect(tasks.find((t) => t.id === "qc")?.count).toBe(2);
    for (const id of WAREHOUSE_ONLY) expect(tasks.map((t) => t.id)).not.toContain(id);
  });
});

describe("buildTasks: ordering, purity, display", () => {
  const GROUP_ORDER: Task["group"][] = ["Receiving", "Picking", "Dispatch", "Counts and returns"];
  const groupsOf = (tasks: Task[]) => [...new Set(tasks.map((t) => t.group))];

  it("is deterministic: the same input gives the same output", () => {
    expect(buildTasks(full(), as("founder"))).toEqual(buildTasks(full(), as("founder")));
  });
  it("groups appear in one fixed order whatever work exists (Receiving before Counts and returns)", () => {
    for (const user of [as("founder"), as("warehouse"), as("store", { locationId: BANDRA })]) {
      const groups = groupsOf(buildTasks(full(), user));
      expect(groups).toEqual(GROUP_ORDER.filter((g) => groups.includes(g)));
    }
  });
  it("never mutates its inputs", () => {
    const d = full();
    d.counts = [{ id: "c1", status: "counting", locationId: W, dueDate: "2026-12-20" }, { id: "c2", status: "counting", locationId: W, dueDate: "2026-12-01" }];
    const before = JSON.stringify(d);
    const freeze = <T>(o: T): T => {
      if (o && typeof o === "object") {
        for (const v of Object.values(o)) freeze(v);
        Object.freeze(o);
      }
      return o;
    };
    const user = freeze(as("founder"));
    expect(() => buildTasks(freeze(d), user)).not.toThrow();
    expect(JSON.stringify(d)).toBe(before);
  });
  it("no task carries 'undefined' or 'NaN' and every count is a positive whole number", () => {
    for (const role of ["founder", "warehouse", "qc", "sourcing"] as UserRole[]) {
      for (const t of buildTasks(full(), as(role))) {
        expect(`${t.title} ${t.due ?? ""} ${t.href} ${t.count} ${t.unit}`).not.toMatch(/undefined|NaN|null/);
        expect(Number.isInteger(t.count) && t.count > 0).toBe(true);
      }
    }
  });
  it("an empty-transfer batch or a count with no due day makes no broken task", () => {
    const d = withData({
      batches: [{ id: "b1", number: "TB-1", status: "open", dispatchDay: "Tue", transferIds: [] }],
      counts: [{ id: "c1", status: "counting", locationId: W, dueDate: "" }],
    });
    const tasks = buildTasks(d, as("founder"));
    expect(tasks.find((t) => t.id === "batch-pick-b1")).toBeUndefined();
    const c = tasks.find((t) => t.id === "counts");
    expect(c?.count).toBe(1);
    expect(`${c?.due ?? ""}`).not.toMatch(/undefined|NaN/);
  });
});
