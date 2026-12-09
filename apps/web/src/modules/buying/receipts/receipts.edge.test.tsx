import { configure, act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { localToday } from "@enzi/domain/dates";
import { toast } from "@enzi/ui";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo, usePostReceipt } from "./data";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

// These screens load several repositories; give a cold first render room under a busy runner.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  search = "";
});

const qtyInputs = () => screen.getAllByLabelText(/^Quantity received, line/) as HTMLInputElement[];
const receiptsFor = async (poId: string) => (await receiptRepo.list({ pageSize: 500 })).items.filter((r) => r.poId === poId);

describe("Receipt from PO: prefilled remaining quantities", () => {
  it("PO-IN-000212: 120 m still owed, with up to 180 m allowed by the 5% tolerance", async () => {
    search = "po=po-in-000212";
    renderAs(<ReceiptForm />);
    expect(await screen.findByLabelText("Quantity received, line 1")).toHaveValue("120");
    expect(screen.getByText("Up to 180 m with 5% tolerance.")).toBeInTheDocument();
  });

  it("a two-line order prefills each line's remainder", async () => {
    search = "po=po-in-000209"; // 3,000 of 6,000 buttons in; 0 of 3,000 labels in
    renderAs(<ReceiptForm />);
    await screen.findByLabelText("Quantity received, line 1");
    expect(qtyInputs().map((i) => i.value)).toEqual(["3000", "3000"]);
  });

  it("a line already fully received is not offered again", async () => {
    const po = (await poRepo.get("po-in-000209"))!;
    await poRepo.update(po.id, { lines: po.lines.map((l, i) => (i === 0 ? { ...l, receivedQty: l.qty } : l)) });
    search = "po=po-in-000209";
    renderAs(<ReceiptForm />);
    await screen.findByLabelText("Quantity received, line 1");
    expect(qtyInputs()).toHaveLength(1);
    expect(qtyInputs()[0]).toHaveValue("3000");
  });

  it("defaults the place to the order's delivery address and the date to today", async () => {
    search = "po=po-in-000212";
    renderAs(<ReceiptForm />);
    await screen.findByLabelText("Quantity received, line 1");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Received at" })).toHaveTextContent("Kavya Apparels Tiruppur"));
    expect(screen.getByLabelText("Date it arrived")).toHaveValue(localToday());
  });
});

describe("Receipt form: tolerance and bad quantities", () => {
  it("exactly the tolerance limit posts and the order becomes received", async () => {
    search = "po=po-in-000212";
    renderAs(<ReceiptForm />);
    fireEvent.change(await screen.findByLabelText("Quantity received, line 1"), { target: { value: "180" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const po = (await poRepo.get("po-in-000212"))!;
    expect(po.lines[0].receivedQty).toBe(1260);
    expect(po.status).toBe("received");
  });

  it("just above the limit is refused and nothing is created", async () => {
    search = "po=po-in-000212";
    renderAs(<ReceiptForm />);
    const before = (await receiptsFor("po-in-000212")).length;
    fireEvent.change(await screen.findByLabelText("Quantity received, line 1"), { target: { value: "180.01" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText("That is more than the 180 m this line can still take.")).toBeInTheDocument();
    expect(await receiptsFor("po-in-000212")).toHaveLength(before);
    expect((await poRepo.get("po-in-000212"))!.lines[0].receivedQty).toBe(1080);
  });

  it.each(["-1", "", "abc"])("a quantity of %j is refused on the line", async (value) => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />);
    fireEvent.change(await screen.findByLabelText("Quantity received, line 1"), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText("Enter a quantity of zero or more.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("an all-zero receipt is refused, for posting and for a draft", async () => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />);
    const before = (await receiptsFor("po-in-000213")).length;
    fireEvent.change(await screen.findByLabelText("Quantity received, line 1"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText("Enter a quantity on at least one line.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(2));
    expect(await receiptsFor("po-in-000213")).toHaveLength(before);
  });

  it("two receipts in a row: the second is limited by what the first took", async () => {
    search = "po=po-in-000208"; // 400 of 1,000 m in, 5%: up to 650 more
    const first = renderAs(<ReceiptForm />);
    fireEvent.change(await screen.findByLabelText("Quantity received, line 1"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await poRepo.get("po-in-000208"))!.status).toBe("partly-received");
    first.unmount();
    renderAs(<ReceiptForm />);
    const qty = await screen.findByLabelText("Quantity received, line 1");
    expect(qty).toHaveValue("100");
    expect(screen.getByText("Up to 150 m with 5% tolerance.")).toBeInTheDocument();
    fireEvent.change(qty, { target: { value: "151" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText("That is more than the 150 m this line can still take.")).toBeInTheDocument();
    expect((await poRepo.get("po-in-000208"))!.lines[0].receivedQty).toBe(900);
  });
});

describe("Receipt form: orders that cannot take a delivery", () => {
  it.each([
    ["po-in-000221", "cancelled"],
    ["po-in-000201", "closed"],
    ["po-in-000204", "received"],
    ["po-in-000218", "sent"],
  ])("%s (%s) is refused", async (id, status) => {
    search = `po=${id}`;
    renderAs(<ReceiptForm />);
    expect(await screen.findByText(new RegExp(`is ${status}, so it cannot take a delivery`))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Post this receipt" })).not.toBeInTheDocument();
  });

  it("an unknown order id says so", async () => {
    search = "po=nope";
    renderAs(<ReceiptForm />);
    expect(await screen.findByText("We can't find that purchase order.")).toBeInTheDocument();
  });

  it.each([["usr-meera"], ["usr-kabir"], ["usr-farah"]])("%s cannot record a delivery", async (user) => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />, user);
    expect(await screen.findByText("Only warehouse, sourcing or the founder can record a delivery.")).toBeInTheDocument();
  });

  it("warehouse can record and post a delivery", async () => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await poRepo.get("po-in-000213"))!.status).toBe("received");
  });
});

describe("Receipt detail: posting a draft", () => {
  it("a draft against an order that was cancelled since cannot be posted, and says why", async () => {
    await poRepo.update("po-in-000211", { status: "cancelled" });
    renderAs(<ReceiptDetail id="rcp-000016" />);
    expect(await screen.findByText("PO-IN-000211 is cancelled, so it cannot take a delivery.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Post this receipt" })).toBeDisabled();
    expect((await receiptRepo.get("rcp-000016"))!.status).toBe("draft");
  });

  it("a draft that would now go over the tolerance cannot be posted", async () => {
    const po = (await poRepo.get("po-in-000211"))!; // 800 m, 5%; the draft brings 800
    await poRepo.update(po.id, { status: "partly-received", lines: po.lines.map((l) => ({ ...l, receivedQty: 100 })) });
    renderAs(<ReceiptDetail id="rcp-000016" />);
    expect(await screen.findByText(/is more than the 840 m this line allows/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Post this receipt" })).toBeDisabled();
  });

  it("posting once moves the order and leaves no post button behind", async () => {
    renderAs(<ReceiptDetail id="rcp-000016" />);
    fireEvent.click(await screen.findByRole("button", { name: "Post this receipt" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("GRN-000016 posted. PO-IN-000211 is now received."));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Post this receipt" })).not.toBeInTheDocument());
    expect((await poRepo.get("po-in-000211"))!.lines[0].receivedQty).toBe(800);
  });
});

describe("usePostReceipt: never double counts", () => {
  const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;

  it("posting the same receipt twice in a row is refused the second time", async () => {
    localStorage.setItem(SESSION_KEY, "usr-rajesh");
    const { result } = renderHook(() => usePostReceipt(), { wrapper });
    await act(() => result.current.mutateAsync("rcp-000017"));
    await expect(act(() => result.current.mutateAsync("rcp-000017"))).rejects.toThrow("This receipt is already posted.");
    expect((await poRepo.get("po-in-000213"))!.lines[0].receivedQty).toBe(500);
  });

  it("two posts of the same draft at the same moment count it once", async () => {
    localStorage.setItem(SESSION_KEY, "usr-rajesh");
    const { result } = renderHook(() => usePostReceipt(), { wrapper });
    await act(async () => {
      await Promise.allSettled([result.current.mutateAsync("rcp-000017"), result.current.mutateAsync("rcp-000017")]);
    });
    const po = (await poRepo.get("po-in-000213"))!;
    expect(po.lines[0].receivedQty).toBe(500);
    expect(po.history.filter((h) => h.text.includes("GRN-000017 posted"))).toHaveLength(1);
  });
});
