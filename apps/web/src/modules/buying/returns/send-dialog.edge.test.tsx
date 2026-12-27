// E31.2 edges: the "Mark as sent" dialog on a raised goods return. The sending rules themselves are tested in send-return.edge.test.ts.
import { localToday } from "@enzi/domain/dates";
import { onHand, ownerChange, type NewMovement } from "@enzi/domain/stock/ledger";
import { formatDate, toast } from "@enzi/ui";
import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { materialRepo } from "../materials/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "../receipts/data";
import { returnRepo } from "./data";
import { ReturnDetail } from "./return-detail";
import { ReturnList } from "./return-list";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const ID = "ret-grt-1"; // 40 m of navy twill, received at Bhiwandi (rcp-000007); the seeds hold no stock of it
const FAB = "mat-twl-navy";
const FAB_NAME = "Cotton twill 240 gsm · Navy";
const TEE = "mat-gar-pace-tee";
const BHIWANDI = "loc-bhiwandi";
const HQ = "loc-hq";
const NONE_HERE = "There is no stock of these goods here. Choose another place.";
const CLEARED = "These goods were cleared to ENZI India, so they cannot go back on this order.";

const opening = (qty: number, o: Partial<NewMovement> = {}): NewMovement => ({
  skuId: FAB, locationId: BHIWANDI, ownerId: "co-in", state: "rejected", qty, kind: "opening", refId: "edge", at: "2026-12-10T00:00:00.000Z", by: "x", ...o,
});
const line = (qty: number, materialId = FAB, uom: "m" | "pcs" = "m") => ({ materialId, description: "Goods", qty, uom, rate: 100, taxPct: 5 });
const ledger = async () => (await ledgerRepo.list({ pageSize: 1_000_000 })).items;
const sends = async () => (await ledger()).filter((m) => m.kind === "supplier-return" && m.refId === ID);
const note = async () => (await returnRepo.get(ID))!;

type Dialog = ReturnType<typeof within>;
const open = async (): Promise<Dialog> => {
  renderAs(<ReturnDetail id={ID} />);
  fireEvent.click(await screen.findByRole("button", { name: "Mark as sent" }));
  const d = within(await screen.findByRole("dialog"));
  await d.findByRole("combobox", { name: "Place" });
  return d;
};
const place = (d: Dialog) => d.getByRole("combobox", { name: "Place" });
const choose = async (d: Dialog, name: string) => {
  fireEvent.keyDown(place(d), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name }));
  await waitFor(() => expect(place(d)).toHaveTextContent(name));
};
const values = (d: Dialog) => d.queryAllByRole("textbox").map((b: HTMLElement) => (b as HTMLInputElement).value);
const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } });
const sendButton = (d: Dialog) => d.getByRole("button", { name: "Send" });
const send = (d: Dialog) => fireEvent.click(sendButton(d));
const isSent = () => waitFor(async () => expect((await note()).status).toBe("sent"));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(async () => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  await returnRepo.update(ID, { status: "raised" });
});
afterEach(() => vi.restoreAllMocks());

describe("the place", () => {
  it("is the receipt's place first, even when only another place has the stock", async () => {
    await ledgerRepo.append([opening(50, { locationId: HQ })]);
    const d = await open();
    expect(place(d)).toHaveTextContent("Bhiwandi warehouse");
    expect(d.getByText(NONE_HERE)).toBeInTheDocument();
    expect(sendButton(d)).toBeDisabled();
    await choose(d, "ENZI head office Mumbai");
    expect(d.queryByText(NONE_HERE)).toBeNull();
    expect(values(d)).toEqual(["40"]);
    expect(sendButton(d)).toBeEnabled();
  });

  it("without a receipt it is the first place with stock that may leave, not one that only has waiting stock", async () => {
    await returnRepo.update(ID, { receiptId: undefined });
    await ledgerRepo.append([
      opening(50, { locationId: HQ, state: "awaiting-inspection" }),
      opening(50, { locationId: "loc-sg", ownerId: "co-sg" }),
      opening(12, { locationId: "loc-store-khan" }),
    ]);
    const d = await open();
    expect(place(d)).toHaveTextContent("Delhi Khan Market store");
    expect(d.getByText("12 of 40 m raised")).toBeInTheDocument();
  });

  it("changing it drops what was typed and the refusal, and the goods leave from the place chosen last", async () => {
    await ledgerRepo.append([opening(50), opening(20, { locationId: HQ })]);
    const d = await open();
    type(d.getByRole("textbox"), "51");
    send(d);
    await d.findByRole("alert");
    await choose(d, "ENZI head office Mumbai");
    expect(d.queryByRole("alert")).toBeNull();
    expect(values(d)).toEqual(["20"]);
    expect(d.getByText("20 of 40 m raised")).toBeInTheDocument();
    await choose(d, "Bhiwandi warehouse");
    expect(values(d)).toEqual(["40"]);
    await choose(d, "ENZI head office Mumbai");
    send(d);
    await isSent();
    expect((await sends()).map((m) => [m.locationId, m.qty])).toEqual([[HQ, -20]]);
  });

  it("no stock anywhere and no receipt: says so and cannot send", async () => {
    await returnRepo.update(ID, { receiptId: undefined });
    const d = await open();
    expect(d.getByText(NONE_HERE)).toBeInTheDocument();
    expect(d.queryByRole("textbox")).toBeNull();
    expect(sendButton(d)).toBeDisabled();
  });
});

describe("the quantities", () => {
  it("prefills rejected, held, then ready; an empty box is zero; a roll keeps its decimals", async () => {
    await ledgerRepo.append([
      opening(30, { state: "ready", binId: "A-01-01" }),
      opening(12.5, { state: "held", lotId: "R-2" }),
      opening(10.255, { lotId: "R-1" }),
      opening(99, { state: "reserved" }),
    ]);
    const d = await open();
    expect(values(d)).toEqual(["10.255", "12.5", "17.245"]);
    expect(d.getByText("40 of 40 m raised")).toBeInTheDocument();
    type(d.getByRole("textbox", { name: `Send ${FAB_NAME} Ready A-01-01` }), "");
    type(d.getByRole("textbox", { name: `Send ${FAB_NAME} Held R-2` }), "0.125");
    expect(d.getByText("10.38 of 40 m raised")).toBeInTheDocument();
    send(d);
    await isSent();
    expect((await sends()).map((m) => [m.lotId, m.qty])).toEqual([["R-1", -10.255], ["R-2", -0.125]]);
    expect((await note()).lines.map((l) => l.qty)).toEqual([10.38]);
  });

  it("letters, negative, over what is there, over what was raised and all zero each show a sentence and move nothing", async () => {
    await ledgerRepo.append([opening(50)]);
    const d = await open();
    const box = d.getByRole("textbox");
    const between = `${FAB_NAME}: send between 0 and 50.`;
    for (const [value, sentence] of [
      ["abc", between],
      ["-1", between],
      ["50.001", between],
      ["40.001", `${FAB_NAME}: that is 0.001 more than GRT-000001 returns.`],
      ["0", "Enter at least one quantity to send."],
      ["", "Enter at least one quantity to send."],
    ] as const) {
      type(box, value);
      expect(d.queryByRole("alert"), `typing ${value} clears the old sentence`).toBeNull();
      send(d);
      expect(await d.findByRole("alert"), value).toHaveTextContent(sentence);
      expect(box).toHaveValue(value);
      await waitFor(() => expect(sendButton(d)).toBeEnabled());
    }
    expect(await sends()).toEqual([]);
    expect((await note()).status).toBe("raised");
    type(box, "40"); // exactly what was raised
    send(d);
    await isSent();
  });

  it("garments show style, colour and size; part of a piece is refused by that name, never by the code", async () => {
    await returnRepo.update(ID, { receiptId: undefined, lines: [line(5, TEE, "pcs")] });
    await ledgerRepo.append([
      opening(3, { skuId: "sku-pace-tee-ember-xl", locationId: HQ }),
      opening(4, { skuId: "sku-pace-tee-ember-l", locationId: HQ, state: "held" }),
    ]);
    const d = await open();
    expect(values(d)).toEqual(["3", "2"]);
    const large = d.getByRole("textbox", { name: "Send Pace Tee · Ember L Held" });
    type(large, "1.5");
    send(d);
    expect(await d.findByRole("alert")).toHaveTextContent("Pace Tee · Ember · L: send whole pieces.");
    type(large, "3");
    send(d);
    await waitFor(() => expect(d.getByRole("alert")).toHaveTextContent(/^Pace Tee · Ember · X?L: that is 1 more than GRT-000001 returns\.$/));
    expect(screen.getByRole("dialog").textContent).not.toMatch(/sku-|mat-/);
  });

  it("names the right goods when one code is contained in another", async () => {
    const base = (await materialRepo.get(FAB))!;
    await materialRepo.createWithId(`${FAB}-2`, { ...base, name: "Wide twill" });
    await returnRepo.update(ID, { lines: [line(5), line(5, `${FAB}-2`)] });
    await ledgerRepo.append([opening(6), opening(7, { skuId: `${FAB}-2` })]);
    const d = await open();
    type(d.getByRole("textbox", { name: "Send Wide twill · Navy Rejected" }), "8");
    send(d);
    expect((await d.findByRole("alert")).textContent).toBe("Wide twill · Navy: send between 0 and 7.");
    type(d.getByRole("textbox", { name: "Send Wide twill · Navy Rejected" }), "5");
    type(d.getByRole("textbox", { name: `Send ${FAB_NAME} Rejected` }), "7");
    send(d);
    expect((await d.findByRole("alert")).textContent).toBe(`${FAB_NAME}: send between 0 and 6.`);
  });
});

describe("fabric ordered in metres and kept in kilos (E40.3)", () => {
  const JER = "mat-jer-ember";
  const L1 = "po-line-edge";
  /** 300 m received as 65.217 kg on the note's own order; 100 m of it raised, one roll rejected and two ready. */
  const plant = async (extra: Awaited<ReturnType<typeof note>>["lines"] = []) => {
    const { id: _, createdAt: _c, updatedAt: _u, ...like } = (await receiptRepo.get("rcp-000007"))!;
    const lines = [{ poLineId: L1, materialId: JER, uom: "m" as const, qty: 300, qc: "passed" as const, stock: { qty: 65.217, uom: "kg" as const } }];
    const receipt = await receiptRepo.create({ ...like, number: "GRN-009040", status: "posted", locationId: BHIWANDI, lines });
    await returnRepo.update(ID, { receiptId: receipt.id, lines: [{ ...line(100, JER), poLineId: L1 }, ...extra] });
    await ledgerRepo.append([
      opening(21.739, { skuId: JER, lotId: "E-1", refType: "receipt", refId: receipt.id }),
      opening(43.478, { skuId: JER, lotId: "E-2", state: "ready" }),
    ]);
  };
  const rejectedBox = (d: Dialog) => d.getByRole("textbox", { name: /Rejected E-1$/ });
  const readyBox = (d: Dialog) => d.getByRole("textbox", { name: /Ready E-2$/ });

  it("prefills kilos, totals in kg, refuses past the gap in kg, and a part send leaves the note in metres", async () => {
    await plant();
    const d = await open();
    expect([rejectedBox(d), readyBox(d)].map((b) => (b as HTMLInputElement).value)).toEqual(["21.739", "0"]);
    expect(d.getByText("21.739 of 21.739 kg raised")).toBeInTheDocument();
    type(readyBox(d), "0.003");
    send(d);
    expect(await d.findByRole("alert")).toHaveTextContent(/: that is 0\.003 kg more than GRT-000001 returns\.$/);
    expect(await sends()).toEqual([]);
    await waitFor(() => expect(sendButton(d)).toBeEnabled());
    type(readyBox(d), "0");
    type(rejectedBox(d), "10");
    expect(d.getByText("10 of 21.739 kg raised")).toBeInTheDocument();
    send(d);
    await isSent();
    expect((await sends()).map((m) => [m.lotId, m.qty])).toEqual([["E-1", -10]]);
    expect((await note()).lines).toMatchObject([{ qty: 46, uom: "m", rate: 100 }]);
  });

  it("names no unit when the lines are counted in different ones, or for garments", async () => {
    await plant([line(5)]); // 5 m of twill stays in metres
    await ledgerRepo.append([opening(5)]);
    let d = await open();
    expect(d.getByText("26.739 of 26.739 raised")).toBeInTheDocument();
    cleanup();
    await returnRepo.update(ID, { lines: [line(3, TEE, "pcs")] });
    await ledgerRepo.append([opening(3, { skuId: "sku-pace-tee-ember-l" })]);
    d = await open();
    expect(d.getByText("3 of 3 raised")).toBeInTheDocument();
  });
});

describe("sending", () => {
  it("a double click sends once and says so once", async () => {
    await ledgerRepo.append([opening(100)]);
    const d = await open();
    const button = sendButton(d);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await sends()).map((m) => m.qty)).toEqual([-40]);
    expect(vi.mocked(toast).mock.calls).toEqual([["GRT-000001 is sent."]]);
  });

  it("the stock cannot be written: a sentence, nothing moved, and the next try works", async () => {
    await ledgerRepo.append([opening(50)]);
    const d = await open();
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new Error("disk full"));
    send(d);
    expect(await d.findByRole("alert")).toHaveTextContent("The stock could not be written.");
    expect(await sends()).toEqual([]);
    await waitFor(() => expect(sendButton(d)).toBeEnabled());
    send(d);
    await isSent();
    expect((await sends()).map((m) => m.qty)).toEqual([-40]);
  });

  it("the note cannot be saved after the stock left: a sentence, and sending again finishes it without moving stock twice", async () => {
    await ledgerRepo.append([opening(100)]);
    const d = await open();
    vi.spyOn(returnRepo, "update").mockRejectedValueOnce(new Error("disk full"));
    send(d);
    await waitFor(async () => expect(await sends()).toHaveLength(1));
    await waitFor(() => expect(sendButton(d)).toBeEnabled());
    expect.soft(d.queryByRole("alert"), "a sentence says the send did not finish").not.toBeNull();
    send(d);
    await isSent();
    expect((await sends()).map((m) => m.qty)).toEqual([-40]);
  });

  it("a send that was half saved earlier says so and is finished from what left", async () => {
    await ledgerRepo.append([opening(50), opening(-35, { kind: "supplier-return", refId: ID })]);
    renderAs(<ReturnDetail id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as sent" }));
    const d = within(await screen.findByRole("dialog"));
    expect(await d.findByText("The stock for this note has already left. Send again to finish the note.")).toBeInTheDocument();
    expect(d.queryByRole("textbox")).toBeNull();
    send(d);
    await isSent();
    expect((await note()).lines[0]!.qty).toBe(35);
    expect(await sends()).toHaveLength(1);
  });

  it("stock taken by someone else while the dialog is open: refused, then the rows show what is left", async () => {
    await ledgerRepo.append([opening(50)]);
    const d = await open();
    await ledgerRepo.append([opening(-20, { kind: "adjustment" })]);
    expect(values(d)).toEqual(["40"]);
    send(d);
    expect(await d.findByRole("alert")).toHaveTextContent(`${FAB_NAME}: send between 0 and 30.`);
    await waitFor(() => expect(values(d)).toEqual(["30"]));
    expect(d.getByText("30 of 40 m raised")).toBeInTheDocument();
    send(d);
    await isSent();
    expect(onHand(await ledger(), { skuId: FAB })).toBe(0);
  });

  it("goods of a Singapore order cleared to ENZI India: the sentence and no way to send", async () => {
    await returnRepo.update(ID, { poId: "po-sg-000007" });
    await ledgerRepo.append([opening(50, { ownerId: "co-sg", state: "ready" })]);
    await ledgerRepo.append(ownerChange({ skuId: FAB, locationId: BHIWANDI, state: "ready", fromOwner: "co-sg", toOwner: "co-in", qty: 50, at: "2026-12-11T00:00:00.000Z", by: "x", refId: "cus" }));
    renderAs(<ReturnDetail id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as sent" }));
    const d = within(await screen.findByRole("dialog"));
    expect(await d.findByRole("alert")).toHaveTextContent(CLEARED);
    expect(sendButton(d)).toBeDisabled();
  });
});

describe("the note's page and the list", () => {
  it("each role and status shows only the step that person can take", async () => {
    const roles = { "usr-sujith": "RS", "usr-aditi": "RS", "usr-farah": "RS", "usr-rajesh": "R", "usr-meera": "", "usr-anil": "" };
    for (const status of ["raised", "sent", "acknowledged", "settled"] as const) {
      await returnRepo.update(ID, { status });
      for (const [user, can] of Object.entries(roles)) {
        const page = renderAs(<ReturnDetail id={ID} />, user);
        await screen.findByRole("heading", { level: 1 });
        const seen = ["Mark as sent", "Supplier acknowledged it"].filter((name) => screen.queryByRole("button", { name }));
        const want = [...(status === "raised" && can.includes("R") ? ["Mark as sent"] : []), ...(status === "sent" && can.includes("S") ? ["Supplier acknowledged it"] : [])];
        expect(seen, `${status} ${user}`).toEqual(want);
        page.unmount();
      }
    }
  });

  it.each(["ret-dn-1", "ret-cnr-1"])("%s goes from raised to acknowledged as before, with no send step", async (id) => {
    await returnRepo.update(id, { status: "raised" });
    renderAs(<ReturnDetail id={id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Supplier acknowledged it" }));
    expect(screen.queryByRole("button", { name: "Mark as sent" })).toBeNull();
    await waitFor(async () => expect((await returnRepo.get(id))!.status).toBe("acknowledged"));
    expect(screen.queryByText("Sent from")).toBeNull();
  });

  it("shows the sent date and the place's name after sending", async () => {
    await ledgerRepo.append([opening(40)]);
    const d = await open();
    expect(screen.queryByText("Sent from")).toBeNull();
    send(d);
    const value = async (label: string) => (await screen.findByText(label, { selector: "dt" })).nextElementSibling;
    expect(await value("Sent from")).toHaveTextContent(/^Bhiwandi warehouse$/);
    expect(await value("Sent")).toHaveTextContent(formatDate(localToday()));
  });

  it("the Sent filter lists sent notes only", async () => {
    await returnRepo.update(ID, { status: "sent", sent: { on: "2026-12-10", locationId: BHIWANDI } });
    renderAs(<ReturnList />);
    await screen.findByRole("link", { name: "GRT-000002" });
    fireEvent.click(within(screen.getByLabelText("Status")).getByText("Sent"));
    await waitFor(() => expect(screen.queryByRole("link", { name: "GRT-000002" })).toBeNull());
    expect(screen.getAllByRole("link", { name: /^(GRT|DN|CNR)-/ }).map((l) => l.textContent)).toEqual(["GRT-000001"]);
  });
});
