import { localToday } from "@enzi/domain/dates";
import { toast } from "@enzi/ui";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "../purchase-orders/test-utils";
import { returnRepo } from "./data";
import { ReturnDetail } from "./return-detail";
import { ReturnList } from "./return-list";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const R4 = "Settled by a payment run, by applying it to an invoice, or by a refund (Money › Payables › Open credits).";
const ACTION = "Record a supplier credit note";
const toastsWith = (text: string) => vi.mocked(toast).mock.calls.filter((c) => c[0] === text).length;
const settle = () => new Promise((r) => setTimeout(r, 50));

/** A date `days` away from today, as yyyy-mm-dd in local time. */
const shift = (days: number) => {
  const [y, m, d] = localToday().split("-").map(Number);
  const t = new Date(y!, m! - 1, d! + days);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});

let list: { unmount: () => void };
const open = async (userId?: string) => {
  list = renderAs(<ReturnList />, userId);
  fireEvent.click(await screen.findByRole("button", { name: ACTION }));
  return await screen.findByRole("dialog");
};
const pick = (d: HTMLElement, supplierId: string) => fireEvent.change(within(d).getByLabelText("Supplier"), { target: { value: supplierId } });
const set = (d: HTMLElement, label: string, value: string) => fireEvent.change(within(d).getByLabelText(label), { target: { value } });
const fill = (d: HTMLElement, ref: string, amount: string, date?: string) => {
  set(d, "Supplier's credit note number", ref);
  set(d, "Amount", amount);
  if (date !== undefined) set(d, "Credit note date", date);
};
const save = (d: HTMLElement) => fireEvent.click(within(d).getByRole("button", { name: "Save" }));
const radios = (d: HTMLElement) => within(d).queryAllByRole("radio").map((r) => r.closest("label")?.textContent ?? "");

describe("dialog proposals (R3 proposeNotes, §4)", () => {
  it("a supplier with only goods returns gets the no-open-notes line and no radios; no supplier shows no list", async () => {
    const d = await open();
    expect(within(d).queryByText("No open notes for this supplier.")).not.toBeInTheDocument();
    expect(radios(d)).toHaveLength(0);
    pick(d, "sup-kavya"); // GRT-000001 only
    expect(await within(d).findByText("No open notes for this supplier.")).toBeInTheDocument();
    expect(radios(d)).toHaveLength(0);
  });

  it("PackCraft lists CNR-000001 only: settled CNR-000002 and settled GRT-000002 are not proposed", async () => {
    const d = await open();
    pick(d, "sup-packcraft");
    await within(d).findByRole("radio", { name: /CNR-000001/ });
    expect(radios(d)).toEqual([expect.stringMatching(/^CNR-000001 · ₹991\.20 · raised /)]);
  });

  it("oldest first with no amount; the exact amount moves to the top with '· amounts agree' on it alone", async () => {
    await returnRepo.update("ret-cnr-2", { status: "acknowledged" }); // raised 2026-11-10, ₹4,956.00
    const d = await open();
    pick(d, "sup-packcraft");
    await within(d).findByRole("radio", { name: /CNR-000001/ });
    let r = radios(d);
    expect(r[0]).toMatch(/^CNR-000002/);
    expect(r[1]).toMatch(/^CNR-000001/);
    expect(r.join("|")).not.toMatch(/amounts agree/);
    set(d, "Amount", "991.20");
    await waitFor(() => expect(radios(d)[0]).toMatch(/^CNR-000001 .* · amounts agree$/));
    r = radios(d);
    expect(r[1]).toMatch(/^CNR-000002/);
    expect(r[1]).not.toMatch(/amounts agree/);
    set(d, "Amount", "991.21"); // one paisa off: no marker, back to oldest first
    await waitFor(() => expect(radios(d)[0]).toMatch(/^CNR-000002/));
    expect(radios(d).join("|")).not.toMatch(/amounts agree/);
  });

  it("a EUR supplier is proposed in EUR, and the toast names the note", async () => {
    const d = await open();
    pick(d, "sup-valbiella");
    fill(d, "VB-CN-12", "6510");
    fireEvent.click(await within(d).findByRole("radio", { name: /^DN-000002 · €6,510\.00 · raised .* · amounts agree$/ }));
    save(d);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("VB-CN-12 recorded on DN-000002."));
    expect((await returnRepo.get("ret-dn-2"))?.supplierCredit).toEqual({ ref: "VB-CN-12", date: localToday(), amount: 6510 });
  });
});

describe("R3 refusals in the dialog keep the form and save nothing", () => {
  it("Save with no note chosen asks for one", async () => {
    const d = await open();
    pick(d, "sup-shree");
    fill(d, "ST-CN-0045", "195300");
    save(d);
    expect(await within(d).findByText("Choose the note this credit note is for.")).toBeInTheDocument();
    expect((await returnRepo.get("ret-dn-1"))?.supplierCredit).toBeUndefined();
  });

  it.each([
    ["one paisa over", "195300.01", "ST-CN-0045 is for ₹1,95,300.01; DN-000001 asks for ₹1,95,300.00. Record it only when the amounts agree."],
    ["one paisa under", "195299.99", "ST-CN-0045 is for ₹1,95,299.99; DN-000001 asks for ₹1,95,300.00. Record it only when the amounts agree."],
  ])("amount %s is refused with the R3 sentence; the fields stay filled", async (_n, amount, sentence) => {
    const d = await open();
    pick(d, "sup-shree");
    fill(d, "ST-CN-0045", amount);
    fireEvent.click(await within(d).findByRole("radio", { name: /DN-000001/ }));
    save(d);
    expect(await within(d).findByText(sentence)).toBeInTheDocument();
    expect(within(d).getByLabelText("Supplier's credit note number")).toHaveValue("ST-CN-0045");
    expect(within(d).getByLabelText("Amount")).toHaveValue(amount);
    expect(within(d).getByRole("radio", { name: /DN-000001/ })).toBeChecked();
    expect(screen.getByRole("dialog")).toBe(d);
    const saved = await returnRepo.get("ret-dn-1");
    expect(saved?.supplierCredit).toBeUndefined();
    expect(saved?.status).toBe("raised");
    expect(toast).not.toHaveBeenCalled();
    set(d, "Amount", "195300"); // editing clears the error
    await waitFor(() => expect(within(d).queryByText(sentence)).not.toBeInTheDocument());
  });

  it("the date field defaults to today and has max = today; tomorrow and an impossible date are refused, today is saved", async () => {
    const d = await open();
    const date = within(d).getByLabelText("Credit note date");
    expect(date).toHaveAttribute("max", localToday());
    expect(date).toHaveValue(localToday());
    pick(d, "sup-packcraft");
    fill(d, "PC-CN-0077", "991.20", shift(1));
    fireEvent.click(await within(d).findByRole("radio", { name: /CNR-000001/ }));
    save(d);
    expect(await within(d).findByText("The credit note date cannot be after today.")).toBeInTheDocument();
    expect((await returnRepo.get("ret-cnr-1"))?.supplierCredit).toBeUndefined();
    set(d, "Credit note date", localToday());
    save(d);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("PC-CN-0077 recorded on CNR-000001."));
    expect((await returnRepo.get("ret-cnr-1"))?.supplierCredit?.date).toBe(localToday());
  });

  it.each(["pc/cn/0077", "PC.CN.0077", "pc_cn 0077", "PCCN0077"])("duplicate %j of the same supplier's PC-CN-0077 is refused", async (ref) => {
    await returnRepo.update("ret-cnr-2", { supplierCredit: { ref: "PC-CN-0077", date: "2026-11-30", amount: 4956 } });
    const d = await open();
    pick(d, "sup-packcraft");
    fill(d, ref, "991.20");
    fireEvent.click(await within(d).findByRole("radio", { name: /CNR-000001/ }));
    save(d);
    expect(await within(d).findByText("This supplier credit note number is already recorded.")).toBeInTheDocument();
    expect((await returnRepo.get("ret-cnr-1"))?.supplierCredit).toBeUndefined();
    expect(toast).not.toHaveBeenCalled();
  });

  it("the same number from another supplier is allowed", async () => {
    await returnRepo.update("ret-dn-2", { status: "acknowledged", supplierCredit: { ref: "ST-CN-0045", date: "2026-12-10", amount: 6510 } });
    const d = await open();
    pick(d, "sup-shree");
    fill(d, "ST-CN-0045", "195300");
    fireEvent.click(await within(d).findByRole("radio", { name: /DN-000001/ }));
    save(d);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("ST-CN-0045 recorded on DN-000001."));
  });

  it("the note was settled or credited elsewhere after the dialog opened: the stored note wins", async () => {
    const d = await open();
    pick(d, "sup-packcraft");
    fill(d, "PC-CN-0077", "991.20");
    fireEvent.click(await within(d).findByRole("radio", { name: /CNR-000001/ }));
    await returnRepo.update("ret-cnr-1", { supplierCredit: { ref: "PC-CN-0070", date: "2026-12-01", amount: 991.2 } });
    save(d);
    expect(await within(d).findByText("CNR-000001 already has the supplier's credit note PC-CN-0070.")).toBeInTheDocument();
    await returnRepo.update("ret-cnr-1", { supplierCredit: undefined, status: "settled" });
    save(d);
    expect(await within(d).findByText("CNR-000001 is settled; nothing is left to credit.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("save once, then the detail (R3 effect, R4)", () => {
  it("three fast clicks on Save record one credit and one history line", async () => {
    const d = await open();
    pick(d, "sup-shree");
    fill(d, "ST-CN-0045", "195300");
    fireEvent.click(await within(d).findByRole("radio", { name: /DN-000001/ }));
    const btn = within(d).getByRole("button", { name: "Save" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("ST-CN-0045 recorded on DN-000001."));
    await settle();
    expect(toastsWith("ST-CN-0045 recorded on DN-000001.")).toBe(1);
    expect(toast).toHaveBeenCalledTimes(1);
    const saved = await returnRepo.get("ret-dn-1");
    expect(saved?.history).toHaveLength(2);
    expect(saved?.history.at(-1)?.text).toMatch(/ recorded the supplier's credit note ST-CN-0045 for ₹1,95,300\.00\.$/);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("a credited CNR shows the Supplier credit note row and the R4 text, with no Mark as settled", async () => {
    const d = await open();
    pick(d, "sup-packcraft");
    fill(d, "  PC-CN-0077  ", "991.2");
    fireEvent.click(await within(d).findByRole("radio", { name: /CNR-000001/ }));
    save(d);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("PC-CN-0077 recorded on CNR-000001."));
    list.unmount();
    renderAs(<ReturnDetail id="ret-cnr-1" />);
    expect(await screen.findByText("Supplier credit note")).toBeInTheDocument();
    expect(screen.getByText(/^PC-CN-0077 · .+ · ₹991/)).toBeInTheDocument();
    expect(screen.getByText(R4)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as settled" })).not.toBeInTheDocument();
  });

  it("an uncredited CNR and a goods return keep Mark as settled and show no R4 text or credit row", async () => {
    const a = renderAs(<ReturnDetail id="ret-cnr-1" />);
    expect(await screen.findByRole("button", { name: "Mark as settled" })).toBeInTheDocument();
    expect(screen.queryByText(R4)).not.toBeInTheDocument();
    expect(screen.queryByText("Supplier credit note")).not.toBeInTheDocument();
    a.unmount();
    renderAs(<ReturnDetail id="ret-grt-1" />, "usr-farah");
    expect(await screen.findByRole("button", { name: "Mark as settled" })).toBeInTheDocument();
    expect(screen.queryByText(R4)).not.toBeInTheDocument();
  });

  it("a raised DN still offers acknowledge, not the R4 text", async () => {
    renderAs(<ReturnDetail id="ret-dn-2" />);
    expect(await screen.findByRole("button", { name: "Supplier acknowledged it" })).toBeInTheDocument();
    expect(screen.queryByText(R4)).not.toBeInTheDocument();
  });
});

describe("who sees Record a supplier credit note (return.settle)", () => {
  it.each(["usr-sujith", "usr-aditi", "usr-farah"])("%s (founder, sourcing, finance) sees it", async (userId) => {
    renderAs(<ReturnList />, userId);
    expect(await screen.findByRole("button", { name: ACTION })).toBeInTheDocument();
  });

  it.each(["usr-rajesh", "usr-meera", "usr-kabir", "usr-anil"])("%s does not see it", async (userId) => {
    renderAs(<ReturnList />, userId);
    await screen.findByRole("link", { name: "DN-000001" });
    expect(screen.queryByRole("button", { name: ACTION })).not.toBeInTheDocument();
  });

  it("warehouse can raise a note but not record a supplier credit", async () => {
    renderAs(<ReturnList />, "usr-rajesh");
    expect(await screen.findByRole("link", { name: "New return or note" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: ACTION })).not.toBeInTheDocument();
  });
});
