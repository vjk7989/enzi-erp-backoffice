// E33.5 edges: the Expected arrivals page on the seed, its place filter, CSV and links, and who can follow those links.
// The pinned day is 15 Dec 2026 unless a test says otherwise. Rows are worked out by hand from the seeded orders, arrivals and shipments:
// PO-IN-000208 and -211 have goods at the gate without a shipment, PO-IN-000213, PO-SG-000003 and -004 are fully on shipments, -224 is not yet in a state to receive.
import type { UserRole } from "@enzi/domain";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";
import users from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { PurchaseOrderDetail } from "@/src/modules/buying/purchase-orders/po-detail";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { incomingRepo } from "@/src/modules/buying/shipments/data";
import { IncomingDetail } from "@/src/modules/buying/shipments/detail";
import { arrivalRepo } from "@/src/modules/warehouse/arrivals/data";
import { AreaGuard } from "@/src/shell/area-guard";

import { ExpectedPage } from "./expected-page";

const nav = vi.hoisted(() => ({ path: "/warehouse/expected", push: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.path,
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
const download = vi.hoisted(() => vi.fn());
vi.mock("@/src/modules/buying/reports/csv", async (orig) => ({ ...(await orig<typeof import("@/src/modules/buying/reports/csv")>()), downloadCsv: download }));

const on = (month: number, day: number) => vi.setSystemTime(new Date(2026, month - 1, day, 10));
const showAt = (path: string, page: ReactNode, role: UserRole = "founder") => {
  cleanup();
  nav.path = path;
  localStorage.setItem(SESSION_KEY, users.find((u) => u.role === role)!.id);
  return render(<AreaGuard>{page}</AreaGuard>, { wrapper: AppProviders });
};
const show = (role?: UserRole) => showAt("/warehouse/expected", <ExpectedPage />, role);
const numbers = () => screen.queryAllByText(/^(ISH|PO)-[A-Z0-9-]*\d+$/).map((e) => e.textContent);
/** A row's cells: number, supplier, place, expected, days late, state, missing papers. */
const cells = async (number: string) => within((await screen.findByText(number)).closest("tr")!).getAllByRole("cell").map((c) => c.textContent);
const loaded = () => screen.findByText(/^\d+ of [1-9]\d* expected arrivals$/);

const ALL_ROWS = [
  "PO-IN-000212", "PO-SG-000001", "PO-IN-000209", "ISH-000001", "PO-IN-000210", "PO-IN-000215", "ISH-000002", "PO-SG-000006",
  "ISH-000003", "PO-IN-000214", "PO-IN-000217", "PO-IN-000216", "PO-IN-000223", "ISH-000004", "PO-IN-000225",
];
const BHIWANDI = ["ISH-000001", "PO-IN-000210", "PO-IN-000217", "PO-IN-000223", "PO-IN-000225"];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  nav.push.mockClear();
  download.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  on(12, 15);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the rows", () => {
  it("lists shipments and unshipped orders, earliest first, and no order that is fully on its way or at the gate (AC 2)", async () => {
    show();
    await loaded();
    expect(numbers()).toEqual(ALL_ROWS);
  });

  it("a shipment and an order read as the seed says", async () => {
    show();
    expect(await cells("ISH-000001")).toEqual(["ISH-000001", "Kavya Apparels Tiruppur", "Bhiwandi warehouse", "10 Dec", "—", "At the gate", "—"]);
    expect(await cells("ISH-000002")).toEqual(["ISH-000002", "Tessitura Valbiella", "Kavya Apparels Tiruppur", "19 Dec", "—", "On the way", "Customs bill of entry, Inspection certificate"]);
    expect(await cells("PO-IN-000212")).toEqual(["PO-IN-000212", "Shree Textiles Surat", "Kavya Apparels Tiruppur", "5 Dec", "10", "Not shipped", "—"]);
  });

  it("due today is not late, the day after is one day late (AC 4)", async () => {
    on(12, 19);
    show();
    expect((await cells("ISH-000002"))[4]).toBe("—");
    on(12, 20);
    show();
    expect((await cells("ISH-000002"))[4]).toBe("1");
  });

  it("a lost shipment leaves the list and its order comes back as not shipped (R11)", async () => {
    await incomingRepo.update("ish-seed-4", { status: "lost" });
    show();
    expect(await cells("PO-SG-000004")).toEqual(["PO-SG-000004", "Fios do Douro", "Saigon Stitch Co", "31 Dec", "—", "Not shipped", "—"]);
    expect(numbers()).not.toContain("ISH-000004");
  });

  it("an order only partly on its way shows beside its shipment", async () => {
    await incomingRepo.update("ish-seed-3", { status: "cancelled" });
    show();
    await loaded();
    expect(numbers()).toEqual(expect.arrayContaining(["PO-SG-000003", "ISH-000002"]));
    expect(numbers()).not.toContain("ISH-000003");
  });

  it("a late shipment is at the gate, no longer late, once its arrival is recorded (AC 1)", async () => {
    on(12, 24);
    show();
    expect((await cells("ISH-000002")).slice(4, 6)).toEqual(["5", "On the way"]);
    const { id, createdAt, updatedAt, ...seeded } = (await arrivalRepo.get("arr-seed-2"))!;
    void [id, createdAt, updatedAt];
    await arrivalRepo.create({ ...seeded, number: "ARR-000099", poId: "po-sg-000003", shipmentId: "ish-seed-2", arrivedAt: "2026-12-24" });
    show();
    expect((await cells("ISH-000002")).slice(4, 6)).toEqual(["—", "At the gate"]);
  });
});

describe("filter, CSV and failures", () => {
  it("the place filter offers each place once and narrows the rows and the file", async () => {
    show();
    await loaded();
    const chips = within(screen.getByLabelText("Delivery place"));
    expect(chips.getAllByRole("radio").map((c) => c.textContent)).toEqual(["All places", "Bhiwandi warehouse", "Kavya Apparels Tiruppur", "Lanka Knit Works Colombo", "Saigon Stitch Co"]);
    fireEvent.click(chips.getByText("Bhiwandi warehouse"));
    await screen.findByText("5 of 15 expected arrivals");
    expect(numbers()).toEqual(BHIWANDI);
    fireEvent.click(screen.getByRole("button", { name: "Download as CSV" }));
    expect(download).toHaveBeenCalledTimes(1);
    const [file, text] = download.mock.calls[0] as [string, string];
    const lines = text.split("\r\n");
    expect(file).toBe("expected-arrivals.csv");
    expect(lines[0]).toBe("Number,Supplier,Deliver to,Expected,Days late,State,Missing papers");
    expect(lines[1]).toBe("ISH-000001,Kavya Apparels Tiruppur,Bhiwandi warehouse,2026-12-10,0,At the gate,");
    expect(lines.slice(1).map((l) => l.split(",")[0])).toEqual(BHIWANDI);
  });

  it("several missing papers stay in one CSV cell", async () => {
    show();
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Download as CSV" }));
    expect(download.mock.calls[0]![1]).toContain('ISH-000002,Tessitura Valbiella,Kavya Apparels Tiruppur,2026-12-19,0,On the way,"Customs bill of entry, Inspection certificate"');
  });

  it("nothing expected: says so and offers no file", async () => {
    localStorage.setItem("enzi:v1:incoming-shipments", "[]");
    localStorage.setItem("enzi:v2:purchase-orders", "[]");
    show();
    expect(await screen.findByText("Nothing is expected.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download as CSV" })).toBeNull();
  });

  it("receipts that cannot be read give an error, never a list without them; trying again loads it", async () => {
    const broken = vi.spyOn(receiptRepo, "list").mockRejectedValue(new Error("no"));
    show();
    expect(await screen.findByText("The expected arrivals could not be loaded.", {}, { timeout: 15_000 })).toBeInTheDocument();
    expect(numbers()).toEqual([]);
    broken.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: /again|retry/i }));
    await loaded();
    expect(numbers()).toEqual(ALL_ROWS);
  }, 20_000);
});

describe("who sees it, and where the rows lead", () => {
  // Written out from the Warehouse area; the menu itself is checked in src/shell.
  it.each(["founder", "sourcing", "qc", "warehouse", "auditor"] as const)("%s opens the shipment and the order behind the rows", async (role) => {
    show(role);
    fireEvent.click(await screen.findByText("ISH-000002"));
    fireEvent.keyDown(screen.getByText("PO-IN-000212").closest("tr")!, { key: "Enter" });
    expect(nav.push.mock.calls.map(([href]) => href)).toEqual(["/buying/shipments/view?id=ish-seed-2", "/buying/purchase-orders/view?id=po-in-000212"]);

    showAt("/buying/shipments/view", <IncomingDetail id="ish-seed-2" />, role);
    expect((await screen.findAllByText(/ISH-000002/)).length).toBeGreaterThan(0);
    showAt("/buying/purchase-orders/view", <PurchaseOrderDetail id="po-in-000212" />, role);
    expect((await screen.findAllByText(/PO-IN-000212/)).length).toBeGreaterThan(0);
  });

  it.each(["designer", "finance", "store", "support"] as const)("%s is refused the page", async (role) => {
    show(role);
    await waitFor(() => expect(screen.getByText("You don't have access to Warehouse.")).toBeInTheDocument());
    expect(numbers()).toEqual([]);
  });
});
