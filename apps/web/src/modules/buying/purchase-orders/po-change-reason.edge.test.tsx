import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PurchaseOrderForm } from "./po-form";
import { renderAs } from "./test-utils";

/* Edge cases for E34.3 on screen: the reason field on the form, and the reason on the order page. */

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const SENT = "po-in-000218"; // 800 x 340, due 2026-12-30
const DRAFT = "po-in-000219";
const REFUSED = "A few fields need another look before this can be saved.";

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.restoreAllMocks());

const why = () => screen.getByRole("combobox", { name: "Why is it changing?" });
const pickWhy = async (option: string) => {
  fireEvent.pointerDown(why(), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
const stored = async (id = SENT) => (await poRepo.get(id))!;

describe("edge: the reason on the form", () => {
  it("a draft shows no reason field and saves without one", async () => {
    renderAs(<PurchaseOrderForm id={DRAFT} />, "usr-aditi");
    await screen.findByLabelText("Due date, line 1");
    expect(screen.queryByText("Why is it changing?")).toBeNull();
    expect(screen.queryByText(/^Note on the change/)).toBeNull();
    fill("Due date, line 1", "2027-01-20");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await stored(DRAFT)).lines[0].dueDate).toBe("2027-01-20");
    expect((await stored(DRAFT)).amendments).toBeUndefined();
  });

  it("no reason, then Other with a blank note: each is refused beside its field and writes nothing; with a note it saves", async () => {
    const before = await stored();
    renderAs(<PurchaseOrderForm id={SENT} />, "usr-aditi");
    await screen.findByLabelText("Due date, line 1");
    fill("Due date, line 1", "2027-01-08");
    save();
    expect(await screen.findByText("Choose a reason")).toBeInTheDocument();
    await pickWhy("Other");
    fill("Note on the change (required)", "   ");
    save();
    expect(await screen.findByText("Add a note when the reason is Other")).toBeInTheDocument();
    expect(screen.queryByText("Choose a reason")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(await stored()).toEqual(before);

    fill("Note on the change (required)", " Port strike ");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const po = await stored();
    expect(po.status).toBe("sent");
    expect(po.amendments?.map((a) => [a.field, a.from, a.to, a.reason, a.note])).toEqual([["Line 1 due date", "2026-12-30", "2027-01-08", "other", "Port strike"]]);
    expect(po.history[0].text).toBe("Changed the order (revision 1): Other (Port strike)");
    expect(po.history.slice(1)).toEqual(before.history);
  });

  it("a refused field and a write that fails both keep the reason and note", async () => {
    renderAs(<PurchaseOrderForm id={SENT} />, "usr-aditi");
    await screen.findByLabelText("Quantity, line 1");
    await pickWhy("Our need changed");
    fill("Note on the change", "Fewer tops");
    fill("Quantity, line 1", "0");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(REFUSED));
    expect(why()).toHaveTextContent("Our need changed");
    expect(screen.getByLabelText("Note on the change")).toHaveValue("Fewer tops");

    fill("Quantity, line 1", "700");
    const update = vi.spyOn(poRepo, "update").mockRejectedValueOnce(new Error("Disk is away"));
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Disk is away"));
    expect(update).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    expect((await stored()).lines[0].qty).toBe(800);
    expect(why()).toHaveTextContent("Our need changed");
    expect(screen.getByLabelText("Note on the change")).toHaveValue("Fewer tops");

    await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled());
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await stored()).amendments).toMatchObject([{ field: "Line 1 quantity", to: "700", reason: "need-changed", note: "Fewer tops" }]);
  });

  it.each(["usr-meera", "usr-farah"])("%s cannot change a sent order, so is asked for no reason", async (user) => {
    renderAs(<PurchaseOrderForm id={SENT} />, user);
    expect(await screen.findByText("Only sourcing or the founder can raise or change purchase orders.")).toBeInTheDocument();
    expect(screen.queryByText("Why is it changing?")).toBeNull();
  });
});

describe("edge: the reason on the order page", () => {
  it("shows reason and note beside each change and in the history; a change stored before reasons shows none", async () => {
    const at = "2026-12-09T10:00:00.000Z";
    const base = { at, by: "Sujith" };
    await poRepo.update(SENT, {
      revision: 3,
      amendments: [
        { ...base, version: 3, field: "Line 1 due date", from: "2026-12-12", to: "2026-12-20", reason: "supplier-asked" },
        { ...base, version: 2, field: "Line 1 quantity", from: "900", to: "800", reason: "other", note: "Short of yarn" },
        { ...base, version: 1, field: "Line 1 rate", from: "330", to: "340" },
      ],
      history: [{ ...base, text: "Changed the order (revision 3): Supplier asked" }],
    });
    renderAs(<PurchaseOrderDetail id={SENT} />);
    const rows = within(await screen.findByLabelText("Amendments")).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(/^Revision 3 · Line 1 due date 2026-12-12 → 2026-12-20 · Supplier asked · Sujith · /);
    expect(rows[1]).toMatch(/^Revision 2 · Line 1 quantity 900 → 800 · Other \(Short of yarn\) · Sujith · /);
    expect(rows[2]).toMatch(/^Revision 1 · Line 1 rate 330 → 340 · Sujith · /);
    expect(screen.getByText(/^Changed the order \(revision 3\): Supplier asked · Sujith$/)).toBeInTheDocument();
  });
});
