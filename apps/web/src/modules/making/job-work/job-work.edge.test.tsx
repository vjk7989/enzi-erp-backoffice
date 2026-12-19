// E18.4 edges: the Making › Job work page and the job-work challan print (epic e17-e18 §2.4 R20, §4.3, §4.4, §6 E18.4 AC 1-4).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { StageJob } from "@enzi/domain/production/stages";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { poRepo } from "../../buying/purchase-orders/data";
import { productionOrderRepo } from "../production-orders/data";
import { JobWorkChallan, JobWorkChallanRoute } from "./challan";
import { JobWorkPage } from "./job-work-page";

const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/making/job-work",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => nav.params,
}));

const KAVYA = "Kavya Apparels Tiruppur";
const LANKA = "Lanka Knit Works Colombo";
const STAGES = [
  { name: "cut", mode: "in-house" },
  { name: "embroidery", mode: "job-work" },
  { name: "stitch", mode: "in-house" },
];

const job = (n: number, over: Partial<StageJob> = {}): StageJob => ({
  id: `job-${n}`,
  challan: `JWC-${String(n).padStart(6, "0")}`,
  stage: "embroidery",
  jobberId: "sup-kavya",
  sentOn: "2026-12-09",
  qty: 700,
  rate: 6,
  receipts: [],
  by: "Aditi Rao",
  at: "2026-12-09T10:00:00.000Z",
  ...over,
});
const got = (on: string, good: number, rejected = 0) => ({ on, good, rejected, by: "Aditi Rao", at: `${on}T10:00:00.000Z` });

/** prd-000001 = Pace Tee · Ember on PO-IN-000224; prd-000002 = Flex Jogger · Charcoal on PO-IN-000223. */
async function store(orderId: string, jobs: StageJob[]) {
  await productionOrderRepo.list({ pageSize: 1 }); // seeds the repository
  await productionOrderRepo.update(orderId, { stages: STAGES, jobs } as never);
}

const as = (ui: React.ReactElement, user = "usr-aditi") => {
  localStorage.setItem(SESSION_KEY, user);
  return render(ui, { wrapper: AppProviders });
};
const table = () => screen.findByRole("table", { name: "Out with jobbers" });
const rowOf = async (challan: string) => (await screen.findByRole("link", { name: challan })).closest("tr")!;
const cells = (tr: HTMLElement) => within(tr).getAllByRole("cell").map((c) => c.textContent);
const challans = (t: HTMLElement) => within(t).queryAllByRole("link", { name: /^JWC-/ }).map((a) => a.textContent);

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
  nav.params = new URLSearchParams();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 0));
});
afterEach(() => vi.useRealTimers());

describe("Job work page: which jobs are listed (AC 1, 4)", () => {
  it("a job fully received (good + rejected = sent) is not listed; a partly received one shows Sent, Back and its remaining Out", async () => {
    await store("prd-000001", [job(1, { receipts: [got("2026-12-12", 690, 10)] }), job(2, { qty: 500, receipts: [got("2026-12-12", 300, 20)] })]);
    as(<JobWorkPage />);
    const t = await table();
    const tr = await rowOf("JWC-000002");
    // Sent, Back, Out, Days out are the last four columns.
    expect(cells(tr).slice(-4)).toEqual(["500", "320", "180", "10"]);
    expect(challans(t)).toEqual(["JWC-000002"]);
  });

  it("a closed-short job is not listed even when it has receipts", async () => {
    await store("prd-000001", [job(1, { receipts: [got("2026-12-12", 600)], closed: { lost: 100, reason: "Lost in transit" } }), job(2)]);
    as(<JobWorkPage />);
    const t = await table();
    await rowOf("JWC-000002");
    expect(challans(t)).toEqual(["JWC-000002"]);
  });

  it("every job closed or received gives the empty state", async () => {
    await store("prd-000001", [job(1, { receipts: [got("2026-12-12", 700)] }), job(2, { closed: { lost: 700, reason: "Lost" } })]);
    as(<JobWorkPage />);
    expect(await screen.findByText("Nothing is out with jobbers.")).toBeInTheDocument();
  });

  it("lists jobs from two orders and two jobbers, sorted by challan, with each row's order, style and jobber", async () => {
    await store("prd-000001", [job(3), job(1, { jobberId: "sup-lanka", qty: 40 })]);
    await store("prd-000002", [job(4, { qty: 1500 }), job(2, { jobberId: "sup-lanka", qty: 60 })]);
    as(<JobWorkPage />);
    const t = await table();
    await rowOf("JWC-000004");
    expect(challans(t)).toEqual(["JWC-000001", "JWC-000002", "JWC-000003", "JWC-000004"]);
    const r2 = await rowOf("JWC-000002");
    expect(within(r2).getByRole("link", { name: "PRD-000002" })).toBeInTheDocument();
    expect(within(r2).getByText("Flex Jogger · Charcoal")).toBeInTheDocument();
    expect(within(r2).getByText(LANKA)).toBeInTheDocument();
    const r3 = await rowOf("JWC-000003");
    expect(within(r3).getByRole("link", { name: "PRD-000001" })).toBeInTheDocument();
    expect(within(r3).getByText("Pace Tee · Ember")).toBeInTheDocument();
    expect(within(r3).getByText(KAVYA)).toBeInTheDocument();
  });
});

describe("Job work page: the jobber filter (AC 1)", () => {
  it("offers Every jobber plus each jobber once, narrows across both orders, and Every jobber brings all rows back", async () => {
    await store("prd-000001", [job(1), job(2, { jobberId: "sup-lanka", qty: 40 })]);
    await store("prd-000002", [job(3), job(4, { jobberId: "sup-lanka", qty: 60 })]);
    as(<JobWorkPage />);
    const t = await table();
    await rowOf("JWC-000004");
    const box = screen.getByRole("combobox", { name: "Jobber" });
    expect(box).toHaveAttribute("id", "jw-jobber");
    expect(box).toHaveTextContent("Every jobber");

    fireEvent.click(box);
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(names).toHaveLength(3);
    expect(names[0]).toBe("Every jobber");
    expect([...names.slice(1)].sort()).toEqual([KAVYA, LANKA]);

    fireEvent.click(screen.getByRole("option", { name: KAVYA }));
    await waitFor(() => expect(challans(t)).toEqual(["JWC-000001", "JWC-000003"]));

    fireEvent.click(screen.getByRole("combobox", { name: "Jobber" }));
    fireEvent.click(await screen.findByRole("option", { name: LANKA }));
    await waitFor(() => expect(challans(t)).toEqual(["JWC-000002", "JWC-000004"]));

    fireEvent.click(screen.getByRole("combobox", { name: "Jobber" }));
    fireEvent.click(await screen.findByRole("option", { name: "Every jobber" }));
    await waitFor(() => expect(challans(t)).toEqual(["JWC-000001", "JWC-000002", "JWC-000003", "JWC-000004"]));
  });

  it("with no jobs the Select holds only Every jobber", async () => {
    as(<JobWorkPage />);
    await screen.findByText("Nothing is out with jobbers.");
    fireEvent.click(screen.getByRole("combobox", { name: "Jobber" }));
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Every jobber"]);
  });
});

describe("Job work page: Days out uses the local day (AC 4)", () => {
  const daysOut = async (sentOn: string) => {
    await store("prd-000001", [job(1, { sentOn })]);
    as(<JobWorkPage />);
    return cells(await rowOf("JWC-000001")).at(-1);
  };

  it("is 0 on the day it was sent", async () => {
    expect(await daysOut("2026-12-19")).toBe("0");
  });

  it("counts across a month boundary (28 Nov → 19 Dec = 21)", async () => {
    expect(await daysOut("2026-11-28")).toBe("21");
  });

  it("just after local midnight (00:30 IST, still the 19th in UTC) a job sent today is 0, not -1", async () => {
    vi.setSystemTime(new Date(2026, 11, 20, 0, 30, 0));
    expect(await daysOut("2026-12-20")).toBe("0");
  });

  it("just after local midnight on the 1st, a job sent on the last day of the month is 1", async () => {
    vi.setSystemTime(new Date(2026, 11, 1, 0, 30, 0));
    expect(await daysOut("2026-11-30")).toBe("1");
  });
});

describe("Job work page: links and read-only (§4.3)", () => {
  it("the Challan link opens the print view, the Order link opens the order's detail page", async () => {
    await store("prd-000002", [job(7, { id: "job-x/7" })]);
    as(<JobWorkPage />);
    const tr = await rowOf("JWC-000007");
    expect(within(tr).getByRole("link", { name: "JWC-000007" })).toHaveAttribute("href", "/making/job-work/challan?order=prd-000002&job=job-x%2F7");
    expect(within(tr).getByRole("link", { name: "PRD-000002" })).toHaveAttribute("href", "/making/production-orders/view?id=prd-000002");
  });

  it("an auditor (reader) sees the jobs, with no action in any row and no Receive, Send or Close button", async () => {
    await store("prd-000001", [job(1)]);
    as(<JobWorkPage />, "usr-anil");
    const t = await table();
    const tr = await rowOf("JWC-000001");
    expect(within(tr).queryAllByRole("button")).toHaveLength(0);
    expect(within(t).queryAllByRole("textbox")).toHaveLength(0);
    expect(within(t).queryAllByRole("spinbutton")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /receive|send|close|new|edit|delete/i })).toBeNull();
  });
});

describe("Job work challan (AC 2, §2.4 R20, §4.4)", () => {
  it("prints the maker's address, and the jobber's address with Not registered when the jobber has no GSTIN", async () => {
    await store("prd-000001", [job(1, { jobberId: "sup-lanka" })]);
    as(<JobWorkChallan orderId="prd-000001" jobId="job-1" />);
    expect(await screen.findByText("Not registered")).toBeInTheDocument();
    expect(screen.getByText(LANKA)).toBeInTheDocument();
    expect(screen.getByText("5 Export Processing Zone, Colombo, Sri Lanka")).toBeInTheDocument();
    expect(screen.getByText(KAVYA)).toBeInTheDocument(); // the maker (PO supplier)
    expect(screen.getByText("27 Avinashi Road, Tiruppur, Tamil Nadu, 641603, India")).toBeInTheDocument();
    expect(screen.queryByText(/^GSTIN 33/)).toBeNull();
    expect(screen.getByText("GSTIN 27AAEZD1234A1Z5")).toBeInTheDocument();
  });

  it("a PO delivered to a place with no GST registration prints no principal GSTIN line", async () => {
    await poRepo.list({ pageSize: 1 });
    await poRepo.update("po-in-000224", { deliverToId: "loc-sg" } as never);
    await store("prd-000001", [job(1)]);
    as(<JobWorkChallan orderId="prd-000001" jobId="job-1" />);
    expect(await screen.findByRole("heading", { name: "Delivery challan for job work" })).toBeInTheDocument();
    expect(screen.getByText("ENZI India")).toBeInTheDocument();
    expect(screen.queryByText(/^GSTIN \d{2}AAEZD/)).toBeNull();
    expect(screen.getByText("GSTIN 33AAACK5678D1Z5")).toBeInTheDocument(); // the jobber's line stays
  });

  it("the principal GSTIN follows the Deliver-to place's registration (Khan Market → Delhi)", async () => {
    await poRepo.list({ pageSize: 1 });
    await poRepo.update("po-in-000224", { deliverToId: "loc-store-khan" } as never);
    await store("prd-000001", [job(1)]);
    as(<JobWorkChallan orderId="prd-000001" jobId="job-1" />);
    expect(await screen.findByText("GSTIN 07AAEZD1234A1Z6")).toBeInTheDocument();
    expect(screen.queryByText("GSTIN 27AAEZD1234A1Z5")).toBeNull();
  });

  it("the value is pieces sent × style cost in en-IN grouping, even when part has come back", async () => {
    await store("prd-000002", [job(5, { qty: 1500, sentOn: "2026-01-01", receipts: [got("2026-01-10", 1200, 50)] })]);
    as(<JobWorkChallan orderId="prd-000002" jobId="job-5" />);
    expect(await screen.findByText("Challan JWC-000005 · 1 Jan 2026")).toBeInTheDocument();
    const goods = screen.getByRole("table", { name: "Goods sent" });
    for (const t of ["Flex Jogger · Charcoal, pieces for Embroidery", "6103", "1500", "₹16,80,000.00"]) expect(within(goods).getByText(t)).toBeInTheDocument();
    expect(within(goods).queryByText("250")).toBeNull(); // pieces out, not printed
    expect(screen.getByText(/Production PRD-000002, order PO-IN-000223\./)).toBeInTheDocument();
  });

  it("a closed-short job's challan still prints (a historical document)", async () => {
    await store("prd-000001", [job(1, { receipts: [got("2026-12-12", 690, 8)], closed: { lost: 2, reason: "Lost in transit" } })]);
    as(<JobWorkChallan orderId="prd-000001" jobId="job-1" />);
    expect(await screen.findByText("Challan JWC-000001 · 9 Dec 2026")).toBeInTheDocument();
    const goods = screen.getByRole("table", { name: "Goods sent" });
    expect(within(goods).getByText("700")).toBeInTheDocument();
    expect(within(goods).getByText("₹5,74,000.00")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print" })).toBeInTheDocument();
    expect(screen.queryByText("That challan was not found.")).toBeNull();
  });
});

describe("Job work challan: not found (AC 3)", () => {
  it.each([
    ["an unknown order", "prd-999999", "job-1"],
    ["an unknown job", "prd-000001", "job-9"],
    ["a job that belongs to another order", "prd-000002", "job-1"],
  ])("%s gives the not-found sentence and a way back", async (_, orderId, jobId) => {
    await store("prd-000001", [job(1)]);
    as(<JobWorkChallan orderId={orderId} jobId={jobId} />);
    expect(await screen.findByText("That challan was not found.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to job work" })).toHaveAttribute("href", "/making/job-work");
    expect(screen.queryByRole("button", { name: "Print" })).toBeNull();
  });

  it.each([
    ["no params", ""],
    ["only the order", "order=prd-000001"],
    ["only the job", "job=job-1"],
    ["blank values", "order=%20&job=%20"],
  ])("the route with %s gives the not-found sentence", async (_, qs) => {
    await store("prd-000001", [job(1)]);
    nav.params = new URLSearchParams(qs);
    as(<JobWorkChallanRoute />);
    expect(await screen.findByText("That challan was not found.")).toBeInTheDocument();
  });

  it("the route with both params (encoded) prints the challan", async () => {
    await store("prd-000001", [job(1, { id: "job-x/1" })]);
    nav.params = new URLSearchParams("order=prd-000001&job=job-x%2F1");
    as(<JobWorkChallanRoute />);
    expect(await screen.findByText("Challan JWC-000001 · 9 Dec 2026")).toBeInTheDocument();
  });
});
