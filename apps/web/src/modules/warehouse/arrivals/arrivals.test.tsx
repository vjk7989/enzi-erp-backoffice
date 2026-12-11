import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ArrivalDetail } from "./arrival-detail";
import { ArrivalForm } from "./arrival-form";
import { ArrivalsList } from "./arrivals-list";
import { arrivalRepo } from "./data";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  push.mockClear();
  replace.mockClear();
});

describe("ArrivalsList", () => {
  it("lists the seeded arrivals with chip counts and a record button for those who may", async () => {
    renderAs(<ArrivalsList />);
    expect(await screen.findByText("ARR-000001")).toBeInTheDocument();
    expect(screen.getByText("ARR-000003")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Waiting to receive 3" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Documents missing 2" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Received 0" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "All 3" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Record an arrival/ })).toHaveAttribute("href", "/warehouse/arrivals/new");
    fireEvent.click(screen.getByRole("radio", { name: /^Documents missing/ }));
    expect(replace).toHaveBeenCalledWith("/warehouse/arrivals?show=missing");
  });

  it("hides the record button from the auditor", async () => {
    renderAs(<ArrivalsList />, "usr-anil");
    await screen.findByText("ARR-000001");
    expect(screen.queryByRole("link", { name: /Record an arrival/ })).toBeNull();
  });
});

describe("ArrivalDetail", () => {
  it("shows the gate entry, missing documents and the Receive goods link", async () => {
    renderAs(<ArrivalDetail id="arr-seed-1" />);
    expect(await screen.findByText("ARR-000001")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Certificate of origin");
    expect(screen.getByRole("status")).toHaveTextContent("Inspection certificate");
    expect(screen.getByText("VRL-77120")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Receive goods" })).toHaveAttribute("href", "/buying/receipts/new?po=po-in-000211&arrival=arr-seed-1");
  });

  it("shows no warning when every document is in, and no Receive link to the auditor", async () => {
    renderAs(<ArrivalDetail id="arr-seed-2" />, "usr-anil");
    expect(await screen.findByText("ARR-000002")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("link", { name: "Receive goods" })).toBeNull();
  });

  it("says so for an unknown arrival", async () => {
    renderAs(<ArrivalDetail id="nope" />);
    expect(await screen.findByText("We could not find this arrival.")).toBeInTheDocument();
  });
});

describe("ArrivalForm", () => {
  it("refuses a missing order and creates nothing", async () => {
    renderAs(<ArrivalForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Record arrival" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose the order");
    expect((await arrivalRepo.list({ pageSize: 50 })).total).toBe(3);
  });

  it("is closed to the auditor", async () => {
    renderAs(<ArrivalForm />, "usr-anil");
    expect(await screen.findByText("You cannot record an arrival.")).toBeInTheDocument();
  });

  it("offers the 7 documents and creates one ARR- arrival even on a double submit", async () => {
    renderAs(<ArrivalForm />);
    expect(await screen.findAllByRole("checkbox")).toHaveLength(7);
    fireEvent.click(screen.getByRole("combobox", { name: "Purchase order" }));
    fireEvent.click(await screen.findByRole("option", { name: /PO-IN-000213/ }));
    fireEvent.change(screen.getByLabelText("Vehicle number"), { target: { value: "MH12 AB 1" } });
    fireEvent.change(screen.getByLabelText("Carrier"), { target: { value: "VRL" } });
    fireEvent.change(screen.getByLabelText("LR or airway bill number"), { target: { value: "LR-1" } });
    fireEvent.change(screen.getByLabelText("Cartons"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Packing list" }));
    const submit = screen.getByRole("button", { name: "Record arrival" });
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(push).toHaveBeenCalled());
    const rows = (await arrivalRepo.list({ pageSize: 50 })).items;
    expect(rows).toHaveLength(4);
    const made = rows.find((r) => r.lrAwbNo === "LR-1")!;
    expect(made).toMatchObject({ number: "ARR-000004", poId: "po-in-000213", cartons: 5 });
    expect(made.documents.packingList).toBe(true);
    expect(made.documents.insurance).toBe(false);
    expect(push).toHaveBeenCalledTimes(1);
  });
});
