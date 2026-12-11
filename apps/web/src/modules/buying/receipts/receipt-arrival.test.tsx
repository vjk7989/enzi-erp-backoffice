import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { arrivalRepo } from "../../warehouse/arrivals/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";
import { fireEvent } from "@testing-library/react";
import { arrivalStatus } from "@enzi/domain/warehouse/arrival";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  search = "";
});

const posted = async (po: string) => (await receiptRepo.list({ pageSize: 500 })).items.filter((r) => r.poId === po && r.status === "posted");

describe("receipt links its arrival", () => {
  it("keeps a matching ?arrival= and posting makes that arrival received", async () => {
    search = "po=po-in-000213&arrival=arr-seed-2";
    renderAs(<ReceiptForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const [rc] = await posted("po-in-000213");
    expect(rc.arrivalId).toBe("arr-seed-2");
    const arrival = (await arrivalRepo.get("arr-seed-2"))!;
    expect(arrivalStatus(arrival, [rc])).toBe("received");
  });

  it.each([
    ["an arrival for another order", "po=po-in-000213&arrival=arr-seed-1"],
    ["an unknown arrival", "po=po-in-000213&arrival=nope"],
  ])("ignores %s and still saves the receipt", async (_n, q) => {
    search = q;
    renderAs(<ReceiptForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const [rc] = await posted("po-in-000213");
    expect(rc.arrivalId).toBeUndefined();
  });

  it("detail shows the arrival link and its missing documents; a receipt without one shows neither", async () => {
    const all = (await receiptRepo.list({ pageSize: 500 })).items;
    const rc = all[0];
    await receiptRepo.update(rc.id, { arrivalId: "arr-seed-1" } as never);
    const { unmount } = renderAs(<ReceiptDetail id={rc.id} />);
    expect(await screen.findByRole("link", { name: "ARR-000001" })).toHaveAttribute("href", "/warehouse/arrivals/view?id=arr-seed-1");
    expect(screen.getByRole("status")).toHaveTextContent("Certificate of origin");
    unmount();
    const plain = all[1];
    renderAs(<ReceiptDetail id={plain.id} />);
    await screen.findAllByText(plain.number);
    expect(screen.queryByRole("link", { name: /^ARR-/ })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
