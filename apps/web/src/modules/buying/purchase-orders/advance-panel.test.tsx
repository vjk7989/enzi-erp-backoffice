import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { advanceRepo } from "../../money/advances/data";
import { postOpening } from "../../money/opening/data";
import { PurchaseOrderDetail } from "./po-detail";
import { renderAs } from "./test-utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const AT = "2026-12-19T04:30:00.000Z";
const FARAH = "usr-farah";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  vi.mocked(toast).mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  const finance = { user: { id: FARAH, name: "Farah Khan", role: "finance" as const }, at: AT };
  for (const companyId of ["co-in", "co-sg"]) {
    await postOpening(companyId, [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], finance);
  }
});
afterEach(() => vi.useRealTimers());

const card = async () => within(await screen.findByLabelText("Advance"));

describe("Advance card on the order", () => {
  it("shows the terms figures, and finance records the full advance", async () => {
    renderAs(<PurchaseOrderDetail id="po-sg-000001" />, FARAH);
    const c = await card();
    expect(c.getByText("30% advance · €5,044.50")).toBeInTheDocument();
    expect(c.getByText("paid €0.00 · left €5,044.50")).toBeInTheDocument();
    fireEvent.click(c.getByRole("button", { name: "Record an advance" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Amount paid/), { target: { value: "5044.50" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Record the advance" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^ADV-000001 recorded and posted as /)));
    expect(await screen.findByText("paid €5,044.50 · left €0.00")).toBeInTheDocument();
    expect((await advanceRepo.list({ pageSize: 10 })).items).toHaveLength(1);
  });

  it("€6,000 shows the refusal sentence in the dialog and saves nothing", async () => {
    renderAs(<PurchaseOrderDetail id="po-sg-000001" />, FARAH);
    fireEvent.click((await card()).getByRole("button", { name: "Record an advance" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Amount paid/), { target: { value: "6000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Record the advance" }));
    expect(await within(dialog).findByText("PO-SG-000001 has €5,044.50 of advance in its terms and €0.00 paid; €6,000.00 is more than the €5,044.50 left.")).toBeInTheDocument();
    expect((await advanceRepo.list({ pageSize: 10 })).items).toHaveLength(0);
  });

  it("an order without an advance in its terms shows no card", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000210" />, FARAH);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByLabelText("Advance")).not.toBeInTheDocument();
  });

  it("sourcing sees the card without the button", async () => {
    renderAs(<PurchaseOrderDetail id="po-sg-000001" />, "usr-aditi");
    const c = await card();
    expect(c.getByText("30% advance · €5,044.50")).toBeInTheDocument();
    expect(c.queryByRole("button", { name: "Record an advance" })).not.toBeInTheDocument();
  });
});
