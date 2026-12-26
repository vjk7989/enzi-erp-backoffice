import { renderHook, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ALL, hasDifference, sessionRepo, useCashMove, useCloseSession, useReviewSession } from "./data";
import { CloseDialog } from "./close-dialog";
import { SessionsList, sessionMatches } from "./sessions-list";
import { SessionView } from "./session-view";
import { TillPage } from "./till-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const FOUNDER = "usr-sujith";
const PRIYA = "usr-priya"; // Bandra
const FARAH = "usr-farah"; // finance
const ANIL = "usr-anil"; // auditor
const BANDRA_OPEN = "ses-seed-14";
const KHAN_SHORT = "ses-seed-13";
const zero = { cash: 0, card: 0, upi: 0, "store-credit": 0, points: 0 };
const hook = <T,>(userId: string, use: () => T) => {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(use, { wrapper: AppProviders }).result.current;
};

beforeEach(() => localStorage.clear());

describe("seed", () => {
  it("has a Khan Market session closed short 200 waiting for review, and Bandra open today", async () => {
    const khan = (await sessionRepo.get(KHAN_SHORT))!;
    expect(khan).toMatchObject({ storeId: "loc-store-khan", status: "closed", differenceReason: "Change given twice" });
    expect(khan.expected!.cash - khan.counted!.cash).toBe(200);
    expect(khan.counted!.cash).toBe(khan.float - 200);
    expect(await sessionRepo.get(BANDRA_OPEN)).toMatchObject({ storeId: "loc-store-bandra", status: "open", openedAt: "2026-12-11T04:30:00.000Z" });
    expect((await sessionRepo.list(ALL)).items).toHaveLength(14);
  });
});

describe("useCashMove", () => {
  const tea = { reason: "change" as const, amount: 500, note: "Tea money" };

  it("records one movement on a double click and closes with it in the expected cash", async () => {
    const move = hook(PRIYA, useCashMove);
    const [a, b] = await Promise.all([move(BANDRA_OPEN, tea), move(BANDRA_OPEN, tea)]);
    expect(a.ok && b.ok).toBe(true);
    expect((await sessionRepo.get(BANDRA_OPEN))!.cashMoves).toMatchObject([{ ...tea, by: "Priya Nair" }]);
    expect((await hook(PRIYA, useCloseSession)(BANDRA_OPEN, { ...zero, cash: 2500 })).ok).toBe(true);
    expect((await sessionRepo.get(BANDRA_OPEN))!.expected!.cash).toBe(2500);
  });

  it("refuses more than the cash above the float, another store and finance", async () => {
    expect(await hook(PRIYA, useCashMove)(BANDRA_OPEN, { ...tea, reason: "expense", amount: 1 })).toEqual({ ok: false, error: "Only ₹0.00 can be taken out; the float stays in the till." });
    await sessionRepo.update(KHAN_SHORT, { status: "open" });
    expect((await hook(PRIYA, useCashMove)(KHAN_SHORT, tea)).ok).toBe(false);
    expect((await hook(FARAH, useCashMove)(BANDRA_OPEN, tea)).ok).toBe(false);
    expect((await sessionRepo.get(BANDRA_OPEN))!.cashMoves).toBeUndefined();
  });
});

describe("cash screens", () => {
  const move = { at: "2026-12-11T06:00:00.000Z", by: "Priya Nair", reason: "change" as const, amount: 500, note: "From the bank" };

  it("saves a movement from the till and shows the refusal without saving", async () => {
    Element.prototype.scrollIntoView = vi.fn(); // jsdom lacks what Radix Select calls when it opens
    Element.prototype.hasPointerCapture = vi.fn(() => false);
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("button", { name: "Cash in or out" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByText("Up to ₹0.00 can be taken out; the float stays in the till.")).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText("Amount (₹)"), { target: { value: "1" } });
    fireEvent.change(dialog.getByLabelText("Note"), { target: { value: "Tea" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("Only ₹0.00 can be taken out; the float stays in the till.");
    expect((await sessionRepo.get(BANDRA_OPEN))!.cashMoves).toBeUndefined();
    fireEvent.keyDown(dialog.getByRole("combobox", { name: "Reason" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Change brought in (cash in)" }));
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect((await sessionRepo.get(BANDRA_OPEN))!.cashMoves).toMatchObject([{ reason: "change", amount: 1, note: "Tea", by: "Priya Nair" }]);
  });

  it("counts the movements in the close dialog's expected cash and lists them", async () => {
    await sessionRepo.update(BANDRA_OPEN, { cashMoves: [move] });
    renderAs(<CloseDialog session={(await sessionRepo.get(BANDRA_OPEN))!} onOpenChange={() => {}} />, PRIYA);
    expect(await screen.findByText("₹2,500.00")).toBeInTheDocument(); // float 2,000 + 500 in
    expect(screen.getByRole("list", { name: "Cash in and out" })).toHaveTextContent(/Change brought in · in ₹500\.00 · From the bank · .*by Priya Nair/);
  });

  it("shows them to the auditor on the session page, and nothing for a session without any", async () => {
    await sessionRepo.update(KHAN_SHORT, { cashMoves: [move] });
    const { unmount } = renderAs(<SessionView id={KHAN_SHORT} />, ANIL);
    expect(await screen.findByRole("list", { name: "Cash in and out" })).toHaveTextContent("From the bank");
    expect(screen.queryByRole("button", { name: /Cash in or out|Save|Review/ })).not.toBeInTheDocument();
    unmount();
    renderAs(<SessionView id="ses-seed-01" />, ANIL);
    await screen.findAllByRole("link", { name: /^BD-R-/ });
    expect(screen.queryByText("Cash in and out")).not.toBeInTheDocument();
  });
});

describe("useCloseSession", () => {
  it("closes with no difference and no reason", async () => {
    const res = await hook(PRIYA, useCloseSession)(BANDRA_OPEN, { ...zero, cash: 2000 });
    expect(res.ok).toBe(true);
    expect(await sessionRepo.get(BANDRA_OPEN)).toMatchObject({ status: "closed", closedBy: "Priya Nair", expected: { ...zero, cash: 2000 } });
  });

  it("needs a reason when a method differs, and writes nothing without one", async () => {
    const close = hook(PRIYA, useCloseSession);
    const bad = await close(BANDRA_OPEN, { ...zero, cash: 1900 });
    expect(bad).toEqual({ ok: false, error: "Counted and expected differ: give a reason" });
    expect((await sessionRepo.get(BANDRA_OPEN))!.status).toBe("open");
    expect((await close(BANDRA_OPEN, { ...zero, cash: 1900 }, "Float short")).ok).toBe(true);
    expect((await sessionRepo.get(BANDRA_OPEN))!.differenceReason).toBe("Float short");
  });

  it("a double click closes once", async () => {
    const close = hook(PRIYA, useCloseSession);
    const [a, b] = await Promise.all([close(BANDRA_OPEN, { ...zero, cash: 2000 }), close(BANDRA_OPEN, { ...zero, cash: 2000 })]);
    expect(a.ok && b.ok).toBe(true);
    expect((await sessionRepo.get(BANDRA_OPEN))!.closedAt).toBeDefined();
  });

  it("closing again is refused", async () => {
    const close = hook(PRIYA, useCloseSession);
    await close(BANDRA_OPEN, { ...zero, cash: 2000 });
    expect((await close(BANDRA_OPEN, { ...zero, cash: 2000 })).ok).toBe(false);
  });

  it("a store user cannot close another store's session; finance cannot close at all", async () => {
    await sessionRepo.update(KHAN_SHORT, { status: "open" });
    expect((await hook(PRIYA, useCloseSession)(KHAN_SHORT, zero, "x")).ok).toBe(false);
    expect((await hook(FARAH, useCloseSession)(KHAN_SHORT, zero, "x")).ok).toBe(false);
    expect((await sessionRepo.get(KHAN_SHORT))!.status).toBe("open");
  });
});

describe("useReviewSession", () => {
  it("needs a note", async () => {
    const res = await hook(FARAH, useReviewSession)(KHAN_SHORT, "  ");
    expect(res).toEqual({ ok: false, error: "Write a review note" });
    expect((await sessionRepo.get(KHAN_SHORT))!.status).toBe("closed");
  });

  it("closed becomes reviewed with the note and reviewer", async () => {
    expect((await hook(FARAH, useReviewSession)(KHAN_SHORT, "Checked with Sujith")).ok).toBe(true);
    expect(await sessionRepo.get(KHAN_SHORT)).toMatchObject({ status: "reviewed", reviewNote: "Checked with Sujith", reviewedBy: "Farah Khan" });
  });

  it("is refused on an open session and for a store user", async () => {
    expect((await hook(FARAH, useReviewSession)(BANDRA_OPEN, "ok")).ok).toBe(false);
    expect((await hook(PRIYA, useReviewSession)(KHAN_SHORT, "ok")).ok).toBe(false);
    expect((await sessionRepo.get(KHAN_SHORT))!.status).toBe("closed");
  });
});

describe("chips", () => {
  it("match status, and Difference means any non-zero difference", async () => {
    const rows = (await sessionRepo.list(ALL)).items;
    const pick = (chip: string) => rows.filter((s) => sessionMatches(chip, s)).map((s) => s.id);
    expect(pick("open")).toEqual([BANDRA_OPEN]);
    expect(pick("closed")).toEqual([KHAN_SHORT]);
    expect(pick("difference")).toEqual([KHAN_SHORT]);
    expect(pick("reviewed")).toHaveLength(12);
    expect(pick("all")).toHaveLength(14);
    expect(hasDifference({ ...rows[0], counted: { ...zero, card: 1 }, expected: zero })).toBe(true);
  });
});

describe("sessions list", () => {
  it("a store user sees only their own store; founder, finance and auditor see all", async () => {
    const { unmount } = renderAs(<SessionsList />, PRIYA);
    fireEvent.click(await screen.findByRole("radio", { name: "All" }));
    await waitFor(() => expect(screen.getByText("5 of 5 till sessions")).toBeInTheDocument());
    unmount();
    for (const id of [FOUNDER, FARAH, ANIL]) {
      const r = renderAs(<SessionsList />, id);
      fireEvent.click(await screen.findByRole("radio", { name: "All" }));
      await waitFor(() => expect(screen.getByText("14 of 14 till sessions")).toBeInTheDocument());
      r.unmount();
    }
  });

  it("starts on Waiting for review and shows the short", async () => {
    renderAs(<SessionsList />, FARAH);
    expect(await screen.findByText("1 of 14 till sessions")).toBeInTheDocument();
    expect(screen.getByText("Waiting for review", { selector: "span,div" })).toBeInTheDocument();
  });
});

describe("session view", () => {
  it("shows the difference and reason, and finance reviews with a note", async () => {
    renderAs(<SessionView id={KHAN_SHORT} />, FARAH);
    expect(await screen.findByText("Reason for the difference: Change given twice")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Write a review note");
    fireEvent.change(screen.getByLabelText("Review note"), { target: { value: "Fine" } });
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    await waitFor(() => expect(screen.getByText(/Review note: Fine/)).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Review" })).not.toBeInTheDocument();
  });

  it("lists the sales of a seeded session with receipt links; no review for the auditor", async () => {
    renderAs(<SessionView id="ses-seed-01" />, ANIL);
    const links = await screen.findAllByRole("link", { name: /^BD-R-/ });
    expect(links[0]).toHaveAttribute("href", expect.stringContaining("/selling/sales/view"));
    expect(screen.queryByLabelText("Review note")).not.toBeInTheDocument();
  });

  it("a store user does not see another store's session", async () => {
    renderAs(<SessionView id={KHAN_SHORT} />, PRIYA);
    expect(await screen.findByText("We can't find that till session.")).toBeInTheDocument();
  });
});

describe("close dialog", () => {
  it("asks for a reason only when counted differs, then closes", async () => {
    const session = (await sessionRepo.get(BANDRA_OPEN))!;
    renderAs(<CloseDialog session={session} onOpenChange={() => {}} />, PRIYA);
    for (const m of ["cash", "card", "store credit", "points"]) fireEvent.change(await screen.findByLabelText(`Counted ${m}`), { target: { value: m === "cash" ? "1950" : "0" } });
    const reason = await screen.findByLabelText("Reason for the difference");
    expect(within(screen.getByRole("dialog")).getByText("₹-50.00")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close and send to head office" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("give a reason");
    fireEvent.change(reason, { target: { value: "Short" } });
    fireEvent.click(screen.getByRole("button", { name: "Close and send to head office" }));
    await waitFor(async () => expect((await sessionRepo.get(BANDRA_OPEN))!.status).toBe("closed"));
  });

  it("the till page offers Close the till", async () => {
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("button", { name: "Close the till" }));
    expect(await screen.findByRole("heading", { name: "Close the till" })).toBeInTheDocument();
  });
});
