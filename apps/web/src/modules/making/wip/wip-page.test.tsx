import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { jobberBillRepo } from "../../buying/jobber-bills/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { productionOrderRepo } from "../production-orders/data";
import { WipPage } from "./wip-page";

const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const as = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<WipPage />, { wrapper: AppProviders });
};
const rowOf = async (n: string) => (await screen.findByRole("link", { name: n })).closest("tr")!;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  toast.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 0));
});
afterEach(() => vi.useRealTimers());

describe("WipPage", () => {
  it("shows the seed rows, the totals and the unvalued line", async () => {
    as("usr-sujith");
    expect(await screen.findByRole("heading", { level: 1, name: "Work in progress" })).toBeInTheDocument();
    const r = within(await rowOf("PRD-000001"));
    expect(r.getAllByText("₹18,720.00")).toHaveLength(2);
    expect(r.getByText("482")).toBeInTheDocument();
    expect(r.getByText("Stitch")).toBeInTheDocument();
    expect(r.getByText("8")).toBeInTheDocument();
    expect(screen.getByText("No cost yet: Woven main label (PRD-000001).")).toBeInTheDocument();
    expect(screen.getByText("Account 1330 (India book)").nextSibling).toHaveTextContent("₹0.00");
    expect(screen.queryByText("The books differ until Money posts new events.")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "PRD-000004" })).not.toBeInTheDocument();
  });

  it("refuses an N of 0 or abc, and Stuck only at N = 10 lists only PRD-000003", async () => {
    as("usr-sujith");
    await rowOf("PRD-000001");
    const days = screen.getByLabelText("Stuck after (days)");
    for (const bad of ["0", "abc"]) {
      fireEvent.change(days, { target: { value: bad } });
      expect(screen.getByText("Enter the days as a whole number, 1 or more.")).toBeInTheDocument();
    }
    fireEvent.change(days, { target: { value: "10" } });
    fireEvent.click(screen.getByRole("combobox", { name: "Show" }));
    fireEvent.click(await screen.findByRole("option", { name: "Stuck only" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "PRD-000001" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "PRD-000003" })).toBeInTheDocument();
    expect(screen.getByText("Stuck")).toBeInTheDocument();
    fireEvent.change(days, { target: { value: "30" } });
    expect(await screen.findByText("Nothing has been idle for 30 days or more.")).toBeInTheDocument();
  });

  it("gives sourcing no Write-off button", async () => {
    as("usr-aditi");
    await rowOf("PRD-000001");
    expect(screen.queryByRole("button", { name: /^Write off/ })).not.toBeInTheDocument();
  });

  it("founder writes off once: movements appended, order closed, row gone", async () => {
    as("usr-sujith");
    await rowOf("PRD-000001");
    const before = (await ledgerRepo.list({ pageSize: 10_000 })).items.length;
    fireEvent.click(screen.getByRole("button", { name: "Write off PRD-000001" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Write off PRD-000001")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Why is it written off?"), { target: { value: "Factory closed" } });
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Back to" }));
    fireEvent.click((await screen.findAllByRole("option"))[0]!);
    const go = within(dialog).getByRole("button", { name: "Write off" });
    fireEvent.click(go);
    fireEvent.click(go);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("PRD-000001 is written off. Post it from Money › Overview."));
    expect(toast).toHaveBeenCalledTimes(1);
    expect((await productionOrderRepo.get("prd-000001"))?.status).toBe("closed");
    expect((await ledgerRepo.list({ pageSize: 10_000 })).items.length).toBeGreaterThan(before);
    await waitFor(() => expect(screen.queryByRole("link", { name: "PRD-000001" })).not.toBeInTheDocument());
  });

  it("refuses without a reason and saves nothing", async () => {
    as("usr-sujith");
    await rowOf("PRD-000001");
    fireEvent.click(screen.getByRole("button", { name: "Write off PRD-000001" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Write off" }));
    expect(await within(dialog).findByText("Say why the work in progress is written off.")).toBeInTheDocument();
    expect((await productionOrderRepo.get("prd-000001"))?.status).toBe("in-production");
  });

  it("shows the books-differ line when an approved bill is not posted", async () => {
    await jobberBillRepo.create({
      number: "JB-900001",
      supplierId: "sup-kavya",
      companyId: "co-in",
      supplierRef: "K/1",
      billDate: "2026-12-15",
      taxPct: 0,
      status: "approved",
      history: [],
      lines: [{ orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "j1", challan: "JWC-1", stage: "stitch", qty: 100, rate: 6 }],
    } as never);
    as("usr-sujith");
    expect(await screen.findByText("The books differ until Money posts new events.")).toBeInTheDocument();
    expect(screen.getAllByText("Job work")[0]!.nextSibling).toHaveTextContent("₹600.00");
  });

  it("refuses Back above what is at the factory and saves nothing", async () => {
    as("usr-sujith");
    await rowOf("PRD-000001");
    fireEvent.click(screen.getByRole("button", { name: "Write off PRD-000001" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Why is it written off?"), { target: { value: "Stopped" } });
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Back to" }));
    fireEvent.click((await screen.findAllByRole("option"))[0]!);
    fireEvent.change(dialog.querySelector("input[id^='wo-back-']")!, { target: { value: "100000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Write off" }));
    expect(await within(dialog).findByText(/cannot come back\./)).toBeInTheDocument();
    expect((await productionOrderRepo.get("prd-000001"))?.status).toBe("in-production");
    expect(toast).not.toHaveBeenCalled();
  });
});
