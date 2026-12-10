import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PurchaseOrderDetail } from "./po-detail";
import { inGroup, PurchaseOrderList } from "./po-list";
import { PurchaseOrderPrint } from "./po-print";
import { poRepo } from "./data";
import { renderAs } from "./test-utils";

let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

const RELEASED = "po-in-000222";
const IN_PROGRESS = "po-in-000223";
beforeEach(() => {
  localStorage.clear();
  search = "";
});

describe("work orders in the list", () => {
  it("the Work orders chip shows only job-work orders, and the filter function agrees", async () => {
    search = "group=work-orders";
    renderAs(<PurchaseOrderList />);
    expect(await screen.findByText("PO-IN-000222")).toBeInTheDocument();
    expect(screen.getByText("PO-IN-000223")).toBeInTheDocument();
    expect(screen.queryByText("PO-IN-000212")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Work orders 3/ })).toBeInTheDocument();
    const wo = await poRepo.get(RELEASED);
    expect(inGroup(wo!, "work-orders", "2026-12-10")).toBe(true);
    expect(inGroup({ ...wo!, kind: undefined }, "work-orders", "2026-12-10")).toBe(false);
  });
  it("has a New work order link for the founder", async () => {
    renderAs(<PurchaseOrderList />);
    expect(await screen.findByRole("link", { name: /New work order/ })).toHaveAttribute("href", "/buying/purchase-orders/new?kind=job-work");
  });
});

describe("work order detail", () => {
  it("shows the kind, required, issued and to-issue per material, and the issue history", async () => {
    renderAs(<PurchaseOrderDetail id={IN_PROGRESS} />, "usr-rajesh");
    const card = await screen.findByLabelText("Materials supplied by ENZI");
    expect(screen.getAllByText("Work order").length).toBeGreaterThan(0);
    const row = within(card).getAllByRole("row")[1];
    expect(row).toHaveTextContent("French terry 280 gsm");
    expect(row).toHaveTextContent("360 kg"); // 0.45 × 800
    expect(row).toHaveTextContent("200 kg");
    expect(row).toHaveTextContent("160 kg"); // to issue
    expect(within(card).getByText(/First lot of fabric and all drawcords/)).toBeInTheDocument();
  });

  it("warehouse issues materials from the dialog; the released order becomes materials-issued", async () => {
    renderAs(<PurchaseOrderDetail id={RELEASED} />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Issue materials" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Single jersey 180 gsm/), { target: { value: "100" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue" }));
    await waitFor(async () => expect((await poRepo.get(RELEASED))?.status).toBe("materials-issued"));
    expect((await poRepo.get(RELEASED))?.issues).toHaveLength(1);
  });

  it("refuses an over-issue in the dialog and writes nothing", async () => {
    renderAs(<PurchaseOrderDetail id={RELEASED} />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Issue materials" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Single jersey 180 gsm/), { target: { value: "999" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue" }));
    expect(await within(dialog).findByText(/more than the 5% allowed/)).toBeInTheDocument();
    expect((await poRepo.get(RELEASED))?.issues).toBeUndefined();
  });

  it("read-only roles see the table but no Issue materials button", async () => {
    renderAs(<PurchaseOrderDetail id={RELEASED} />, "usr-anil");
    expect(await screen.findByLabelText("Materials supplied by ENZI")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Issue materials" })).not.toBeInTheDocument();
  });

  it("start work moves materials-issued to in progress", async () => {
    await poRepo.update(RELEASED, { status: "materials-issued" });
    renderAs(<PurchaseOrderDetail id={RELEASED} />);
    fireEvent.click(await screen.findByRole("button", { name: "Start work" }));
    await waitFor(async () => expect((await poRepo.get(RELEASED))?.status).toBe("in-production"));
  });
});

describe("work order print", () => {
  it("is titled Work order and lists the materials ENZI supplies", async () => {
    renderAs(<PurchaseOrderPrint id={IN_PROGRESS} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Work order" })).toBeInTheDocument();
    expect(screen.getByText("Materials supplied by ENZI")).toBeInTheDocument();
    expect(screen.getByText("Status: In progress")).toBeInTheDocument();
  });
  it("a goods order keeps its title and has no components table", async () => {
    renderAs(<PurchaseOrderPrint id="po-in-000212" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Purchase order" })).toBeInTheDocument();
    expect(screen.queryByText("Materials supplied by ENZI")).not.toBeInTheDocument();
  });
});
