import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";
import { ReceiptList } from "./receipt-list";

const push = vi.fn();
const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  replace.mockClear();
  vi.mocked(toast).mockClear();
  search = "";
});

const draftFor = async (poNumber: string) => {
  const pos = await poRepo.list({ pageSize: 500 });
  const po = pos.items.find((p) => p.number === poNumber)!;
  const rc = (await receiptRepo.list({ pageSize: 500 })).items.find((r) => r.poId === po.id && r.status === "draft")!;
  return { po, rc };
};

describe("ReceiptList", () => {
  it("shows receipts with their order, place and status, and filters to drafts", async () => {
    renderAs(<ReceiptList />);
    const row = (await screen.findByText("GRN-000001")).closest("tr")!;
    expect(row).toHaveTextContent("PO-IN-000212");
    expect(row).toHaveTextContent("Kavya Apparels Tiruppur");
    expect(row).toHaveTextContent("Posted");
    fireEvent.click(screen.getByRole("radio", { name: /^Waiting to be posted/ }));
    expect(replace).toHaveBeenCalledWith("/buying/receipts?status=draft");
    expect(screen.getByRole("link", { name: /Record a delivery/ })).toHaveAttribute("href", "/buying/receipts/new");
  });
});

describe("ReceiptDetail", () => {
  it("posts a draft: the order receives the quantity and the status follows", async () => {
    const { po, rc } = await draftFor("PO-IN-000211");
    renderAs(<ReceiptDetail id={rc.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Post this receipt" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect((await receiptRepo.get(rc.id))!.status).toBe("posted");
    const after = (await poRepo.get(po.id))!;
    expect(after.status).toBe("received");
    expect(after.lines[0].receivedQty).toBe(800);
    expect(after.history[0].text).toContain("posted");
  });

  it("shows what a posted receipt did, with lines and a link to the order", async () => {
    renderAs(<ReceiptDetail id="rcp-000001" />);
    expect(await screen.findByText(/1,080 m at Kavya Apparels Tiruppur/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Post this receipt" })).not.toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Open PO-IN-000212" })).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("Passed")).toBeInTheDocument();
  });

  it("shows an empty state with a back link for an unknown id", async () => {
    renderAs(<ReceiptDetail id="nope" />);
    expect(await screen.findByText("We can't find that receipt.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to receipts" })).toHaveAttribute("href", "/buying/receipts");
  });
});

describe("ReceiptForm", () => {
  it("converts what was counted in rolls to the order's metres before posting", async () => {
    search = "po=po-in-000213"; // twill, 60 m per roll
    renderAs(<ReceiptForm />);
    await screen.findByLabelText("Quantity received, line 1");
    fireEvent.click(await screen.findByLabelText("Counted in, line 1"));
    fireEvent.click(await screen.findByRole("option", { name: "roll" }));
    fireEvent.change(await screen.findByLabelText("Quantity received, line 1"), { target: { value: "4" } });
    expect(await screen.findByText("= 240 m")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const posted = (await receiptRepo.list({ pageSize: 500 })).items.find((r) => r.poId === "po-in-000213" && r.status === "posted")!;
    expect(posted.lines[0].qty).toBe(240);
    expect((await poRepo.get("po-in-000213"))!.lines[0].receivedQty).toBe(240);
  });

  it("converts shipped and damaged with the same unit, so 4 rolls against 4 rolls shipped is no shortfall", async () => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />);
    await screen.findByLabelText("Quantity received, line 1");
    fireEvent.click(await screen.findByLabelText("Counted in, line 1"));
    fireEvent.click(await screen.findByRole("option", { name: "roll" }));
    fireEvent.change(await screen.findByLabelText("Quantity received, line 1"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Shipped per dispatch note, line 1"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const posted = (await receiptRepo.list({ pageSize: 500 })).items.find((r) => r.poId === "po-in-000213" && r.status === "posted")!;
    expect([posted.lines[0].qty, posted.lines[0].shippedQty]).toEqual([240, 240]);
  });

  it("carries the typed numbers into the new unit when the unit is switched, so an untouched Shipped is no false shortfall", async () => {
    search = "po=po-in-000213"; // 500 m prefilled in received and shipped
    renderAs(<ReceiptForm />);
    await screen.findByLabelText("Quantity received, line 1");
    fireEvent.click(await screen.findByLabelText("Counted in, line 1"));
    fireEvent.click(await screen.findByRole("option", { name: "roll" }));
    expect(screen.getByLabelText("Quantity received, line 1")).toHaveValue("8.33");
    expect(screen.getByLabelText("Shipped per dispatch note, line 1")).toHaveValue("8.33");
    expect(screen.getAllByText("= 500 m").length).toBeGreaterThan(0);
  });

  it("posts exactly 500 m when the unit is switched to rolls and back with nothing typed", async () => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />);
    await screen.findByLabelText("Quantity received, line 1");
    for (const name of ["roll", "m"]) {
      fireEvent.click(await screen.findByLabelText("Counted in, line 1"));
      fireEvent.click(await screen.findByRole("option", { name }));
    }
    fireEvent.click(await screen.findByLabelText("Counted in, line 1"));
    fireEvent.click(await screen.findByRole("option", { name: "roll" }));
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const posted = (await receiptRepo.list({ pageSize: 500 })).items.find((r) => r.poId === "po-in-000213" && r.status === "posted")!;
    expect([posted.lines[0].qty, posted.lines[0].shippedQty]).toEqual([500, 500]);
  });

  it("keeps the exact prefill on the fields not typed in while a typed one converts from the shown unit", async () => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />);
    await screen.findByLabelText("Quantity received, line 1");
    fireEvent.click(await screen.findByLabelText("Counted in, line 1"));
    fireEvent.click(await screen.findByRole("option", { name: "roll" }));
    fireEvent.change(screen.getByLabelText("Quantity received, line 1"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const posted = (await receiptRepo.list({ pageSize: 500 })).items.find((r) => r.poId === "po-in-000213" && r.status === "posted")!;
    expect([posted.lines[0].qty, posted.lines[0].shippedQty]).toEqual([240, 500]);
  });

  it("refuses damaged above what the line allows", async () => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />);
    fireEvent.change(await screen.findByLabelText("Quantity received, line 1"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Damaged, line 1"), { target: { value: "1000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText(/^Damaged can't be more than the [\d,.]+ \w+ this line allows\.$/)).toBeInTheDocument();
  });

  it("checks the tolerance on the converted quantity", async () => {
    search = "po=po-in-000213"; // 500 m ordered, 3% tolerance: at most 515 m; 9 rolls = 540 m
    renderAs(<ReceiptForm />);
    await screen.findByLabelText("Quantity received, line 1");
    fireEvent.click(await screen.findByLabelText("Counted in, line 1"));
    fireEvent.click(await screen.findByRole("option", { name: "roll" }));
    fireEvent.change(await screen.findByLabelText("Quantity received, line 1"), { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText(/more than the 515 m this line can still take/)).toBeInTheDocument();
  });

  it("offers only the order's unit for a material that cannot convert", async () => {
    search = "po=po-in-000217";
    renderAs(<ReceiptForm />);
    await screen.findByRole("heading", { name: /Record what arrived from (?!the supplier)/ });
    await screen.findByLabelText("Quantity received, line 1");
    expect(screen.queryByLabelText("Counted in, line 1")).not.toBeInTheDocument();
  });

  it("prefills the remaining quantity and posts it", async () => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />);
    const qty = await screen.findByLabelText("Quantity received, line 1");
    expect(qty).toHaveValue("500");
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await poRepo.get("po-in-000213"))!.status).toBe("received");
    expect((await receiptRepo.list({ pageSize: 500 })).items.filter((r) => r.poId === "po-in-000213" && r.status === "posted")).toHaveLength(1);
  });

  it("refuses a quantity above the tolerance and creates nothing", async () => {
    search = "po=po-in-000213"; // 500 m ordered, 3% tolerance: at most 515
    renderAs(<ReceiptForm />);
    const before = (await receiptRepo.list({ pageSize: 500 })).total;
    fireEvent.change(await screen.findByLabelText("Quantity received, line 1"), { target: { value: "516" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText(/more than the 515 m this line can still take/)).toBeInTheDocument();
    expect((await receiptRepo.list({ pageSize: 500 })).total).toBe(before);
    expect((await poRepo.get("po-in-000213"))!.status).toBe("shipped");
  });

  it("saves a draft without touching the order", async () => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await poRepo.get("po-in-000213"))!.lines[0].receivedQty).toBe(0);
  });

  it("asks which order when none is given, and refuses an order that cannot take a delivery", async () => {
    const { unmount } = renderAs(<ReceiptForm />);
    expect(await screen.findByText("Which order did the delivery come against?")).toBeInTheDocument();
    unmount();
    search = "po=po-in-000219"; // a draft order
    renderAs(<ReceiptForm />);
    expect(await screen.findByText(/cannot take a delivery/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to receipts" })).toBeInTheDocument();
  });
});
