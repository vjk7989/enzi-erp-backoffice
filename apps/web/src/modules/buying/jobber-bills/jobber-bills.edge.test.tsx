import type { StageJob } from "@enzi/domain/production/stages";
import type { JobberBill } from "@enzi/domain/procurement/jobber-bill";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { productionOrderRepo } from "../../making/production-orders/data";
import { jobberBillRepo } from "./data";
import { JobberBillsPage } from "./jobber-bills-page";

// E18.5 edge cases (docs/bmad/epics/e17-e18-production-jobwork.md §2.5 R21-R24, §4.5, §6 E18.5 AC1, AC3, AC4).
// prd-000001 sits on PO-IN-000224 (co-in); prd-000004 on PO-SG-000011 (co-sg).

const STAGES = [
  { name: "cut", mode: "in-house" },
  { name: "embroidery", mode: "job-work" },
  { name: "stitch", mode: "in-house" },
];

const job = (id: string, challan: string, jobberId: string, good: number, rejected = 0, rate = 6, qty = 700): StageJob => ({
  id,
  challan,
  stage: "embroidery",
  jobberId,
  sentOn: "2026-12-09",
  qty,
  rate,
  receipts: good + rejected > 0 ? [{ on: "2026-12-12", good, rejected, by: "Aditi Rao", at: "2026-12-12T10:00:00.000Z" }] : [],
  by: "Aditi Rao",
  at: "2026-12-09T10:00:00.000Z",
});

async function store(orderId: string, jobs: StageJob[]) {
  await productionOrderRepo.list({ pageSize: 1 });
  await productionOrderRepo.update(orderId, { stages: STAGES, jobs } as never);
}

const bill = (over: Partial<Omit<JobberBill, "id" | "createdAt" | "updatedAt">> = {}) =>
  jobberBillRepo.create({
    number: "JB-000001",
    supplierId: "sup-kavya",
    companyId: "co-in",
    supplierRef: "KV/118",
    billDate: "2026-12-15",
    taxPct: 5,
    lines: [{ orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 400, rate: 6 }],
    status: "recorded",
    history: [],
    ...over,
  });

const bills = async () => (await jobberBillRepo.list({ pageSize: 100 })).items;

const as = (user: string) => {
  localStorage.setItem(SESSION_KEY, user);
  return render(<JobberBillsPage />, { wrapper: AppProviders });
};

const notBilled = () => screen.findByRole("table", { name: "Not billed yet" });
const rowOf = (table: HTMLElement, challan: string) => within(table).getByText(challan).closest("tr")!;

async function tickAndOpen(...challans: string[]) {
  const table = await notBilled();
  for (const c of challans) {
    await within(table).findByText(c);
    fireEvent.click(screen.getByRole("checkbox", { name: `Select ${c}` }));
  }
  fireEvent.click(screen.getByRole("button", { name: "Record bill" }));
  return screen.findByRole("dialog");
}

function fill(dialog: HTMLElement, ref: string, date?: string) {
  fireEvent.change(within(dialog).getByLabelText("Jobber's bill number"), { target: { value: ref } });
  if (date !== undefined) fireEvent.change(within(dialog).getByLabelText("Bill date"), { target: { value: date } });
}
const recordIn = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Record bill" }));

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 0));
});
afterEach(() => vi.useRealTimers());

describe("R21 what is billable", () => {
  it("lists only good pieces received: a job with only rejects and a job with nothing back are left out", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690, 8), job("job-2", "JWC-000002", "sup-kavya", 0, 5), job("job-3", "JWC-000003", "sup-kavya", 0)]);
    as("usr-farah");
    const table = await notBilled();
    await within(table).findByText("JWC-000001");
    const row = rowOf(table, "JWC-000001");
    // Good back is 690 (not 700 sent, not 698 back); Amount 690 × ₹6.
    expect(within(row).getByText("690")).toBeInTheDocument();
    expect(within(row).getByText("₹4,140.00")).toBeInTheDocument();
    expect(within(table).queryByText("JWC-000002")).toBeNull();
    expect(within(table).queryByText("JWC-000003")).toBeNull();
  });

  it("a partly billed job shows only the rest, and recording it bills only the rest", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690, 8)]);
    await bill();
    as("usr-farah");
    const table = await notBilled();
    await within(table).findByText("JWC-000001");
    const row = rowOf(table, "JWC-000001");
    expect(within(row).getByText("290")).toBeInTheDocument();
    expect(within(row).getByText("₹1,740.00")).toBeInTheDocument();

    const dialog = await tickAndOpen("JWC-000001");
    expect(within(dialog).getByText("Net ₹1,740.00 · GST 5% ₹87.00 · Total ₹1,827.00")).toBeInTheDocument();
    fill(dialog, "KV/119");
    recordIn(dialog);
    await waitFor(async () => expect(await bills()).toHaveLength(2));
    const made = (await bills()).find((b) => b.supplierRef === "KV/119")!;
    expect(made).toMatchObject({ number: "JB-000002", lines: [expect.objectContaining({ qty: 290, rate: 6 })] });
    expect(await screen.findByText("Nothing to bill right now.")).toBeInTheDocument();
  });

  it("a job fully on bills is not listed (boundary: billed = good)", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 400)]);
    await bill();
    as("usr-farah");
    expect(await screen.findByText("Nothing to bill right now.")).toBeInTheDocument();
  });
});

describe("R22 refusals show the exact sentence and save nothing", () => {
  it("Record bill with nothing ticked is refused inline, opens no dialog, and a tick clears the sentence", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690)]);
    as("usr-farah");
    await within(await notBilled()).findByText("JWC-000001");
    fireEvent.click(screen.getByRole("button", { name: "Record bill" }));
    expect(await screen.findByText("Tick at least one job to bill.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select JWC-000001" }));
    expect(screen.queryByText("Tick at least one job to bill.")).toBeNull();
    expect(await bills()).toHaveLength(0);
  });

  it("jobs of two jobbers: 'Tick jobs of one jobber only.'", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690), job("job-2", "JWC-000002", "sup-threadline", 100)]);
    as("usr-farah");
    const dialog = await tickAndOpen("JWC-000001", "JWC-000002");
    fill(dialog, "KV/1");
    recordIn(dialog);
    expect(await within(dialog).findByText("Tick jobs of one jobber only.")).toBeInTheDocument();
    expect(await bills()).toHaveLength(0);
  });

  it("jobs of one jobber on two companies' orders: 'Bill jobs of one company at a time.'", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690)]);
    await store("prd-000004", [job("job-9", "JWC-000009", "sup-kavya", 50)]);
    as("usr-farah");
    const dialog = await tickAndOpen("JWC-000001", "JWC-000009");
    fill(dialog, "KV/1");
    recordIn(dialog);
    expect(await within(dialog).findByText("Bill jobs of one company at a time.")).toBeInTheDocument();
    expect(await bills()).toHaveLength(0);
  });

  it.each([
    ["an empty bill number", ""],
    ["a blank bill number", "   "],
  ])("%s: 'Enter the number on the jobber's bill.'", async (_, ref) => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690)]);
    as("usr-farah");
    const dialog = await tickAndOpen("JWC-000001");
    fill(dialog, ref);
    recordIn(dialog);
    expect(await within(dialog).findByText("Enter the number on the jobber's bill.")).toBeInTheDocument();
    expect(await bills()).toHaveLength(0);
  });

  it("a bill dated tomorrow is refused; dated today it records (boundary)", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690)]);
    as("usr-farah");
    const dialog = await tickAndOpen("JWC-000001");
    fill(dialog, "KV/1", "2026-12-20");
    recordIn(dialog);
    expect(await within(dialog).findByText("A bill cannot be dated in the future.")).toBeInTheDocument();
    expect(await bills()).toHaveLength(0);

    fill(dialog, "KV/1", "2026-12-19");
    expect(within(dialog).queryByText("A bill cannot be dated in the future.")).toBeNull();
    recordIn(dialog);
    await waitFor(async () => expect(await bills()).toHaveLength(1));
    expect((await bills())[0]!.billDate).toBe("2026-12-19");
  });

  it("a cleared bill date: 'Give the bill date as a real date.'", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690)]);
    as("usr-farah");
    const dialog = await tickAndOpen("JWC-000001");
    fill(dialog, "KV/1", "");
    recordIn(dialog);
    expect(await within(dialog).findByText("Give the bill date as a real date.")).toBeInTheDocument();
    expect(await bills()).toHaveLength(0);
  });

  it("the same jobber's bill number again, other case and padded, is refused with the jobber's name and the bill", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690)]);
    await bill();
    as("usr-farah");
    const dialog = await tickAndOpen("JWC-000001");
    fill(dialog, "  kv/118 ");
    recordIn(dialog);
    expect(await within(dialog).findByText("Kavya Apparels Tiruppur bill kv/118 is already recorded as JB-000001.")).toBeInTheDocument();
    expect(await bills()).toHaveLength(1);
  });

  it("the same number from another jobber is not a duplicate", async () => {
    await store("prd-000001", [job("job-2", "JWC-000002", "sup-threadline", 100)]);
    await bill();
    as("usr-farah");
    const dialog = await tickAndOpen("JWC-000002");
    fill(dialog, "KV/118");
    recordIn(dialog);
    await waitFor(async () => expect(await bills()).toHaveLength(2));
    expect((await bills()).find((b) => b.supplierId === "sup-threadline")).toMatchObject({ number: "JB-000002", supplierRef: "KV/118" });
  });

  it("a job billed elsewhere after the page loaded: 'JWC-000001 has nothing left to bill.'", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 400)]);
    as("usr-farah");
    const dialog = await tickAndOpen("JWC-000001");
    await bill({ supplierRef: "KV/OTHER" });
    fill(dialog, "KV/2");
    recordIn(dialog);
    expect(await within(dialog).findByText("JWC-000001 has nothing left to bill.")).toBeInTheDocument();
    expect(await bills()).toHaveLength(1);
  });

  it("Cancel closes the dialog and saves nothing", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690)]);
    as("usr-farah");
    const dialog = await tickAndOpen("JWC-000001");
    fill(dialog, "KV/1");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await bills()).toHaveLength(0);
  });
});

describe("one write each", () => {
  it("a double click on Record records once, with one history line", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690)]);
    as("usr-farah");
    const dialog = await tickAndOpen("JWC-000001");
    fill(dialog, "KV/1");
    const button = within(dialog).getByRole("button", { name: "Record bill" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(async () => expect(await bills()).toHaveLength(1));
    await screen.findByText("Nothing to bill right now.");
    expect(await bills()).toHaveLength(1);
    expect((await bills())[0]!.history).toHaveLength(1);
  });

  it("a double click on Approve approves once, with one more history line", async () => {
    const b = await bill({ history: [{ at: "2026-12-15T10:00:00.000Z", by: "Farah Khan", text: "Farah Khan recorded jobber bill JB-000001 (KV/118)." }] as never });
    as("usr-farah");
    const approve = await screen.findByRole("button", { name: "Approve JB-000001" });
    fireEvent.click(approve);
    fireEvent.click(approve);
    await waitFor(async () => expect((await jobberBillRepo.get(b.id))?.status).toBe("approved"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Approve JB-000001" })).toBeNull());
    expect((await jobberBillRepo.get(b.id))?.history).toHaveLength(2);
    expect(within(await screen.findByRole("table", { name: "Jobber bills" })).getByText("Approved")).toBeInTheDocument();
  });
});

describe("AC3 roles", () => {
  it("sourcing (invoice.match) can tick and record a bill, but gets no Approve", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690)]);
    as("usr-aditi");
    const dialog = await tickAndOpen("JWC-000001");
    fill(dialog, "KV/1");
    recordIn(dialog);
    await waitFor(async () => expect(await bills()).toHaveLength(1));
    expect(await within(await screen.findByRole("table", { name: "Jobber bills" })).findByText("Recorded")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Approve / })).toBeNull();
  });

  it.each(["usr-farah", "usr-sujith"])("%s (invoice.match and invoice.decide) gets ticks, Record bill and Approve", async (user) => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690)]);
    await bill({ supplierRef: "KV/9", lines: [{ orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 10, rate: 6 }] });
    as(user);
    expect(await screen.findByRole("checkbox", { name: "Select JWC-000001" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record bill" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Approve JB-000001" })).toBeInTheDocument();
  });

  it("the auditor sees both tables but no ticks, no Record bill and no Approve", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690)]);
    await bill({ supplierRef: "KV/9", lines: [{ orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 10, rate: 6 }] });
    as("usr-anil");
    expect(await within(await notBilled()).findByText("JWC-000001")).toBeInTheDocument();
    expect(await screen.findByText("KV/9")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Record bill" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Approve / })).toBeNull();
  });

  it("an approved bill has no Approve button even for finance", async () => {
    await bill({ status: "approved" });
    as("usr-farah");
    expect(await within(await screen.findByRole("table", { name: "Jobber bills" })).findByText("Approved")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Approve / })).toBeNull();
  });
});

describe("R23 amounts in the bills table", () => {
  it("rounds each line: 3 × ₹6.50 = ₹19.50, plus 690 × ₹6; GST 5% on the net", async () => {
    await bill({
      lines: [
        { orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 690, rate: 6 },
        { orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "job-2", challan: "JWC-000002", stage: "Embroidery", qty: 3, rate: 6.5 },
      ],
    });
    as("usr-farah");
    const table = await screen.findByRole("table", { name: "Jobber bills" });
    const row = (await within(table).findByText("JB-000001")).closest("tr")!;
    // Net 4,159.50 · GST 207.975 → 207.98 · Total 4,367.48.
    expect(within(row).getByText("₹4,159.50")).toBeInTheDocument();
    expect(within(row).getByText("₹207.98")).toBeInTheDocument();
    expect(within(row).getByText("₹4,367.48")).toBeInTheDocument();
  });
});

describe("a billed job leaves the list (E38.3)", () => {
  it("the next job moves up unticked, and the next bill holds only the job ticked then", async () => {
    await store("prd-000001", [job("job-1", "JWC-000001", "sup-kavya", 690), job("job-2", "JWC-000002", "sup-kavya", 300), job("job-3", "JWC-000003", "sup-kavya", 200)]);
    as("usr-farah");
    const first = await tickAndOpen("JWC-000001");
    fill(first, "KV/1");
    recordIn(first);
    const table = await notBilled();
    await waitFor(() => expect(within(table).queryByText("JWC-000001")).toBeNull());
    await within(table).findByText("JWC-000002");
    for (const c of ["JWC-000002", "JWC-000003"]) expect(screen.getByRole("checkbox", { name: `Select ${c}` })).not.toBeChecked();

    const second = await tickAndOpen("JWC-000003");
    fill(second, "KV/2");
    recordIn(second);
    await waitFor(async () => expect(await bills()).toHaveLength(2));
    const byRef = Object.fromEntries((await bills()).map((b) => [b.supplierRef, b.lines.map((l) => [l.challan, l.qty])]));
    expect(byRef).toEqual({ "KV/1": [["JWC-000001", 690]], "KV/2": [["JWC-000003", 200]] });
  });
});
