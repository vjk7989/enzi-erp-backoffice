import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Ctx } from "@enzi/domain/procurement/requisition";

import { bookRepo, journalRepo } from "../data";
import { closeCheck } from "../periods/data";
import { loadPostingData, pendingPostings, postNewEvents } from "../posting";
import { confirmIgst, confirmMarkup, loadIntercompany } from "./data";
import { ledgerRepo } from "../../stock/ledger/data";
import { Intercompany } from "./page";

const AT = "2026-12-14T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const buyer: Ctx = { user: { id: "usr-aditi", name: "Aditi", role: "support" }, at: AT };
const as = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<Intercompany />, { wrapper: AppProviders });
};
const customs = async () => (await journalRepo.list({ pageSize: 10_000 })).items.filter((j) => j.source !== "manual" && j.source.type.startsWith("customs-transfer"));

beforeEach(() => localStorage.clear());

describe("intercompany screen", () => {
  it("lists the seeded customs transfer as not posted yet, with the placeholder badge", async () => {
    as("usr-farah");
    const table = await screen.findByRole("table", { name: "Customs transfers" });
    expect(within(table).getByText("400")).toBeInTheDocument();
    expect(within(table).getAllByText("Not posted yet")).toHaveLength(2);
    expect(screen.getByText("Placeholder – adviser to confirm")).toBeInTheDocument();
  });

  it("shows the journal links and the IC balances once posted", async () => {
    await postNewEvents(finance);
    as("usr-farah");
    const table = await screen.findByRole("table", { name: "Customs transfers" });
    await waitFor(() => expect(within(table).queryByText("Not posted yet")).not.toBeInTheDocument());
    expect(within(table).getAllByRole("link")).toHaveLength(2);
    const bal = screen.getByRole("table", { name: "Intercompany balances" });
    expect(within(bal).getByText(/1250 IC receivable/)).toBeInTheDocument();
    expect(within(bal).getByText(/2500 IC payable/)).toBeInTheDocument();
    expect(screen.getByText(/Difference/)).toBeInTheDocument();
  });

  it("hides the confirm button from a role without adviser.confirm", async () => {
    as("usr-aditi");
    await screen.findByRole("table", { name: "Customs transfers" });
    expect(screen.queryByRole("button", { name: "Confirm with adviser" })).not.toBeInTheDocument();
  });

  it("confirms through the dialog and the badge goes", async () => {
    as("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Confirm with adviser" }));
    fireEvent.change(await screen.findByLabelText("Note (who confirmed)"), { target: { value: "Sathguru" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.queryByText("Placeholder – adviser to confirm")).not.toBeInTheDocument());
    const sg = (await bookRepo.list({ pageSize: 10 })).items.find((b) => b.companyId === "co-sg")!;
    expect(sg.settings.find((s) => s.key === "transferMarkupPct")).toMatchObject({ status: "confirmed", note: "Sathguru" });
    const inn = (await bookRepo.list({ pageSize: 10 })).items.find((b) => b.companyId === "co-in")!;
    expect(inn.settings.find((s) => s.key === "transferMarkupPct")).toMatchObject({ status: "confirmed", note: "Sathguru" });
  });

  it("refuses a role without adviser.confirm and an empty note", async () => {
    expect(await confirmMarkup(10, "Sathguru", "2026-12-14", buyer)).toMatchObject({ ok: false });
    expect(await confirmMarkup(10, "  ", "2026-12-14", finance)).toMatchObject({ ok: false });
    expect(await confirmMarkup(10, "Sathguru", "2999-01-01", finance)).toMatchObject({ ok: false, error: expect.stringMatching(/future/) });
  });

  it("flags journals posted before the confirmation and clears the period blocker afterwards", async () => {
    await postNewEvents(finance);
    expect((await customs()).length).toBe(2);
    expect((await customs()).every((j) => j.placeholder)).toBe(true);
    expect((await closeCheck("co-in-2026-09")).blockers.join(" ")).toMatch(/adviser has not confirmed/);
    expect(await confirmMarkup(10, "Sathguru", "2026-12-14", finance)).toEqual({ ok: true });
    expect((await closeCheck("co-in-2026-09")).blockers.join(" ")).not.toMatch(/adviser has not confirmed/);
    expect((await closeCheck("co-sg-2026-09")).blockers.join(" ")).not.toMatch(/adviser has not confirmed/);
  });

  it("posts journals without the flag after the confirmation", async () => {
    expect(await confirmMarkup(10, "Sathguru", "2026-12-14", finance)).toEqual({ ok: true });
    await postNewEvents(finance);
    const rows = await customs();
    expect(rows.length).toBe(2);
    expect(rows.some((j) => j.placeholder)).toBe(false);
  });

  it("on the real seed the customs transfer has an SG cost: no exception, and a draft in each book", async () => {
    const p = pendingPostings(await loadPostingData());
    expect(p.exceptions.filter((e) => e.sourceId.startsWith("cus-"))).toEqual([]);
    const keys = p.drafts.map((d) => `${d.companyId} ${d.source.key}`);
    expect(keys).toContain("co-sg customs-transfer:cus-000001:mat-twl-sage");
    expect(keys).toContain("co-in customs-transfer-in:cus-000001:mat-twl-sage");
    const sg = p.drafts.find((d) => d.source.key === "customs-transfer:cus-000001:mat-twl-sage")!;
    expect(sg.lines.find((l) => l.account === "5010")!.debit).toBeGreaterThan(0);
  });
});

describe("import IGST confirmation", () => {
  it("confirms yes/no per book, all or nothing, no future date", async () => {
    expect(await confirmIgst({ "co-sg": true, "co-in": false }, "Sathguru", "2999-01-01", finance)).toMatchObject({ ok: false, error: expect.stringMatching(/future/) });
    expect(await confirmIgst({ "co-sg": true, "co-in": false }, "  ", "2026-12-14", finance)).toMatchObject({ ok: false });
    expect(await confirmIgst({ "co-sg": true, "co-in": false }, "Sathguru", "2026-12-14", buyer)).toMatchObject({ ok: false });
    const books = async () => (await bookRepo.list({ pageSize: 10 })).items;
    const igst = async (id: string) => (await books()).find((b) => b.companyId === id)!.settings.find((s) => s.key === "importIgstRecoverable");
    expect((await igst("co-sg"))?.status).toBe("placeholder");
    expect(await confirmIgst({ "co-sg": true, "co-in": false }, "Sathguru", "2026-12-14", finance)).toEqual({ ok: true });
    expect(await igst("co-sg")).toMatchObject({ status: "confirmed", value: true });
    expect(await igst("co-in")).toMatchObject({ status: "confirmed", value: false });
  });

  it("the dialog is offered to finance and goes once confirmed", async () => {
    as("usr-farah");
    expect(await screen.findByRole("button", { name: "Confirm import IGST" })).toBeInTheDocument();
    await confirmIgst({ "co-sg": true, "co-in": true }, "Sathguru", "2026-12-14", finance);
    await (await import("@testing-library/react")).cleanup();
    as("usr-farah");
    await screen.findByRole("table", { name: "Customs transfers" });
    expect(screen.queryByRole("button", { name: "Confirm import IGST" })).not.toBeInTheDocument();
  });

  it("the period no longer blocks on non-customs placeholders once import IGST is confirmed", async () => {
    await confirmMarkup(10, "Sathguru", "2026-12-14", finance);
    const igstOpen = (await loadPostingData()).books.find((b) => b.companyId === "co-in")!.settings.find((s) => s.key === "importIgstRecoverable");
    expect(igstOpen?.status).toBe("placeholder");
    await confirmIgst({ "co-sg": true, "co-in": true }, "Sathguru", "2026-12-14", finance);
    expect((await closeCheck("co-in-2026-09")).blockers.join(" ")).not.toMatch(/adviser has not confirmed/);
  });
});

describe("pairs that share a reference and SKU", () => {
  /** The seeded clearance again, as `parts` pairs with their own quantities, times and reference. */
  const clear = async (parts: readonly { qty: number; at: string }[], refId: string) => {
    const seeded = (await loadPostingData()).movements.filter((m) => m.kind === "owner-change" && m.refId === "cus-000001");
    for (const p of parts) {
      await ledgerRepo.append(seeded.map(({ id: _id, createdAt: _c, updatedAt: _u, ...row }) => ({ ...row, refId, at: p.at, qty: Math.sign(row.qty) * p.qty })));
    }
  };

  it.each([
    ["one clearance from two bins", [{ qty: 30, at: "2026-12-09T06:00:00.000Z" }, { qty: 10, at: "2026-12-09T06:00:00.000Z" }]],
    ["two clearances without a receipt", [{ qty: 30, at: "2026-12-09T06:00:00.000Z" }, { qty: 10, at: "2026-12-10T06:00:00.000Z" }]],
  ])("%s: each posts its own journals once, and the screen shows each its own", async (_name, parts) => {
    await clear(parts, "customs-mat-twl-sage");
    await postNewEvents(finance);
    expect((await postNewEvents(finance)).posted).toBe(0);
    const keys = (await customs()).map((j) => (j.source === "manual" ? "" : j.source.key)).filter((k) => k.includes("customs-mat")).sort();
    expect(keys).toEqual(["", "#2"].flatMap((n) => [`customs-transfer-in:customs-mat-twl-sage:mat-twl-sage${n}`, `customs-transfer:customs-mat-twl-sage:mat-twl-sage${n}`]).sort());
    const rows = (await loadIntercompany()).transfers.filter((t) => t.refId === "customs-mat-twl-sage");
    expect(new Set(rows.map((t) => t.sgJournal)).size).toBe(2);
    expect(new Set(rows.map((t) => t.inJournal)).size).toBe(2);
    const big = rows.find((t) => t.qty === 30)!;
    const small = rows.find((t) => t.qty === 10)!;
    expect(big.price! / small.price!).toBeCloseTo(3, 1);
  });
});
