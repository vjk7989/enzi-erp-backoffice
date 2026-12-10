import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAll } from "@/src/data/local-store";
import pos from "@/src/data/seed/buying/purchase-orders.json";
import returns from "@/src/data/seed/buying/returns.json";

import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { returnRepo } from "../returns/data";
import { ReportsPage } from "./reports-page";

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const origCreate = URL.createObjectURL;
const origRevoke = URL.revokeObjectURL;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  resetAll();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  URL.createObjectURL = origCreate;
  URL.revokeObjectURL = origRevoke;
});

function spyDownload() {
  const create = vi.fn((_b: Blob) => "blob:x");
  URL.createObjectURL = create as never;
  URL.revokeObjectURL = vi.fn();
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return { names, text: async (i = 0) => create.mock.calls[i][0].text() };
}

const open = async (report: "PO tracking" | "Returns register") => {
  renderAs(<ReportsPage />);
  await screen.findByRole("heading", { name: "Purchase orders by status" });
  fireEvent.click(screen.getByRole("radio", { name: report }));
  await screen.findByRole("heading", { name: report });
};
const rowOf = async (text: RegExp) => screen.findByRole("row", { name: text });
const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);
const setRange = (from: string, to: string) => {
  fireEvent.change(screen.getByLabelText("From"), { target: { value: from } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: to } });
};

describe("edge: PO tracking on the page", () => {
  it("a partly received late line shows ordered, received, cancelled 0, pending and Late", async () => {
    await open("PO tracking");
    const row = await rowOf(/PO-IN-000212/);
    const c = cells(row);
    expect(c.slice(3, 7)).toEqual(["1200", "1080", "0", "120"]);
    expect(c.at(-1)).toBe("Late");
  });

  it("a fully received line has pending 0 and no Late", async () => {
    await open("PO tracking");
    const c = cells(await rowOf(/PO-IN-000204/));
    expect(c[6]).toBe("0");
    expect(c.at(-1)).toBe("");
  });

  it("drafts and cancelled orders are not listed", async () => {
    await open("PO tracking");
    await rowOf(/PO-IN-000212/);
    for (const n of pos.filter((p) => p.status === "draft" || p.status === "cancelled").map((p) => p.number)) {
      expect(screen.queryByRole("row", { name: new RegExp(n) })).toBeNull();
    }
  });

  it("an empty period shows the empty text and no CSV button", async () => {
    await open("PO tracking");
    setRange("2020-01-01", "2020-12-31");
    expect(await screen.findByText("Nothing matches this period and company.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download as CSV" })).toBeNull();
  });

  it("CSV: header, raw ISO due date, plain numbers, and escaped text", async () => {
    const seed = pos.find((p) => p.id === "po-in-000212")!;
    const { id: _id, ...rest } = seed;
    await poRepo.create({ ...(rest as object), number: 'PO,"Q"', status: "sent" } as never);
    const dl = spyDownload();
    await open("PO tracking");
    await rowOf(/PO-IN-000212/);
    fireEvent.click(screen.getByRole("button", { name: "Download as CSV" }));
    expect(dl.names).toEqual(["tracking-2026-01-01-to-2026-12-31.csv"]);
    const lines = (await dl.text()).split("\r\n");
    expect(lines[0]).toBe("Order,Supplier,Material,Ordered,Received,Cancelled,Pending,Due,Late");
    expect(lines.find((l) => l.startsWith("PO-IN-000212,"))).toMatch(/,1200,1080,0,120,2026-12-05,Late$/);
    expect(lines.some((l) => l.startsWith('"PO,""Q""",'))).toBe(true);
  });
});

describe("edge: returns register on the page", () => {
  it("lists every seed type, with its label", async () => {
    await open("Returns register");
    await rowOf(/DN-000001/);
    for (const label of ["Debit note", "Credit note request", "Goods return"]) {
      expect(screen.getAllByRole("cell", { name: label }).length).toBeGreaterThan(0);
    }
  });

  it("shows each status by its label, as the returns screens do (Raised / Acknowledged / Settled)", async () => {
    await open("Returns register");
    expect(cells(await rowOf(/DN-000001/))).toContain("Raised");
    expect(cells(await rowOf(/CNR-000001/))).toContain("Acknowledged");
    expect(cells(await rowOf(/CNR-000002/))).toContain("Settled");
  });

  it("age is counted at local midnight: 1 day at 23:55 the day after, 2 days five minutes past the next midnight", async () => {
    const raised = returns.find((r) => r.number === "DN-000002")!.raisedOn; // 2026-12-08
    expect(raised).toBe("2026-12-08");
    vi.setSystemTime(new Date(2026, 11, 9, 23, 55));
    await open("Returns register");
    expect(cells(await rowOf(/DN-000002/)).at(-1)).toBe("1");
  });

  it("age just after local midnight", async () => {
    vi.setSystemTime(new Date(2026, 11, 10, 0, 5));
    await open("Returns register");
    expect(cells(await rowOf(/DN-000002/)).at(-1)).toBe("2");
  });

  it("an empty period shows the empty text and no CSV button", async () => {
    await open("Returns register");
    setRange("2020-01-01", "2020-12-31");
    expect(await screen.findByText("Nothing matches this period and company.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download as CSV" })).toBeNull();
  });

  it("with no return notes at all, the register is empty", async () => {
    for (const r of (await returnRepo.list({ pageSize: 500 })).items) await returnRepo.remove(r.id);
    expect((await returnRepo.list({ pageSize: 500 })).total).toBe(0);
    await open("Returns register");
    expect(await screen.findByText("Nothing matches this period and company.")).toBeInTheDocument();
  });

  it("CSV: header, amount in rupees as a plain number, and formula-like / quoted numbers escaped", async () => {
    const seed = returns.find((r) => r.id === "ret-dn-1")!;
    const { id: _id, ...rest } = seed;
    await returnRepo.create({ ...(rest as object), number: '=DN,"7"', raisedOn: "2026-12-09" } as never);
    const dl = spyDownload();
    await open("Returns register");
    await rowOf(/DN-000001/);
    fireEvent.click(screen.getByRole("button", { name: "Download as CSV" }));
    expect(dl.names).toEqual(["returns-2026-01-01-to-2026-12-31.csv"]);
    const lines = (await dl.text()).split("\r\n");
    expect(lines[0]).toBe("Note,Type,Supplier,Order,Amount,Status,Age in days");
    // 600 m × 310 + 5 % tax = 195,300
    expect(lines.find((l) => l.startsWith("DN-000001,"))).toMatch(/^DN-000001,Debit note,[^,]+,PO-IN-000208,195300,[^,]+,5$/);
    expect(lines.find((l) => l.startsWith('"\'=DN,""7""",'))).toMatch(/,1$/);
  });
});

describe("edge: the reports chips", () => {
  it("PO tracking and Returns register are the last two chips", async () => {
    renderAs(<ReportsPage />);
    await screen.findByRole("heading", { name: "Purchase orders by status" });
    const names = within(screen.getByRole("radiogroup", { name: "Report" }))
      .getAllByRole("radio")
      .map((r) => r.textContent);
    expect(names.slice(-2)).toEqual(["PO tracking", "Returns register"]);
    await waitFor(() => expect(names).toHaveLength(8));
  });
});
