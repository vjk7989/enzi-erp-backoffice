/** Stored carrier claims (E33.7). Every save runs in one queue with fresh reads, so a double click saves once. */
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

import { localToday } from "@enzi/domain/dates";
import { ClaimSchema, closeClaim, raiseClaim, recoverClaim, type Claim, type ClaimInput } from "@enzi/domain/finance/claim";
import type { Ctx, Result } from "@enzi/domain/procurement/requisition";

import { serial } from "../../making/tech-packs/data";

export const claimRepo = createLocalRepository<Claim>({ name: "money-claims", schema: ClaimSchema, seed: [], version: 1 });
export const claimHooks = createEntityHooks("money-claims", claimRepo);

const ALL = { pageSize: 10_000 } as const;
export type ClaimResult = { ok: true; claim: Claim } | { ok: false; error: string };

/** A new claim, numbered against every claim on file (R14). */
export const raiseClaimNow = (input: ClaimInput, ctx: Ctx): Promise<ClaimResult> =>
  serial(async () => {
    const made = raiseClaim(input, ctx, (await claimRepo.list(ALL)).items);
    if (!made.ok) return made;
    return { ok: true, claim: await claimRepo.createWithId(made.patch.number.toLowerCase(), made.patch) };
  });

/** Reads the claim fresh, applies the rule and saves what it returns. */
const change = (id: string, rule: (c: Claim) => Result<Partial<Claim>>): Promise<ClaimResult> =>
  serial(async () => {
    const claim = await claimRepo.get(id);
    if (!claim) return { ok: false, error: "We could not find this claim." };
    const made = rule(claim);
    if (!made.ok) return made;
    return { ok: true, claim: await claimRepo.update(id, made.patch) };
  });

export const recoverClaimNow = (id: string, money: { amount: number; on: string; ref?: string }, ctx: Ctx) =>
  change(id, (c) => recoverClaim(c, money, ctx, localToday()));

export const closeClaimNow = (id: string, reason: string, ctx: Ctx) => change(id, (c) => closeClaim(c, reason, ctx));
