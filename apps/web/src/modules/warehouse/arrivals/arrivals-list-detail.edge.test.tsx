// S4.2.6 edges: the arrivals list chips and the arrival detail (plan S4.2.6 AC "chips Waiting to receive · Documents missing ·
// Received · All", "Receive goods → /buying/receipts/new?po=&arrival=", "receipt.post only"; ADR-035 #7 "missing documents warn").
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ArrivalDetail } from "./arrival-detail";
import { ArrivalsList } from "./arrivals-list";
import { arrivalRepo } from "./data";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

beforeEach(() => {
  localStorage.clear();
  nav.push.mockClear();
  nav.replace.mockClear();
  nav.search = "";
});

const ALL_DOCS = {
  commercialInvoice: true,
  packingList: true,
  transportDocument: true,
  certificateOfOrigin: true,
  billOfEntry: true,
  insurance: true,
  inspectionCertificate: true,
};
const add = (over: Record<string, unknown> = {}) =>
  arrivalRepo.create({
    number: "ARR-000004",
    poId: "po-in-000211",
    arrivedAt: "2026-12-11",
    vehicleNo: "V",
    carrier: "C",
    lrAwbNo: "L",
    cartons: 1,
    documents: ALL_DOCS,
    ...over,
  } as never);

const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const numbers = () => bodyRows().map((r) => r.textContent!.match(/ARR-\d+/)?.[0]).filter(Boolean);

const WRITERS: [string, string][] = [
  ["founder", "usr-sujith"],
  ["sourcing", "usr-aditi"],
  ["warehouse", "usr-rajesh"],
];
const READERS: [string, string][] = [
  ["designer", "usr-kabir"],
  ["qc", "usr-meera"],
  ["finance", "usr-farah"],
  ["store", "usr-priya"],
  ["support", "usr-neha"],
  ["auditor", "usr-anil"],
];

describe("list chips", () => {
  it("counts match the seed: 3 waiting, 2 with documents missing, 0 received, 3 in all", async () => {
    renderAs(<ArrivalsList />);
    await screen.findByText("ARR-000001");
    expect(screen.getByRole("radio", { name: "Waiting to receive 3" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Documents missing 2" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Received 0" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "All 3" })).toBeInTheDocument();
  });

  it("no ?show= is All, newest number first", async () => {
    renderAs(<ArrivalsList />);
    await screen.findByText("ARR-000001");
    expect(screen.getByRole("radio", { name: "All 3" })).toBeChecked();
    expect(numbers()).toEqual(["ARR-000003", "ARR-000002", "ARR-000001"]);
  });

  it("?show=missing shows ARR-000003 and ARR-000001 only", async () => {
    nav.search = "show=missing";
    renderAs(<ArrivalsList />);
    await screen.findByText("ARR-000001");
    expect(screen.getByRole("radio", { name: "Documents missing 2" })).toBeChecked();
    expect(numbers()).toEqual(["ARR-000003", "ARR-000001"]);
  });

  it("?show=waiting shows all three seeded arrivals", async () => {
    nav.search = "show=waiting";
    renderAs(<ArrivalsList />);
    await screen.findByText("ARR-000001");
    expect(numbers()).toEqual(["ARR-000003", "ARR-000002", "ARR-000001"]);
  });

  it("?show=received shows the empty-group text, not the no-arrivals empty state", async () => {
    nav.search = "show=received";
    renderAs(<ArrivalsList />);
    expect(await screen.findByText("No arrivals in this group.")).toBeInTheDocument();
    expect(screen.queryByText("No arrivals recorded yet.")).toBeNull();
  });

  it.each(["show=bogus", "show=", "show=ALL", "show=Missing"])("an unknown %s falls back to All", async (q) => {
    nav.search = q;
    renderAs(<ArrivalsList />);
    await screen.findByRole("radio", { name: "All 3" });
    expect(screen.getByRole("radio", { name: "All 3" })).toBeChecked();
    expect(numbers()).toEqual(["ARR-000003", "ARR-000002", "ARR-000001"]);
  });

  it("choosing All clears ?show=, any other chip sets it", async () => {
    nav.search = "show=missing";
    renderAs(<ArrivalsList />);
    await screen.findByText("ARR-000001");
    fireEvent.click(screen.getByRole("radio", { name: /^All/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/warehouse/arrivals");
    fireEvent.click(screen.getByRole("radio", { name: /^Waiting to receive/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/warehouse/arrivals?show=waiting");
    fireEvent.click(screen.getByRole("radio", { name: /^Received/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/warehouse/arrivals?show=received");
  });

  it("an arrival with every document in is not in Documents missing; one with all 7 missing is", async () => {
    await add({ number: "ARR-000004", documents: ALL_DOCS });
    await add({ number: "ARR-000005", documents: Object.fromEntries(Object.keys(ALL_DOCS).map((k) => [k, false])) });
    renderAs(<ArrivalsList />);
    await screen.findByText("ARR-000005");
    expect(screen.getByRole("radio", { name: "Documents missing 3" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "All 5" })).toBeInTheDocument();
    expect(within(bodyRows()[0]).getByText("7 missing")).toBeInTheDocument();
    expect(within(bodyRows()[1]).getByText("Complete")).toBeInTheDocument();
  });

  it("with no arrivals at all it shows the empty state and zero counts", async () => {
    for (const id of ["arr-seed-1", "arr-seed-2", "arr-seed-3"]) await arrivalRepo.remove(id);
    renderAs(<ArrivalsList />);
    expect(await screen.findByText("No arrivals recorded yet.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "All 0" })).toBeInTheDocument();
  });

  it("a row opens its record view with the id encoded", async () => {
    renderAs(<ArrivalsList />);
    fireEvent.click(await screen.findByText("ARR-000002"));
    expect(nav.push).toHaveBeenCalledWith("/warehouse/arrivals/view?id=arr-seed-2");
  });

  it("an arrival whose order is gone shows an em dash for the order", async () => {
    await add({ poId: "po-gone" });
    renderAs(<ArrivalsList />);
    await screen.findByText("ARR-000004");
    expect(within(bodyRows()[0]).getByText("—")).toBeInTheDocument();
  });
});

describe("list by role", () => {
  it.each(WRITERS)("%s sees Record an arrival", async (_r, id) => {
    renderAs(<ArrivalsList />, id);
    await screen.findByText("ARR-000001");
    expect(screen.getByRole("link", { name: /Record an arrival/ })).toHaveAttribute("href", "/warehouse/arrivals/new");
  });

  it.each(READERS)("%s reads the list without Record an arrival", async (_r, id) => {
    renderAs(<ArrivalsList />, id);
    await screen.findByText("ARR-000001");
    expect(screen.getByRole("radio", { name: "All 3" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Record an arrival/ })).toBeNull();
  });
});

describe("detail", () => {
  it("lists exactly the missing documents of ARR-000001 in the fixed order", async () => {
    renderAs(<ArrivalDetail id="arr-seed-1" />);
    await screen.findByText("ARR-000001");
    const items = within(screen.getByRole("status")).getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Certificate of origin", "Inspection certificate"]);
  });

  it("ARR-000003 warns about the insurance certificate only", async () => {
    renderAs(<ArrivalDetail id="arr-seed-3" />);
    await screen.findByText("ARR-000003");
    expect(within(screen.getByRole("status")).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Insurance certificate"]);
  });

  it("no warning when nothing is missing (ARR-000002), even for a writer", async () => {
    renderAs(<ArrivalDetail id="arr-seed-2" />, "usr-rajesh");
    await screen.findByText("ARR-000002");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText("Documents missing")).toBeNull();
    expect(screen.getByRole("link", { name: "Receive goods" })).toHaveAttribute("href", "/buying/receipts/new?po=po-in-000213&arrival=arr-seed-2");
  });

  it("all 7 missing lists all 7", async () => {
    const a = await add({ documents: Object.fromEntries(Object.keys(ALL_DOCS).map((k) => [k, false])) });
    renderAs(<ArrivalDetail id={a.id} />);
    await screen.findByText("ARR-000004");
    expect(within(screen.getByRole("status")).getAllByRole("listitem")).toHaveLength(7);
  });

  it("the Receive goods href URL-encodes the order and arrival ids", async () => {
    const a = await add({ poId: "po a&b=c/d?e#f" });
    renderAs(<ArrivalDetail id={a.id} />);
    await screen.findByText("ARR-000004");
    const href = screen.getByRole("link", { name: "Receive goods" }).getAttribute("href")!;
    expect(href).toBe(`/buying/receipts/new?po=${encodeURIComponent("po a&b=c/d?e#f")}&arrival=${encodeURIComponent(a.id)}`);
    const q = new URL(href, "http://x").searchParams;
    expect(q.get("po")).toBe("po a&b=c/d?e#f");
    expect(q.get("arrival")).toBe(a.id);
    expect([...q.keys()]).toEqual(["po", "arrival"]);
  });

  it("shows the order number, the optional fields and the note", async () => {
    renderAs(<ArrivalDetail id="arr-seed-2" />);
    await screen.findByText("ARR-000002");
    expect(screen.getByText("For order PO-IN-000213")).toBeInTheDocument();
    expect(screen.getByText("BE-2026-4410")).toBeInTheDocument();
    expect(screen.getByText("Two cartons wet at the corner.")).toBeInTheDocument();
    expect(screen.getByText("TN39 BK 1190")).toBeInTheDocument();
    expect(screen.getByText("Gati")).toBeInTheDocument();
  });

  it("an arrival with no bill of entry, no note and a missing order still renders", async () => {
    const a = await add({ poId: "po-gone" });
    renderAs(<ArrivalDetail id={a.id} />);
    await screen.findByText("ARR-000004");
    expect(screen.queryByText(/For order/)).toBeNull();
    expect(screen.queryByText("Note")).toBeNull();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);
  });

  it.each(["nope", "", " ", "arr-seed-1 ", "ARR-000001", "arr-seed-4"])("unknown id %j shows not-found with a way back", async (id) => {
    renderAs(<ArrivalDetail id={id} />);
    expect(await screen.findByText("We could not find this arrival.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to arrivals" })).toHaveAttribute("href", "/warehouse/arrivals");
    expect(screen.queryByRole("link", { name: "Receive goods" })).toBeNull();
  });
});

describe("detail by role", () => {
  it.each(WRITERS)("%s sees Receive goods while not received", async (_r, id) => {
    renderAs(<ArrivalDetail id="arr-seed-1" />, id);
    await screen.findByText("ARR-000001");
    expect(screen.getByRole("link", { name: "Receive goods" })).toBeInTheDocument();
  });

  it.each(READERS)("%s reads the detail and the warning, without Receive goods", async (_r, id) => {
    renderAs(<ArrivalDetail id="arr-seed-1" />, id);
    await screen.findByText("ARR-000001");
    expect(screen.getByRole("status")).toHaveTextContent("Certificate of origin");
    expect(screen.queryByRole("link", { name: "Receive goods" })).toBeNull();
  });
});
