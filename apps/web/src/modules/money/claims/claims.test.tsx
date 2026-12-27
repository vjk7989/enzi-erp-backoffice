import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { ClaimInput } from "@enzi/domain/finance/claim";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { journalRepo } from "../data";
import { loadPostingData, pendingPostings, postNewEvents, sourceHref } from "../posting";
import { ClaimCard } from "./claim-card";
import { claimRepo, raiseClaimNow, recoverClaimNow } from "./data";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-01T10:00:00.000Z" };
const input: ClaimInput = { source: { type: "receipt", id: "r-1" }, companyId: "co-sg", against: "Blue Freight", about: "20 kg short", currency: "EUR", value: 400 };
const today = () => new Date().toLocaleDateString("en-CA");

beforeEach(() => localStorage.clear());

const card = (user: string) => {
  localStorage.setItem(SESSION_KEY, user);
  const { source, ...suggestion } = input;
  render(
    <AppProviders>
      <ClaimCard source={source} suggestion={suggestion} />
    </AppProviders>,
  );
};

it("saves once on a double click, on both actions", async () => {
  const two = await Promise.all([raiseClaimNow(input, finance), raiseClaimNow(input, finance)]);
  expect(two.map((r) => r.ok)).toEqual([true, false]);
  const money = { amount: 350, on: today() };
  const again = await Promise.all([recoverClaimNow("clm-000001", money, finance), recoverClaimNow("clm-000001", money, finance)]);
  expect(again.map((r) => r.ok)).toEqual([true, false]);
  expect((await claimRepo.list({})).total).toBe(1);
});

it("posts one journal per recovery, also after posting twice, and none while open", async () => {
  await raiseClaimNow(input, finance);
  await postNewEvents(finance);
  const mine = async () => (await journalRepo.list({ pageSize: 10_000 })).items.filter((j) => j.source !== "manual" && j.source.type === "claim-recovery");
  expect(await mine()).toHaveLength(0);
  await recoverClaimNow("clm-000001", { amount: 350, on: today() }, finance);
  await postNewEvents(finance);
  await postNewEvents(finance);
  expect(await mine()).toHaveLength(1);
  expect((await mine())[0]!.date).toBe(today());
  expect(sourceHref("claim-recovery", "clm-000001")).toBe("/money/claims");
});

it("gives an exception with its reason for a locked date", async () => {
  await raiseClaimNow(input, finance);
  await recoverClaimNow("clm-000001", { amount: 350, on: today() }, finance);
  const data = await loadPostingData();
  const periods = data.periods.map((p) => (p.start <= today() && today() <= p.end ? { ...p, status: "closed" as const } : p));
  const e = pendingPostings({ ...data, periods }).exceptions.find((x) => x.sourceType === "claim-recovery");
  expect(e?.reason).toMatch(/closed|period/i);
});

it("finance raises and records money, then sees the bank note", async () => {
  card("usr-farah");
  fireEvent.click(await screen.findByRole("button", { name: "Raise a claim" }));
  fireEvent.click(screen.getByRole("button", { name: "Save claim" }));
  fireEvent.click(await screen.findByRole("button", { name: "Record money" }));
  fireEvent.change(within(screen.getByRole("dialog")).getByLabelText("Amount that came (EUR)"), { target: { value: "350" } });
  fireEvent.click(screen.getByRole("button", { name: "Save money" }));
  expect(await screen.findByText(/Do not post the bank line to 4200/)).toBeInTheDocument();
});

it("shows no money buttons to someone who may not post", async () => {
  await raiseClaimNow(input, finance);
  card("usr-aditi");
  await waitFor(() => expect(screen.getByText("CLM-000001")).toBeInTheDocument());
  expect(screen.queryByRole("button", { name: "Record money" })).not.toBeInTheDocument();
});
