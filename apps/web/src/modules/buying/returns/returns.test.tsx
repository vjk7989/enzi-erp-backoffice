import { toast } from "@enzi/ui";
import { ReturnNoteSchema, returnProblems } from "@enzi/domain/procurement/return-note";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import seed from "@/src/data/seed/buying/returns.json";
import pos from "@/src/data/seed/buying/purchase-orders.json";
import { renderAs } from "../purchase-orders/test-utils";
import { returnRepo } from "./data";
import { ReturnDetail } from "./return-detail";
import { ReturnForm } from "./return-form";
import { ReturnList } from "./return-list";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  search = "";
});

describe("returns seed", () => {
  it("is valid, unique, and points at real orders and lines; PO-IN-000212 has no note (it is the open case)", () => {
    expect(seed).toHaveLength(6);
    expect(new Set(seed.map((s) => s.number)).size).toBe(6);
    for (const s of seed) {
      const note = ReturnNoteSchema.parse({ ...s, ...stamp });
      const po = pos.find((p) => p.id === s.poId)!;
      expect(po, s.number).toBeDefined();
      expect(po.supplierId).toBe(s.supplierId);
      for (const l of s.lines) expect(po.lines.some((pl) => pl.id === l.poLineId), s.number).toBe(true);
      expect(note.history.length).toBeGreaterThan(0);
    }
    expect(seed.some((s) => s.poId === "po-in-000212")).toBe(false);
  });

  it("every seeded note is within its order's limits", () => {
    const notes = seed.map((s) => ReturnNoteSchema.parse({ ...s, ...stamp }));
    for (const n of notes) {
      const po = pos.find((p) => p.id === n.poId)! as never;
      expect(returnProblems(n, po, undefined, notes), n.number).toEqual([]);
    }
  });
});

describe("ReturnList", () => {
  it("lists notes and filters by type and status", async () => {
    renderAs(<ReturnList />);
    expect(await screen.findByRole("link", { name: "DN-000001" })).toHaveAttribute("href", "/buying/returns/view?id=ret-dn-1");
    fireEvent.click(screen.getByRole("radio", { name: "Goods returns" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "DN-000001" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "GRT-000001" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Settled" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "GRT-000001" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "GRT-000002" })).toBeInTheDocument();
  });

  it("says how many are waiting and hides the new button from the designer", async () => {
    renderAs(<ReturnList />, "usr-kabir");
    expect(await screen.findByText(/4 notes are still waiting to be settled/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "New return or note" })).not.toBeInTheDocument();
  });
});

describe("ReturnDetail", () => {
  it("shows lines, amount and the order link for DN-000001, and acknowledges it", async () => {
    renderAs(<ReturnDetail id="ret-dn-1" />);
    expect((await screen.findAllByText(/₹1,95,300/)).length).toBeGreaterThan(0);
    expect(await screen.findByRole("link", { name: "PO-IN-000208" })).toHaveAttribute("href", "/buying/purchase-orders/view?id=po-in-000208");
    fireEvent.click(screen.getByRole("button", { name: "Supplier acknowledged it" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("DN-000001 is acknowledged by the supplier."));
    expect((await returnRepo.get("ret-dn-1"))?.status).toBe("acknowledged");
    // FQ10/R4: an acknowledged DN shows the R4 text instead of "Mark as settled"
    expect(await screen.findByText("Settled by a payment run, by applying it to an invoice, or by a refund (Money › Payables › Open credits).")).toBeInTheDocument();
  });

  it("settles only after a confirmation", async () => {
    renderAs(<ReturnDetail id="ret-grt-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as settled" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Mark as settled" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("GRT-000001 is settled."));
    expect((await returnRepo.get("ret-grt-1"))?.status).toBe("settled");
  });

  it("offers no action once settled or to a role that cannot settle", async () => {
    const { unmount } = renderAs(<ReturnDetail id="ret-grt-2" />);
    await screen.findByText("GRT-000002");
    expect(screen.queryByRole("button", { name: /settled|acknowledged/ })).not.toBeInTheDocument();
    unmount();
    renderAs(<ReturnDetail id="ret-dn-1" />, "usr-meera");
    await screen.findByText("DN-000001");
    expect(screen.queryByRole("button", { name: "Supplier acknowledged it" })).not.toBeInTheDocument();
  });

  it("says so when the note does not exist", async () => {
    renderAs(<ReturnDetail id="nope" />);
    expect(await screen.findByText("We could not find this note.")).toBeInTheDocument();
  });
});

describe("ReturnForm", () => {
  it("prefills the 212 shortfall: 120 m × ₹312 + 5% = ₹39,312, then raises a credit note request", async () => {
        search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    const qty = await screen.findByLabelText("Quantity for Single jersey 180 gsm in Ember");
    expect(qty).toHaveValue("120");
    expect(screen.getByText("₹39,312")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Why is this being raised?"), { target: { value: "120 m did not arrive." } });
    fireEvent.click(screen.getByRole("button", { name: "Raise credit note request" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/buying\/returns\//)));
    const made = (await returnRepo.list({ pageSize: 500 })).items.find((n) => n.number === "CNR-000002".replace("2", "3"));
    expect(made).toMatchObject({ type: "credit-note-request", poId: "po-in-000212", status: "raised", fxRate: 1 });
    expect(made?.lines[0]).toMatchObject({ qty: 120, rate: 312, taxPct: 5 });
    expect(toast).toHaveBeenCalledWith("CNR-000003 is raised.");
  });

  it("prefills the reason from the shortfall, and the user can edit it", async () => {
    await returnRepo.remove("ret-dn-1");
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    const reason = await screen.findByLabelText("Why is this being raised?");
    await waitFor(() => expect(reason).toHaveValue("120 m of Single jersey 180 gsm in Ember did not arrive on PO-IN-000212."));
    fireEvent.change(reason, { target: { value: "Edited." } });
    fireEvent.change(screen.getByLabelText("Quantity for Single jersey 180 gsm in Ember"), { target: { value: "100" } });
    expect(reason).toHaveValue("Edited.");
  });

  it("prefills the reason for a goods return from the receipt, and it is still required", async () => {
    search = "receipt=rcp-000001";
    renderAs(<ReturnForm />);
    const reason = await screen.findByLabelText("Why is this being raised?");
    expect(reason).toHaveValue("Returning goods received on GRN-000001.");
    fireEvent.change(reason, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Raise goods return" }));
    expect(await screen.findByText("Say why")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("starts with no reason when the order is opened without kind=short", async () => {
    await returnRepo.remove("ret-dn-1");
    search = "po=po-in-000212";
    renderAs(<ReturnForm />);
    expect(await screen.findByLabelText("Why is this being raised?")).toHaveValue("");
  });

  it("refuses a quantity above the shortfall and a missing reason", async () => {
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    const qty = await screen.findByLabelText("Quantity for Single jersey 180 gsm in Ember");
    fireEvent.change(screen.getByLabelText("Why is this being raised?"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Raise credit note request" }));
    expect(await screen.findByText("Say why")).toBeInTheDocument();
    fireEvent.change(qty, { target: { value: "121" } });
    fireEvent.change(screen.getByLabelText("Why is this being raised?"), { target: { value: "Because" } });
    fireEvent.click(screen.getByRole("button", { name: "Raise credit note request" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/at most 120 m can be claimed, not 121/);
    expect(push).not.toHaveBeenCalled();
  });

  it("starts a goods return of the received quantity from ?receipt=", async () => {
    search = "receipt=rcp-000001";
    renderAs(<ReturnForm />);
    expect(await screen.findByLabelText("Quantity for Single jersey 180 gsm in Ember")).toHaveValue("1080");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("New goods return for PO-IN-000212");
  });

  it("says nothing is left when the shortfall is already covered by a debit note or credit note request", async () => {
    search = "po=po-in-000208&kind=short";
    renderAs(<ReturnForm />);
    expect(await screen.findByText(/Nothing is short on this order, or it is already covered/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Raise credit note request" })).toBeDisabled();
  });

  it("asks which order when none is given, and refuses unknown ones", async () => {
    const { unmount } = renderAs(<ReturnForm />);
    expect(await screen.findByText("Which order is this about?")).toBeInTheDocument();
    unmount();
    search = "po=nope";
    renderAs(<ReturnForm />);
    expect(await screen.findByText("We can't find that purchase order.")).toBeInTheDocument();
  });

  it("is closed to the designer", async () => {
    renderAs(<ReturnForm />, "usr-kabir");
    expect(await screen.findByText(/Only sourcing, finance, the warehouse or the founder/)).toBeInTheDocument();
  });
});
