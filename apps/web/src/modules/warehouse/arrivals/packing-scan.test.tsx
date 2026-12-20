import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ArrivalDetail } from "./arrival-detail";
import { arrivalRepo } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const WAREHOUSE = "usr-rajesh";
const rows = (n: number) => Array.from({ length: n }, (_, i) => `R-${String(i + 1).padStart(2, "0")}, FAB-TWL-SAG, 50`).join("\n");

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const paste = async (text: string) => {
  fireEvent.change(await screen.findByLabelText(/Cartons: carton/), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Save the packing list" }));
};
const scan = (code: string) => {
  const input = screen.getByLabelText("Scan a carton");
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};

describe("packing list on the arrival", () => {
  it("refuses 11 rows and saves nothing", async () => {
    renderAs(<ArrivalDetail id="arr-seed-2" />, WAREHOUSE);
    await paste(rows(11));
    expect(await screen.findByText("The packing list has 11 cartons; ARR-000002 says 10.")).toBeInTheDocument();
    expect((await arrivalRepo.get("arr-seed-2"))!.packingList).toBeUndefined();
  });

  it("saves the list, scans 9 cartons and receives 450 m", async () => {
    renderAs(<ArrivalDetail id="arr-seed-2" />, WAREHOUSE);
    await paste(rows(10));
    expect(await screen.findByText("0 of 10 cartons")).toBeInTheDocument();
    for (let i = 1; i <= 9; i++) scan(`R-0${i}`);
    expect(await screen.findByText("9 of 10 cartons")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Receive the scanned cartons" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^GRN-\d+ posted: 9 of 10 cartons\. Not scanned: R-10\.$/)));
    const grn = (await receiptRepo.list({ pageSize: 1000 })).items.find((r) => r.arrivalId === "arr-seed-2")!;
    expect(grn.status).toBe("posted");
    expect(grn.lines[0]!.qty).toBe(450);
    expect((await poRepo.get("po-in-000213"))!.status).toBe("partly-received");
    await waitFor(() => expect(screen.getAllByText("Received").length).toBeGreaterThan(0));
    expect(screen.queryByText("Waiting to receive")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Scan a carton")).not.toBeInTheDocument();
  });

  it("a second r-03 and an unknown carton are refused; receiving nothing says so", async () => {
    renderAs(<ArrivalDetail id="arr-seed-2" />, WAREHOUSE);
    await paste(rows(10));
    await screen.findByText("0 of 10 cartons");
    fireEvent.click(screen.getByRole("button", { name: "Receive the scanned cartons" }));
    expect(await screen.findByText("Scan at least one carton.")).toBeInTheDocument();
    scan("r-03");
    scan("r-03");
    expect(await screen.findByText("Carton R-03 is already scanned.")).toBeInTheDocument();
    scan("R-11");
    expect(await screen.findByText("Carton R-11 is not on the packing list of ARR-000002.")).toBeInTheDocument();
    expect(await screen.findByText("1 of 10 cartons")).toBeInTheDocument();
  });

  it("a user without receipt.post sees no paste box; a saved list is read-only", async () => {
    const { unmount } = renderAs(<ArrivalDetail id="arr-seed-2" />, "usr-kabir");
    await screen.findByText("ARR-000002");
    expect(screen.queryByLabelText("Packing list")).not.toBeInTheDocument();
    unmount();
    await arrivalRepo.update("arr-seed-2", { packingList: [{ carton: "R-01", poLineId: "po-in-000213-l1", qty: 50 }] });
    renderAs(<ArrivalDetail id="arr-seed-2" />, "usr-kabir");
    const card = within(await screen.findByLabelText("Packing list"));
    expect(card.getByText("R-01")).toBeInTheDocument();
    expect(card.queryByLabelText("Scan a carton")).not.toBeInTheDocument();
    expect(card.queryByRole("button", { name: /Receive the scanned cartons|Save the packing list/ })).not.toBeInTheDocument();
  });
});
