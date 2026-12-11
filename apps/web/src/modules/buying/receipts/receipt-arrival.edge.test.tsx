// S4.2.7 edges: ?arrival= values, draft vs posted, two receipts per arrival, old seed receipts, arrivals list counts, roles.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { arrivalStatus } from "@enzi/domain/warehouse/arrival";
import { ReceiptSchema } from "@enzi/domain/procurement/receipt";
import { beforeEach, describe, expect, it, vi } from "vitest";
import seed from "@/src/data/seed/buying/receipts.json";
import { ArrivalDetail } from "../../warehouse/arrivals/arrival-detail";
import { ArrivalsList } from "../../warehouse/arrivals/arrivals-list";
import { arrivalRepo } from "../../warehouse/arrivals/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";

const push = vi.fn();
const nav = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  nav.search = "";
  Element.prototype.scrollIntoView = vi.fn();
});

const PO = "po-in-000213";
const ARR = "arr-seed-2";
const forPo = async (po: string) => (await receiptRepo.list({ pageSize: 500 })).items.filter((r) => r.poId === po);
const allReceipts = async () => (await receiptRepo.list({ pageSize: 500 })).items;

async function submitForm(q: string, button: "Post this receipt" | "Save as draft", user?: string) {
  nav.search = q;
  const before = (await forPo(PO)).map((r) => r.id);
  const view = renderAs(<ReceiptForm />, user);
  fireEvent.click(await screen.findByRole("button", { name: button }));
  await waitFor(() => expect(push).toHaveBeenCalled());
  push.mockClear();
  view.unmount();
  const created = (await forPo(PO)).filter((r) => !before.includes(r.id));
  expect(created).toHaveLength(1);
  return created[0];
}

describe("?arrival= values on the receipt form", () => {
  it("a percent-encoded id is decoded and kept (the arrival detail link encodes it)", async () => {
    const rc = await submitForm(`po=${PO}&arrival=arr%2Dseed%2D2`, "Post this receipt");
    expect(rc.arrivalId).toBe(ARR);
  });

  it.each([
    ["a leading space", `po=${PO}&arrival=%20${ARR}`],
    ["a trailing plus (space)", `po=${PO}&arrival=${ARR}+`],
    ["an upper-case id", `po=${PO}&arrival=ARR-SEED-2`],
    ["the arrival number instead of its id", `po=${PO}&arrival=ARR-000002`],
    ["an empty value", `po=${PO}&arrival=`],
    ["an arrival for another order", `po=${PO}&arrival=arr-seed-1`],
    ["an unknown id", `po=${PO}&arrival=arr-nope`],
  ])("%s is dropped and the receipt still saves without an arrival", async (_n, q) => {
    const rc = await submitForm(q, "Post this receipt");
    expect(rc.status).toBe("posted");
    expect(rc).not.toHaveProperty("arrivalId");
  });

  it("only the first of two ?arrival= values is read", async () => {
    const rc = await submitForm(`po=${PO}&arrival=${ARR}&arrival=arr-seed-1`, "Save as draft");
    expect(rc.arrivalId).toBe(ARR);
  });

  it("?arrival= without ?po= shows the order chooser; choosing the arrival's order keeps the arrival", async () => {
    nav.search = `arrival=${ARR}`;
    const before = (await forPo(PO)).map((r) => r.id);
    renderAs(<ReceiptForm />);
    expect(await screen.findByText("Which order did the delivery come against?")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Purchase order" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: /^PO-IN-000213/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const created = (await forPo(PO)).filter((r) => !before.includes(r.id));
    expect(created).toHaveLength(1);
    expect(created[0].arrivalId).toBe(ARR);
  });

  it("?arrival= with ?po= of an order that cannot take a delivery shows the order message, not a crash", async () => {
    nav.search = `po=nope&arrival=${ARR}`;
    renderAs(<ReceiptForm />);
    expect(await screen.findByText("We can't find that purchase order.")).toBeInTheDocument();
  });
});

describe("draft vs posted", () => {
  it("a draft with an arrival keeps Receive goods; posting it from the detail makes the arrival received", async () => {
    const draft = await submitForm(`po=${PO}&arrival=${ARR}`, "Save as draft");
    expect(draft).toMatchObject({ status: "draft", arrivalId: ARR });
    const arrival = (await arrivalRepo.get(ARR))!;
    expect(arrivalStatus(arrival, await allReceipts())).toBe("arrived");

    const a = renderAs(<ArrivalDetail id={ARR} />);
    expect(await screen.findByRole("link", { name: "Receive goods" })).toBeInTheDocument();
    a.unmount();

    renderAs(<ReceiptDetail id={draft.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Post this receipt" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Post this receipt" }));
    await waitFor(async () => expect((await receiptRepo.get(draft.id))!.status).toBe("posted"));
    expect((await receiptRepo.get(draft.id))!.arrivalId).toBe(ARR);
    expect(arrivalStatus(arrival, await allReceipts())).toBe("received");
  });
});

describe("two receipts for one arrival (recorded behaviour: nothing stops a second one)", () => {
  it("both drafts link the arrival; posting one makes it received; the other still shows the link", async () => {
    const first = await submitForm(`po=${PO}&arrival=${ARR}`, "Save as draft");
    const second = await submitForm(`po=${PO}&arrival=${ARR}`, "Save as draft");
    expect(first.arrivalId).toBe(ARR);
    expect(second.arrivalId).toBe(ARR);
    // Not asserted: both may get the same GRN number if the form is submitted before its receipts list loads (pre-existing).
    const arrival = (await arrivalRepo.get(ARR))!;
    expect(arrivalStatus(arrival, await allReceipts())).toBe("arrived");

    const d = renderAs(<ReceiptDetail id={first.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Post this receipt" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Post this receipt" }));
    await waitFor(async () => expect((await receiptRepo.get(first.id))!.status).toBe("posted"));
    d.unmount();
    expect(arrivalStatus(arrival, await allReceipts())).toBe("received");

    renderAs(<ReceiptDetail id={second.id} />);
    expect(await screen.findByRole("link", { name: "ARR-000002" })).toHaveAttribute("href", `/warehouse/arrivals/view?id=${ARR}`);
    expect((await receiptRepo.get(second.id))!.status).toBe("draft");
  });
});

describe("old data", () => {
  it("every seed receipt parses (with the store's timestamps) and none carries an arrival", () => {
    expect(seed.length).toBeGreaterThan(0);
    for (const r of seed) {
      const parsed = ReceiptSchema.safeParse({ ...r, createdAt: "t", updatedAt: "t" });
      expect(parsed.success, (r as { id: string }).id).toBe(true);
      expect(parsed.success && parsed.data.arrivalId).toBeUndefined();
    }
  });

  it.each([["rcp-000001"], ["rcp-000016"], ["rcp-000017"]])("seed receipt %s shows no Arrival row, no warning and no 'undefined'", async (id) => {
    renderAs(<ReceiptDetail id={id} />);
    const rc = (await receiptRepo.get(id))!;
    await screen.findAllByText(rc.number);
    expect(screen.queryByText("Arrival")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("a receipt pointing at an arrival that no longer exists renders without the row or warning", async () => {
    const [rc] = await allReceipts();
    await receiptRepo.update(rc.id, { arrivalId: "arr-gone" } as never);
    renderAs(<ReceiptDetail id={rc.id} />);
    await screen.findAllByText(rc.number);
    await waitFor(() => expect(screen.queryByText("Arrival")).toBeNull());
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined/);
  });
});

describe("receipt detail for a complete arrival", () => {
  it("links the arrival but shows no missing-documents warning when all seven are in hand", async () => {
    const [rc] = await allReceipts();
    await receiptRepo.update(rc.id, { arrivalId: ARR } as never);
    renderAs(<ReceiptDetail id={rc.id} />);
    expect(await screen.findByRole("link", { name: "ARR-000002" })).toHaveAttribute("href", `/warehouse/arrivals/view?id=${ARR}`);
    expect(screen.getByText("Arrival")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("the warning lists every missing document of a partial arrival in list order", async () => {
    const [rc] = await allReceipts();
    await receiptRepo.update(rc.id, { arrivalId: "arr-seed-1" } as never);
    renderAs(<ReceiptDetail id={rc.id} />);
    expect(await screen.findByRole("status")).toHaveTextContent("Documents still missing for ARR-000001: Certificate of origin, Inspection certificate.");
  });
});

describe("arrivals list after posting", () => {
  it("Received goes 0 -> 1, Waiting 3 -> 2, and Receive goods disappears for that arrival", async () => {
    const before = renderAs(<ArrivalsList />);
    await screen.findByText("ARR-000002");
    expect(screen.getByRole("radio", { name: "Received 0" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Waiting to receive 3" })).toBeInTheDocument();
    before.unmount();

    await submitForm(`po=${PO}&arrival=${ARR}`, "Post this receipt");

    const after = renderAs(<ArrivalsList />);
    await screen.findByText("ARR-000002");
    await waitFor(() => expect(screen.getByRole("radio", { name: "Received 1" })).toBeInTheDocument());
    expect(screen.getByRole("radio", { name: "Waiting to receive 2" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "All 3" })).toBeInTheDocument();
    after.unmount();

    renderAs(<ArrivalDetail id={ARR} />);
    await screen.findAllByText("ARR-000002");
    expect(screen.queryByRole("link", { name: "Receive goods" })).toBeNull();
  });
});

describe("roles", () => {
  it.each([["usr-meera"], ["usr-kabir"], ["usr-farah"], ["usr-priya"], ["usr-neha"], ["usr-anil"]])(
    "%s following a Receive goods link cannot record, and nothing is saved",
    async (user) => {
      const before = (await forPo(PO)).length;
      nav.search = `po=${PO}&arrival=${ARR}`;
      renderAs(<ReceiptForm />, user);
      expect(await screen.findByText("Only warehouse, sourcing or the founder can record a delivery.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Post this receipt" })).toBeNull();
      expect(await forPo(PO)).toHaveLength(before);
    },
  );

  it.each([["usr-rajesh"], ["usr-aditi"]])("%s posts with the arrival kept", async (user) => {
    const rc = await submitForm(`po=${PO}&arrival=${ARR}`, "Post this receipt", user);
    expect(rc.arrivalId).toBe(ARR);
  });
});
