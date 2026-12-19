import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { StageJob } from "@enzi/domain/production/stages";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { productionOrderRepo } from "../production-orders/data";
import { JobWorkChallan } from "./challan";
import { JobWorkPage } from "./job-work-page";

const job = (n: number, over: Partial<StageJob> = {}): StageJob => ({
  id: `job-${n}`,
  challan: `JWC-00000${n}`,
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

async function store(jobs: StageJob[]) {
  await productionOrderRepo.update("prd-000001", {
    stages: [
      { name: "cut", mode: "in-house" },
      { name: "embroidery", mode: "job-work" },
      { name: "stitch", mode: "in-house" },
    ],
    jobs,
  } as never);
}

const as = (ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, "usr-aditi");
  return render(ui, { wrapper: AppProviders });
};

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 0));
});
afterEach(() => vi.useRealTimers());

describe("Job work page", () => {
  it("lists jobs with pieces out, skips closed-short jobs, and counts the days out", async () => {
    await productionOrderRepo.list({ pageSize: 1 }); // seeds the repository
    await store([
      job(1, { receipts: [{ on: "2026-12-12", good: 690, rejected: 8, by: "x", at: "x" }] }),
      job(2, { qty: 490, closed: { lost: 490, reason: "Lost in transit" } }),
    ]);
    as(<JobWorkPage />);
    expect(await screen.findByRole("heading", { name: "Job work" })).toBeInTheDocument();
    expect(screen.getByText("Pieces out with jobbers, by challan.")).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: "Out with jobbers" });
    const row = (await within(table).findByRole("link", { name: "JWC-000001" })).closest("tr")!;
    expect(within(row).getByRole("link", { name: "PRD-000001" })).toBeInTheDocument();
    expect(within(row).getByText("Pace Tee · Ember")).toBeInTheDocument();
    for (const cell of ["700", "698", "2", "10"]) expect(within(row).getByText(cell)).toBeInTheDocument();
    expect(within(table).queryByText("JWC-000002")).toBeNull();
  });

  it("filters by jobber and shows the empty state", async () => {
    await productionOrderRepo.list({ pageSize: 1 });
    await store([job(1), job(2, { jobberId: "sup-lanka", qty: 5 })]);
    as(<JobWorkPage />);
    await screen.findByRole("link", { name: "JWC-000002" });
    fireEvent.click(screen.getByRole("combobox", { name: "Jobber" }));
    fireEvent.click(await screen.findByRole("option", { name: "Lanka Knit Works Colombo" }));
    await waitFor(() => expect(screen.queryByText("JWC-000001")).toBeNull());
    expect(screen.getByText("JWC-000002")).toBeInTheDocument();
  });

  it("says nothing is out when there are no jobs", async () => {
    as(<JobWorkPage />);
    expect(await screen.findByText("Nothing is out with jobbers.")).toBeInTheDocument();
  });
});

describe("Job work challan", () => {
  it("prints the principal, GSTIN, HSN, pieces, value and the purpose line", async () => {
    await productionOrderRepo.list({ pageSize: 1 });
    await store([job(1)]);
    as(<JobWorkChallan orderId="prd-000001" jobId="job-1" />);
    expect(await screen.findByRole("heading", { name: "Delivery challan for job work" })).toBeInTheDocument();
    expect(screen.getByText("Challan JWC-000001 · 9 Dec 2026")).toBeInTheDocument();
    expect(screen.getByText("ENZI India")).toBeInTheDocument();
    expect(screen.getByText("GSTIN 27AAEZD1234A1Z5")).toBeInTheDocument();
    expect(screen.getByText("GSTIN 33AAACK5678D1Z5")).toBeInTheDocument();
    const goods = screen.getByRole("table", { name: "Goods sent" });
    for (const t of ["Pace Tee · Ember, pieces for Embroidery", "6109", "700", "₹5,74,000.00"]) expect(within(goods).getByText(t)).toBeInTheDocument();
    expect(screen.getByText(/Sent for embroidery under job work, to be returned to the principal\. Production PRD-000001, order PO-IN-000224\./)).toBeInTheDocument();
    const print = vi.fn();
    window.print = print;
    fireEvent.click(screen.getByRole("button", { name: "Print" }));
    expect(print).toHaveBeenCalled();
  });

  it("prints Not registered for a jobber with no GSTIN", async () => {
    await productionOrderRepo.list({ pageSize: 1 });
    await store([job(1, { jobberId: "sup-lanka" })]);
    as(<JobWorkChallan orderId="prd-000001" jobId="job-1" />);
    expect(await screen.findByText("Not registered")).toBeInTheDocument();
  });

  it("says when the challan is not found", async () => {
    as(<JobWorkChallan orderId="prd-000001" jobId="job-9" />);
    expect(await screen.findByText("That challan was not found.")).toBeInTheDocument();
  });
});
