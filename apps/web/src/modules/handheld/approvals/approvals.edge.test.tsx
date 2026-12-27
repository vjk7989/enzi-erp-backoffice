// E12.5 edges: the phone approval list (R10), the delegation guards on it (R8, R9), the budget meter (R3),
// the handheld home tile and the Budgets menu entry (§4.6, §6 E12.5 AC 1-6).
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { localToday } from "@enzi/domain/dates";
import { toast } from "@enzi/ui";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import HandheldHome from "@/app/(handheld)/m/page";
import { AppProviders } from "@/src/data/providers";
import suppliers from "@/src/data/seed/suppliers.json";
import { SESSION_KEY } from "@/src/data/session";
import { readUsers } from "@/src/data/users";
import { delegationRepo } from "@/src/modules/approvals/data";
import { nav } from "@/src/shell/nav";
import { poRepo } from "../../buying/purchase-orders/data";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { HandheldApprovals } from "./approvals";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const FINANCE = "usr-farah";
const SOURCING = "usr-aditi";
const WAREHOUSE = "usr-rajesh";
const ONE_LEVEL = "po-sg-000009"; // founder level, sent in by sourcing, no budget
const TWO_LEVEL = "po-in-000220"; // founder then finance, sent in by sourcing, budget SS27 · Unisex layers

const nameOf = (id: string) => readUsers().find((u) => u.id === id)!.name;
const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return localToday(d);
};
const delegate = (fromUserId: string, toUserId: string, startDate = day(0), endDate = day(0)) =>
  delegationRepo.create({ fromUserId, toUserId, startDate, endDate });
const settle = () => act(() => new Promise((r) => setTimeout(r, 50)));
const regions = () => screen.queryAllByRole("region").map((r) => r.getAttribute("aria-label"));

/** A pending copy of a seeded order with its own number and approval round. */
async function pendingCopy(fromId: string, id: string, number: string, approval: Partial<NonNullable<PurchaseOrder["approval"]>>, patch: Partial<PurchaseOrder> = {}) {
  const base = (await poRepo.get(fromId))!;
  return poRepo.createWithId(id, { ...base, number, status: "pending-approval", approval: { ...base.approval!, ...approval }, ...patch });
}

/** Puts both levels of the two-level seed order back to pending. */
const resetTwoLevel = () => poRepo.update(TWO_LEVEL, { approval: { ...seedTwoLevel!, levels: [{ role: "founder", status: "pending" }, { role: "finance", status: "pending" }] } });
let seedTwoLevel: PurchaseOrder["approval"];

beforeEach(async () => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  seedTwoLevel = (await poRepo.get(TWO_LEVEL))!.approval;
});

describe("R10 the list", () => {
  it("oldest submittedAt first, whatever order the rows are stored in", async () => {
    await pendingCopy(ONE_LEVEL, "po-edge-late", "PO-EDGE-LATE", { submittedAt: "2026-12-20T09:00:00.000Z" });
    await pendingCopy(ONE_LEVEL, "po-edge-early", "PO-EDGE-EARLY", { submittedAt: "2026-12-01T09:00:00.000Z" });
    renderAs(<HandheldApprovals />);
    await screen.findByRole("region", { name: "PO-EDGE-LATE" });
    expect(regions()).toEqual(["PO-EDGE-EARLY", "PO-SG-000009", "PO-EDGE-LATE"]);
  });

  it.each([
    ["sourcing", SOURCING],
    ["warehouse", WAREHOUSE],
    ["auditor", "usr-anil"],
  ])("%s with no delegation gets the empty sentence and no cards", async (_, id) => {
    renderAs(<HandheldApprovals />, id);
    expect(await screen.findByText("Nothing waits for your approval.")).toBeInTheDocument();
    expect(screen.queryAllByRole("region")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  });

  it("a card shows number, supplier, purpose and the total with tax in rupees", async () => {
    renderAs(<HandheldApprovals />);
    const card = await screen.findByRole("region", { name: "PO-SG-000009" });
    const po = (await poRepo.get(ONE_LEVEL))!;
    expect(card).toHaveTextContent(suppliers.find((s) => s.id === po.supplierId)!.name);
    expect(card).toHaveTextContent(po.purpose);
    expect(card).toHaveTextContent("₹");
  });

  it("an order whose round is still pending but whose status is draft or sent is not listed", async () => {
    await pendingCopy(ONE_LEVEL, "po-edge-draft", "PO-EDGE-DRAFT", {}, { status: "draft" });
    await pendingCopy(ONE_LEVEL, "po-edge-sent", "PO-EDGE-SENT", {}, { status: "sent" });
    renderAs(<HandheldApprovals />);
    await screen.findByRole("region", { name: "PO-SG-000009" });
    expect(regions()).toEqual(["PO-SG-000009"]);
  });
});

describe("R10 deciding", () => {
  it("a work order says released, not sent", async () => {
    await poRepo.update(ONE_LEVEL, { kind: "job-work" });
    renderAs(<HandheldApprovals />);
    const card = await screen.findByRole("region", { name: "PO-SG-000009" });
    fireEvent.click(within(card).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Approved and released to Saigon Stitch Co."));
    expect((await poRepo.get(ONE_LEVEL))?.status).toBe("sent");
  });

  it("level 1 of a two-level order: 'moves to the next level', stays pending, and the card leaves the founder's list", async () => {
    await resetTwoLevel();
    renderAs(<HandheldApprovals />);
    const card = await screen.findByRole("region", { name: "PO-IN-000220" });
    expect(card).toHaveTextContent("Level 1 of 2 · Founder");
    fireEvent.click(within(card).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Approved. It moves to the next level."));
    const po = (await poRepo.get(TWO_LEVEL))!;
    expect(po.status).toBe("pending-approval");
    expect(po.approval?.levels.map((l) => l.status)).toEqual(["approved", "pending"]);
    await waitFor(() => expect(screen.queryByRole("region", { name: "PO-IN-000220" })).not.toBeInTheDocument());
  });

  it("a reason of only spaces is an empty reason, and Reject it works again after the refusal", async () => {
    renderAs(<HandheldApprovals />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    fireEvent.change(document.getElementById("m-reject-reason")!, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Reject it" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Say why you are rejecting it."));
    expect(screen.getByRole("button", { name: "Reject it" })).toBeEnabled();
    expect((await poRepo.get(ONE_LEVEL))?.status).toBe("pending-approval");
  });

  it("reject with a reason: back to draft, the reason is kept on the level", async () => {
    renderAs(<HandheldApprovals />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    fireEvent.change(document.getElementById("m-reject-reason")!, { target: { value: "  Too dear  " } });
    fireEvent.click(screen.getByRole("button", { name: "Reject it" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Rejected. The order is back to draft."));
    const po = (await poRepo.get(ONE_LEVEL))!;
    expect(po.status).toBe("draft");
    expect(po.approval?.levels[0]).toMatchObject({ status: "rejected", note: "Too dear" });
  });

  it("a double tap on Approve decides once: the button is disabled at once and one save happens", async () => {
    const update = vi.spyOn(poRepo, "update");
    renderAs(<HandheldApprovals />);
    const card = await screen.findByRole("region", { name: "PO-SG-000009" });
    const approve = within(card).getByRole("button", { name: "Approve" });
    fireEvent.click(approve);
    expect(approve).toBeDisabled();
    expect(within(card).getByRole("button", { name: "Reject" })).toBeDisabled();
    fireEvent.click(approve);
    await waitFor(async () => expect((await poRepo.get(ONE_LEVEL))?.status).toBe("sent"));
    expect(update).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast).mock.calls[0][0]).toBe("Approved and sent to Saigon Stitch Co.");
    update.mockRestore();
  });
});

describe("R8 / R9 acting for someone on the phone", () => {
  it("a finance delegate sees the founder level with ' · for {founder}', the history says so", async () => {
    await delegate(FOUNDER, FINANCE);
    renderAs(<HandheldApprovals />, FINANCE);
    const card = await screen.findByRole("region", { name: "PO-SG-000009" });
    expect(card).toHaveTextContent(`Level 1 of 1 · Founder · for ${nameOf(FOUNDER)}`);
    fireEvent.click(within(card).getByRole("button", { name: "Approve" }));
    await waitFor(async () => expect((await poRepo.get(ONE_LEVEL))?.status).toBe("sent"));
    const po = (await poRepo.get(ONE_LEVEL))!;
    expect(po.approval?.levels[0]).toMatchObject({ by: `${nameOf(FINANCE)} for ${nameOf(FOUNDER)}`, byId: FINANCE });
    expect(po.history.some((h) => h.text === `Approved at level 1 of 1 for ${nameOf(FOUNDER)}`)).toBe(true);
  });

  it("guard 1: a delegate does not see an order they sent for approval (sourcing acting for the founder)", async () => {
    await delegate(FOUNDER, SOURCING);
    await pendingCopy(ONE_LEVEL, "po-edge-other", "PO-EDGE-OTHER", { submittedBy: FINANCE });
    renderAs(<HandheldApprovals />, SOURCING);
    // The other order proves the delegation is live; the seeded one was sent in by this same person.
    expect(await screen.findByRole("region", { name: "PO-EDGE-OTHER" })).toHaveTextContent(`· for ${nameOf(FOUNDER)}`);
    expect(screen.queryByRole("region", { name: "PO-SG-000009" })).not.toBeInTheDocument();
  });

  it("guard 1 on the finance delegate too: an order finance sent in is not offered at the founder level", async () => {
    await delegate(FOUNDER, FINANCE);
    await poRepo.update(ONE_LEVEL, { approval: { ...(await poRepo.get(ONE_LEVEL))!.approval!, submittedBy: FINANCE } });
    renderAs(<HandheldApprovals />, FINANCE);
    expect(await screen.findByRole("region", { name: "PO-IN-000220" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "PO-SG-000009" })).not.toBeInTheDocument();
  });

  it("guard 2: after approving level 1 for the founder, the same person is not offered level 2", async () => {
    await resetTwoLevel();
    await delegate(FOUNDER, FINANCE);
    renderAs(<HandheldApprovals />, FINANCE);
    const card = await screen.findByRole("region", { name: "PO-IN-000220" });
    expect(card).toHaveTextContent(`Level 1 of 2 · Founder · for ${nameOf(FOUNDER)}`);
    fireEvent.click(within(card).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Approved. It moves to the next level."));
    await waitFor(() => expect(screen.queryByRole("region", { name: "PO-IN-000220" })).not.toBeInTheDocument());
    const po = (await poRepo.get(TWO_LEVEL))!;
    expect(po.approval?.levels.map((l) => [l.status, l.byId])).toEqual([["approved", FINANCE], ["pending", undefined]]);
  });

  it.each([
    ["planned (starts tomorrow)", 1, 6] as const,
    ["ended (finished yesterday)", -7, -1] as const,
  ])("a delegation that is %s gives nothing at the founder level", async (_, from, to) => {
    await delegate(FOUNDER, FINANCE, day(from), day(to));
    renderAs(<HandheldApprovals />, FINANCE);
    // Finance still sees its own level 2, so the list has loaded.
    expect(await screen.findByRole("region", { name: "PO-IN-000220" })).toHaveTextContent("Level 2 of 2 · Finance");
    expect(screen.queryByRole("region", { name: "PO-SG-000009" })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(" · for ");
  });

  it("a one-day delegation (first day = last day = today) is active", async () => {
    await delegate(FOUNDER, SOURCING, day(0), day(0));
    await pendingCopy(ONE_LEVEL, "po-edge-other", "PO-EDGE-OTHER", { submittedBy: FINANCE });
    renderAs(<HandheldApprovals />, SOURCING);
    expect(await screen.findByRole("region", { name: "PO-EDGE-OTHER" })).toBeInTheDocument();
  });
});

describe("R3 the budget meter on a card", () => {
  it("a budgeted order shows the over-budget meter sentence for its season and department", async () => {
    renderAs(<HandheldApprovals />, FINANCE);
    const card = await screen.findByRole("region", { name: "PO-IN-000220" });
    const line = within(card).getByText(/% committed/);
    // §3.2: SS27 · Unisex layers commits ₹16,46,500 of ₹15,00,000 including this order.
    expect(line.textContent).toMatch(/^SS27 · Unisex layers: \d+ % committed, this order \+\d+ %, over by ₹1,46,500$/);
    const [, c, t] = line.textContent!.match(/: (\d+) % committed, this order \+(\d+) %/)!;
    expect(Math.abs(Number(c) + Number(t) - 110)).toBeLessThanOrEqual(1);
  });

  it("an order without a budget shows no meter", async () => {
    renderAs(<HandheldApprovals />);
    const card = await screen.findByRole("region", { name: "PO-SG-000009" });
    expect(card).not.toHaveTextContent("% committed");
  });
});

describe("§4.6 the home tile", () => {
  const home = (id: string) => {
    localStorage.setItem(SESSION_KEY, id);
    return render(<HandheldHome />, { wrapper: AppProviders });
  };

  it("founder: links to /m/approvals, is a big target, and sits after the My tasks section", async () => {
    const { container } = home(FOUNDER);
    const tile = await screen.findByRole("link", { name: "Approvals" });
    expect(tile).toHaveAttribute("href", "/m/approvals");
    expect(tile).toHaveClass("min-h-16");
    const section = container.querySelector('section[aria-label="My tasks"]')!;
    expect(section).not.toContainElement(tile);
    expect(section.compareDocumentPosition(tile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("an active delegate without po.approve (sourcing) gets the tile", async () => {
    await delegate(FOUNDER, SOURCING);
    home(SOURCING);
    expect(await screen.findByRole("link", { name: "Approvals" })).toHaveAttribute("href", "/m/approvals");
  });

  it.each([
    ["warehouse with no delegation", WAREHOUSE, undefined],
    ["sourcing whose delegation has ended", SOURCING, [-3, -1]],
    ["sourcing whose delegation starts tomorrow", SOURCING, [1, 2]],
  ] as const)("hidden for %s", async (_, id, window) => {
    if (window) await delegate(FOUNDER, id, day(window[0]), day(window[1]));
    home(id);
    await settle();
    expect(screen.queryByRole("link", { name: "Approvals" })).not.toBeInTheDocument();
  });
});

describe("the Buying menu", () => {
  it("Budgets sits right after Purchase orders and before Receipts", () => {
    const labels = nav.find((n) => n.label === "Buying")!.children!.map((c) => c.label);
    const at = labels.indexOf("Budgets");
    expect(labels[at - 1]).toBe("Purchase orders");
    expect(labels.slice(at + 1, at + 3)).toEqual(["Incoming shipments", "Receipts"]); // E33.2 put the shipments between them
    expect(nav.find((n) => n.label === "Buying")!.children![at].href).toBe("/buying/budgets");
  });
});
