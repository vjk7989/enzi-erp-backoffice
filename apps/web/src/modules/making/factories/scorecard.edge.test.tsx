// S5.16 edges: factory scorecard screen + weekly supplier report hook. Seeded values match the domain function, nulls as a dash,
// empty stores, 1/3 rounding, row order, every role in Making read-only, the shell guard for the rest, and the report lines.
import { USER_ROLES, type UserRole } from "@enzi/domain";
import { factoryScorecard, type ScorecardRow } from "@enzi/domain/production/scorecard";
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { outboxRepo } from "@/src/data/outbox";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seedUsers from "@/src/data/seed/users.json";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { supplierRepo } from "@/src/modules/buying/suppliers/data";
import { REPORT_REF, ScheduledReports } from "@/src/modules/reports/scheduled-reports";
import { AreaGuard } from "@/src/shell/area-guard";

import Page from "@/app/(console)/making/factories/page";

import { actionRepo } from "../actions/data";
import { inspectionRepo } from "../inspections/data";
import { productionOrderRepo } from "../production-orders/data";
import { FactoryScorecard, fmtPct } from "./scorecard";

vi.mock("next/navigation", () => ({
  usePathname: () => "/making/factories",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Asia/Kolkata";
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});
beforeEach(() => {
  localStorage.clear();
  resetAll();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-13T06:30:00Z") }); // 12:00 IST, 13 Dec
});
afterEach(() => vi.useRealTimers());

const TODAY = "2026-12-13";
const KEYS = { orders: "enzi:v1:production-orders", inspections: "enzi:v1:inspections", pos: "enzi:v2:purchase-orders" };
const ALLOWED: UserRole[] = ["founder", "sourcing", "designer", "qc", "auditor"];
const DENIED: UserRole[] = USER_ROLES.filter((r) => !ALLOWED.includes(r));
const idFor = (role: UserRole) => seedUsers.find((u) => u.role === role)!.id;

// Written from the AC, not read back from the screen: one decimal and a dash for no data.
const pct = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)}%`);

/** The domain rows from whatever the stores hold right now, plus a name lookup. */
const expected = async () => {
  const [suppliers, pos, orders, inspections, actions] = await Promise.all([
    supplierRepo.list({ pageSize: 10_000 }),
    poRepo.list({ pageSize: 10_000 }),
    productionOrderRepo.list({ pageSize: 10_000 }),
    inspectionRepo.list({ pageSize: 10_000 }),
    actionRepo.list({ pageSize: 10_000 }),
  ]);
  const rows = factoryScorecard({
    suppliers: suppliers.items,
    purchaseOrders: pos.items,
    productionOrders: orders.items,
    inspections: inspections.items,
    actions: actions.items,
    today: TODAY,
  });
  const name = (id: string) => suppliers.items.find((s) => s.id === id)!.name;
  return { rows, name };
};
const cellsOf = (r: ScorecardRow, name: (id: string) => string) => [
  name(r.supplierId),
  String(r.orders),
  pct(r.onTimePct),
  pct(r.firstPassPct),
  pct(r.defectRate),
  pct(r.reworkRate),
  pct(r.rejectionPct),
  String(r.avgDaysLate),
  String(r.lateActions),
];

const renderAs = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<FactoryScorecard />, { wrapper: AppProviders });
};
const table = () => screen.findByRole("table", { name: "Factory scorecard" });
/** Body rows as text cells, once the data is in (a link in the first row). */
const bodyRows = async () => {
  const t = await table();
  await within(t).findAllByRole("link");
  return within(t)
    .getAllByRole("row")
    .slice(1)
    .map((tr) => within(tr).getAllByRole("cell").map((c) => c.textContent ?? ""));
};

/** Kavya with three final chains: one passed, two failed (no re-inspection) → first pass 1/3. Lanka keeps none. */
const oneInThree = async () => {
  const seed = (await inspectionRepo.list({ pageSize: 10_000 })).items;
  const passed = seed.find((i) => i.id === "ins-000001")!; // final, passed, prd-000002 (Kavya)
  const failed = seed.find((i) => i.id === "ins-000002")!; // final, failed, rework, prd-000003 (Kavya)
  localStorage.setItem(KEYS.inspections, JSON.stringify([passed, failed, { ...failed, id: "ins-000099", productionOrderId: "prd-000001" }]));
};

describe("table values from the seed (AC 1)", () => {
  it("Kavya and Lanka rows show exactly what factoryScorecard computes from the same seed", async () => {
    const { rows, name } = await expected();
    const ids = rows.map((r) => r.supplierId);
    expect(ids).toEqual(expect.arrayContaining(["sup-kavya", "sup-lanka"]));
    renderAs("usr-sujith");
    expect(await bodyRows()).toEqual(rows.map((r) => cellsOf(r, name)));
  });

  it("the header names every column in order", async () => {
    renderAs("usr-sujith");
    const t = await table();
    const headers = within(t).getAllByRole("columnheader").map((h) => h.textContent?.trim());
    expect(headers).toEqual(["Factory", "Orders", "On time", "First pass", "Defect rate", "Rework rate", "Rejection", "Avg days late", "Late actions"]);
  });

  it("late actions: Kavya shows the open one due yesterday, not those due today or done; Lanka shows 0 (E32.7)", async () => {
    const { name } = await expected();
    const [seed] = (await actionRepo.list({ pageSize: 10_000 })).items;
    const actions = [
      { ...seed!, id: "ca-1", supplierId: "sup-kavya", status: "open", dueOn: "2026-12-12" },
      { ...seed!, id: "ca-2", supplierId: "sup-kavya", status: "open", dueOn: TODAY },
      { ...seed!, id: "ca-3", supplierId: "sup-kavya", status: "done", dueOn: "2026-12-01" },
    ];
    localStorage.setItem("enzi:v1:corrective-actions", JSON.stringify(actions));
    renderAs("usr-sujith");
    const shown = new Map((await bodyRows()).map((c) => [c[0], c.at(-1)]));
    expect([shown.get(name("sup-kavya")), shown.get(name("sup-lanka"))]).toEqual(["1", "0"]);
  });

  it("every percentage cell is one decimal with % or a dash; no NaN/undefined/null/Infinity", async () => {
    renderAs("usr-sujith");
    for (const cells of await bodyRows()) {
      for (const c of cells.slice(2, 7)) expect(c).toMatch(/^(\d+\.\d%|—)$/);
      expect(cells.join(" ")).not.toMatch(/NaN|undefined|null|Infinity/);
    }
  });

  it("the 'How these are worked out' note lists the definitions", async () => {
    renderAs("usr-sujith");
    await table();
    const note = screen.getByRole("heading", { name: "How these are worked out" }).parentElement!;
    for (const word of [/On time/, /First pass/, /Defect rate/, /Rework rate/, /Rejection/, /Average days late/]) {
      expect(within(note).getByText(word)).toBeInTheDocument();
    }
  });
});

describe("nulls, empty stores, rounding (AC 1)", () => {
  it("a factory with orders but no inspections shows a dash for first pass, defect and rework rate", async () => {
    await oneInThree(); // Lanka keeps its order but loses its inspection
    const { rows, name } = await expected();
    const lanka = rows.find((r) => r.supplierId === "sup-lanka")!;
    expect([lanka.firstPassPct, lanka.defectRate, lanka.reworkRate]).toEqual([null, null, null]);
    renderAs("usr-sujith");
    const shown = (await bodyRows()).find((c) => c[0] === name("sup-lanka"))!;
    expect(shown.slice(3, 6)).toEqual(["—", "—", "—"]);
    expect(shown[1]).toBe("1");
  });

  it("first pass 1 of 3 shows 33.3%", async () => {
    await oneInThree();
    const { rows, name } = await expected();
    expect(rows.find((r) => r.supplierId === "sup-kavya")!.firstPassPct).toBe(33.3);
    renderAs("usr-sujith");
    const kavya = (await bodyRows()).find((c) => c[0] === name("sup-kavya"))!;
    expect(kavya[3]).toBe("33.3%");
  });

  it("fmtPct: 33.3 → 33.3%, 100 → 100.0%, 0 → 0.0%, null → dash", () => {
    expect(fmtPct(Math.round((1 / 3) * 1000) / 10)).toBe("33.3%");
    expect(fmtPct(100)).toBe("100.0%");
    expect(fmtPct(0)).toBe("0.0%");
    expect(fmtPct(null)).toBe("—");
  });

  it("empty production orders, inspections and POs: the empty state, no rows, no NaN", async () => {
    for (const k of Object.values(KEYS)) localStorage.setItem(k, "[]");
    renderAs("usr-sujith");
    expect(await screen.findByText("No factory has a production order yet.")).toBeInTheDocument();
    const t = await table();
    expect(within(t).queryAllByRole("link")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/);
  });

  it("orders but no inspections at all: both factories show dashes, no NaN", async () => {
    localStorage.setItem(KEYS.inspections, "[]");
    renderAs("usr-sujith");
    const rows = await bodyRows();
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const c of rows) expect(c.slice(3, 6)).toEqual(["—", "—", "—"]);
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/);
  });
});

describe("row order (AC 1)", () => {
  it("worst first pass first: Kavya at 33.3% comes before Lanka at 100%", async () => {
    await oneInThree();
    const seed = (await inspectionRepo.list({ pageSize: 10_000 })).items;
    // give Lanka its passed final back so both have a first-pass figure
    const lankaPass = { ...seed[0]!, id: "ins-000100", productionOrderId: "prd-000004", status: "passed" as const, outcome: undefined, previousId: undefined, kind: "final" as const };
    localStorage.setItem(KEYS.inspections, JSON.stringify([...seed, lankaPass]));
    const { rows, name } = await expected();
    expect(rows.map((r) => r.supplierId)).toEqual(["sup-kavya", "sup-lanka"]);
    renderAs("usr-sujith");
    expect((await bodyRows()).map((c) => c[0])).toEqual([name("sup-kavya"), name("sup-lanka")]);
  });

  it("nulls last: Lanka with no inspections sorts after Kavya", async () => {
    await oneInThree();
    const { name } = await expected();
    renderAs("usr-sujith");
    expect((await bodyRows()).map((c) => c[0])).toEqual([name("sup-kavya"), name("sup-lanka")]);
  });

  it("both null: by name (Kavya before Lanka)", async () => {
    localStorage.setItem(KEYS.inspections, "[]");
    const { rows, name } = await expected();
    expect(rows.map((r) => r.supplierId)).toEqual(["sup-kavya", "sup-lanka"]);
    renderAs("usr-sujith");
    expect((await bodyRows()).map((c) => c[0])).toEqual([name("sup-kavya"), name("sup-lanka")]);
  });

  it("the screen keeps the domain order for the seed", async () => {
    const { rows, name } = await expected();
    renderAs("usr-sujith");
    expect((await bodyRows()).map((c) => c[0])).toEqual(rows.map((r) => name(r.supplierId)));
  });
});

describe("links (AC 2)", () => {
  it("every factory name links to /making with no query string", async () => {
    renderAs("usr-sujith");
    const t = await table();
    const links = await within(t).findAllByRole("link");
    const { rows } = await expected();
    expect(links).toHaveLength(rows.length);
    for (const l of links) expect(l.getAttribute("href")).toBe("/making");
  });
});

describe("read-only for every role in Making (AC 4)", () => {
  it.each(ALLOWED)("%s sees the table and no action button beyond sort headers and table paging", async (role) => {
    renderAs(idFor(role));
    const t = await table();
    await within(t).findAllByRole("link");
    const thead = t.querySelector("thead")!;
    const paging = /^(Previous|Next)$/;
    for (const b of screen.queryAllByRole("button")) {
      const label = b.textContent?.trim() ?? "";
      expect(thead.contains(b) || paging.test(label), label).toBe(true);
    }
    expect(screen.queryByRole("link", { name: /new|plan|add|edit|delete|record/i })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it.each(ALLOWED)("%s passes the shell guard at /making/factories", async (role) => {
    localStorage.setItem(SESSION_KEY, idFor(role));
    render(
      <AreaGuard>
        <Page />
      </AreaGuard>,
      { wrapper: AppProviders },
    );
    expect(await screen.findByRole("table", { name: "Factory scorecard" })).toBeInTheDocument();
  });

  it.each(DENIED)("%s is blocked by the shell guard and never sees the table", (role) => {
    localStorage.setItem(SESSION_KEY, idFor(role));
    render(
      <AreaGuard>
        <Page />
      </AreaGuard>,
      { wrapper: AppProviders },
    );
    expect(screen.getByText("You don't have access to Making.")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Factory scorecard" })).toBeNull();
  });
});

describe("weekly supplier performance report (AC 3)", () => {
  const runReport = async () => {
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    render(<ScheduledReports />, { wrapper: AppProviders });
    const c = await screen.findByLabelText("Weekly supplier performance");
    await waitFor(() => expect(within(c).getByRole("button", { name: "Run now (demo)" })).toBeEnabled());
    fireEvent.click(within(c).getByRole("button", { name: "Run now (demo)" }));
    await waitFor(async () => expect((await outboxRepo.list({ pageSize: 10_000 })).items.some((r) => r.refType === REPORT_REF && r.refId === "weekly-supplier-performance")).toBe(true));
    const row = (await outboxRepo.list({ pageSize: 10_000 })).items.find((r) => r.refType === REPORT_REF && r.refId === "weekly-supplier-performance")!;
    return row.text.split("\n");
  };
  const qualityLine = /^[^:]+: first pass (\d+\.\d%|—), defect rate (\d+\.\d%|—)$/;

  it("adds one line per factory with the domain's first pass and defect rate, after the existing lines, in scorecard order", async () => {
    const { rows, name } = await expected();
    const lines = await runReport();
    const want = rows.map((r) => `${name(r.supplierId)}: first pass ${pct(r.firstPassPct)}, defect rate ${pct(r.defectRate)}`);
    expect(lines.slice(-want.length)).toEqual(want);
    expect(lines[0]).toMatch(/^Late orders: \d+$/);
    const firstQuality = lines.findIndex((l) => qualityLine.test(l));
    expect(lines.slice(0, firstQuality).every((l) => !qualityLine.test(l))).toBe(true);
    expect(lines.filter((l) => qualityLine.test(l))).toHaveLength(rows.length);
  });

  it("1 in 3 first pass reads 33.3% in the report; a factory without inspections reads dashes", async () => {
    await oneInThree();
    const { name } = await expected();
    const lines = await runReport();
    expect(lines).toContain(`${name("sup-lanka")}: first pass —, defect rate —`);
    expect(lines.find((l) => l.startsWith(`${name("sup-kavya")}: first pass`))).toMatch(/^[^:]+: first pass 33\.3%, defect rate \d+\.\d%$/);
  });

  it("no production orders: no factory lines, the report still renders and is written", async () => {
    localStorage.setItem(KEYS.orders, "[]");
    const lines = await runReport();
    expect(lines[0]).toMatch(/^Late orders: \d+$/);
    expect(lines.some((l) => l.includes("first pass"))).toBe(false);
    expect(lines.join("\n")).not.toMatch(/NaN|undefined|null|Infinity/);
  });

  it("no inspections: every factory line reads dashes, no NaN", async () => {
    localStorage.setItem(KEYS.inspections, "[]");
    const { rows } = await expected();
    const lines = await runReport();
    const quality = lines.filter((l) => l.includes("first pass"));
    expect(quality).toHaveLength(rows.length);
    for (const l of quality) expect(l).toMatch(/: first pass —, defect rate —$/);
    expect(lines.join("\n")).not.toMatch(/NaN|undefined|null|Infinity/);
  });

  it("no production orders and no inspections: the card renders and runs", async () => {
    localStorage.setItem(KEYS.orders, "[]");
    localStorage.setItem(KEYS.inspections, "[]");
    const lines = await runReport();
    expect(lines.length).toBeGreaterThanOrEqual(1);
    expect(lines.some((l) => l.includes("first pass"))).toBe(false);
  });
});
