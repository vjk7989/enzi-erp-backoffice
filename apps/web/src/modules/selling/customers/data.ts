"use client";

import { CustomerSchema, enrol, findOrCreateByPhone, type Customer, type EnrolInput } from "@enzi/domain/sales/customer";
import { ReviewSchema, type Review } from "@enzi/domain/sales/review";
import { localToday } from "@enzi/domain/dates";
import { issueGoodwill, nextGoodwillNumber, type CreditEntry, type CreditResult } from "@enzi/domain/sales/store-credit";
import type { PointEntry } from "@enzi/domain/sales/loyalty";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import { useSession } from "@/src/data/session";
import creditSeed from "@/src/data/seed/selling/credit-entries.json";
import customerSeed from "@/src/data/seed/selling/customers.json";
import loyaltySeed from "@/src/data/seed/selling/loyalty-entries.json";
import reviewSeed from "@/src/data/seed/selling/reviews.json";

export const ALL = { pageSize: 10_000 } as const;
const stamp = { createdAt: z.string(), updatedAt: z.string() };
/** A real calendar day, YYYY-MM-DD. */
const isRealDay = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
const DaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDay, "Not a real date");
type Row<T> = T & { id: string; createdAt: string; updatedAt: string };

export const customerRepo = createLocalRepository<Row<Customer>>({
  name: "customers",
  schema: CustomerSchema.extend(stamp),
  seed: customerSeed as never,
  version: 1,
  idPrefix: "cus",
});
export const customerHooks = createEntityHooks("customers", customerRepo);

const PointRowSchema = z.object({
  id: z.string(),
  ...stamp,
  at: DaySchema,
  customerId: z.string(),
  kind: z.enum(["earn", "redeem", "reverse", "restore"]),
  points: z.number().int().positive(),
  ref: z.string(),
});
export const pointsRepo = createLocalRepository<Row<PointEntry>>({
  name: "loyalty-entries",
  schema: PointRowSchema,
  seed: loyaltySeed as never,
  version: 1,
  idPrefix: "pt",
});
export const pointsHooks = createEntityHooks("loyalty-entries", pointsRepo);

const CreditRowSchema = z.object({
  id: z.string(),
  ...stamp,
  at: DaySchema,
  customerId: z.string(),
  kind: z.enum(["issue", "spend", "reverse"]),
  amount: z.number().positive(),
  ref: z.string(),
  goodwill: z.object({ reason: z.string().min(1), by: z.string() }).optional(),
});
export const creditRepo = createLocalRepository<Row<CreditEntry>>({
  name: "credit-entries",
  schema: CreditRowSchema,
  seed: creditSeed as never,
  version: 1,
  idPrefix: "cr",
});
export const creditHooks = createEntityHooks("credit-entries", creditRepo);

export const reviewRepo = createLocalRepository<Row<Review>>({
  name: "reviews",
  schema: ReviewSchema,
  seed: reviewSeed as never,
  version: 1,
  idPrefix: "rev",
});
export const reviewHooks = createEntityHooks("reviews", reviewRepo);

export const isMember = (c: Customer) => c.member !== undefined;

export type EnrolOutcome = { ok: true; customer: Customer } | { ok: false; error: string };

let queue: Promise<unknown> = Promise.resolve(); // one write at a time, so two calls cannot both pass one check (phone, goodwill limit)

/** Finds or creates the guest for this phone, checks the demo code, and saves the member. */
export function useEnrol() {
  const qc = useQueryClient();
  const run = async (phone: string, otp: string, input: Omit<EnrolInput, "memberCount" | "now">): Promise<EnrolOutcome> => {
    const all = (await customerRepo.list(ALL)).items;
    const found = findOrCreateByPhone(all, phone);
    if (!found.ok) return found;
    const res = enrol(found.customer, otp, { ...input, memberCount: all.filter(isMember).length, now: new Date() });
    if (!res.ok) return res;
    const { id, ...rest } = res.customer;
    const saved = found.created ? await customerRepo.create(rest) : await customerRepo.update(id, { member: res.customer.member });
    await qc.invalidateQueries({ queryKey: ["customers"] });
    return { ok: true, customer: saved };
  };
  return (phone: string, otp: string, input: Omit<EnrolInput, "memberCount" | "now">) => {
    const next = queue.then(() => run(phone, otp, input));
    queue = next.catch(() => undefined);
    return next;
  };
}

const giving = new Map<string, Promise<CreditResult>>(); // a double click joins the first request

/** Gives goodwill store credit: checks and writes inside the queue, on fresh reads. */
export function useGiveGoodwill() {
  const qc = useQueryClient();
  const { user } = useSession();
  return (i: { customerId: string; amount: number; reason: string }): Promise<CreditResult> => {
    const key = JSON.stringify([user.id, i.customerId, i.amount, i.reason]);
    const running = giving.get(key);
    if (running) return running;
    const next = queue.then(async (): Promise<CreditResult> => {
      const entries = (await creditRepo.list(ALL)).items;
      const res = issueGoodwill(entries, { ...i, number: nextGoodwillNumber(entries), today: localToday() }, user);
      if (res.ok) await creditRepo.create(res.entry);
      return res;
    });
    queue = next.catch(() => undefined);
    const guarded = next.finally(() => {
      giving.delete(key);
      void qc.invalidateQueries();
    });
    giving.set(key, guarded);
    return guarded;
  };
}
