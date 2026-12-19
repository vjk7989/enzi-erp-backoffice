import type { StageJob } from "@enzi/domain/production/stages";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { productionOrderRepo } from "../../making/production-orders/data";
import { jobberBillRepo } from "./data";
import { JobberBillsPage } from "./jobber-bills-page";

const job: StageJob = {
  id: "job-1",
  challan: "JWC-000001",
  stage: "embroidery",
  jobberId: "sup-kavya",
  sentOn: "2026-12-09",
  qty: 700,
  rate: 6,
  receipts: [{ on: "2026-12-12", good: 690, rejected: 8, by: "Aditi Rao", at: "2026-12-12T10:00:00.000Z" }],
  by: "Aditi Rao",
  at: "2026-12-09T10:00:00.000Z",
};

async function store() {
  await productionOrderRepo.update("prd-000001", {
    stages: [
      { name: "cut", mode: "in-house" },
      { name: "embroidery", mode: "job-work" },
      { name: "stitch", mode: "in-house" },
    ],
    jobs: [job],
  } as never);
}

const as = (user: string) => {
  localStorage.setItem(SESSION_KEY, user);
  return render(<JobberBillsPage />, { wrapper: AppProviders });
};

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 0));
});
afterEach(() => vi.useRealTimers());

describe("Jobber bills page", () => {
  it("shows both empty states when nothing is back from a jobber", async () => {
    as("usr-farah");
    expect(await screen.findByText("Nothing to bill right now.")).toBeInTheDocument();
    expect(await screen.findByText("No jobber bills yet.")).toBeInTheDocument();
  });

  it("lists a received job, records a bill from it, then approves it", async () => {
    await productionOrderRepo.list({ pageSize: 1 });
    await store();
    as("usr-farah");
    const table = await screen.findByRole("table", { name: "Not billed yet" });
    expect(await within(table).findByText("JWC-000001")).toBeInTheDocument();
    expect(within(table).getByText("₹4,140.00")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Select JWC-000001" }));
    fireEvent.click(screen.getByRole("button", { name: "Record bill" }));
    expect(await screen.findByText("Net ₹4,140.00 · GST 5% ₹207.00 · Total ₹4,347.00")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Jobber's bill number"), { target: { value: "KV/118" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Record bill" }));

    await waitFor(async () => expect((await jobberBillRepo.list({})).items).toHaveLength(1));
    const bill = (await jobberBillRepo.list({})).items[0]!;
    expect(bill).toMatchObject({ number: "JB-000001", status: "recorded", supplierRef: "KV/118", billDate: "2026-12-19" });
    expect(bill.history).toHaveLength(1);
    expect(await screen.findByText("Nothing to bill right now.")).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "Approve JB-000001" }));
    await waitFor(async () => expect((await jobberBillRepo.get(bill.id))?.status).toBe("approved"));
    expect((await jobberBillRepo.get(bill.id))?.history).toHaveLength(2);
  });

  it("refuses Record bill with nothing ticked", async () => {
    await productionOrderRepo.list({ pageSize: 1 });
    await store();
    as("usr-farah");
    await screen.findByText("JWC-000001");
    fireEvent.click(screen.getByRole("button", { name: "Record bill" }));
    expect(await screen.findByText("Tick at least one job to bill.")).toBeInTheDocument();
  });

  it("gives a user without invoice.match no ticks and no Record bill", async () => {
    await productionOrderRepo.list({ pageSize: 1 });
    await store();
    as("usr-anil");
    await screen.findByText("JWC-000001");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Record bill" })).toBeNull();
  });

  it("gives sourcing no Approve button on a recorded bill", async () => {
    await productionOrderRepo.list({ pageSize: 1 });
    await store();
    await jobberBillRepo.create({
      number: "JB-000001",
      supplierId: "sup-kavya",
      companyId: "co-in",
      supplierRef: "KV/1",
      billDate: "2026-12-15",
      taxPct: 5,
      lines: [{ orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 690, rate: 6 }],
      status: "recorded",
      history: [],
    });
    as("usr-aditi");
    expect(await screen.findByText("KV/1")).toBeInTheDocument();
    expect(screen.getByText("Recorded")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve JB-000001" })).toBeNull();
  });
});
