"use client";

import { buildMessage, type Message, type MessageCtx, type MessageEvent } from "@enzi/domain/sales/message";
import type { Customer } from "@enzi/domain/sales/customer";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

const MessageRowSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  at: z.string(),
  customerId: z.string(),
  channel: z.enum(["whatsapp", "email"]),
  event: z.enum(["order-confirmed", "shipped", "out-for-delivery", "delivered", "return-received", "refund-issued", "points-expiring"]),
  text: z.string(),
  refType: z.string(),
  refId: z.string(),
  status: z.literal("demo – not sent"),
});

/** The outbox: messages are written here and never sent. */
export const messageRepo = createLocalRepository<Message & { id: string; createdAt: string; updatedAt: string }>({
  name: "messages",
  schema: MessageRowSchema,
  seed: [],
  version: 1,
  idPrefix: "msg",
});
export const messageHooks = createEntityHooks("messages", messageRepo);

/** Writes one outbox message per customer the rules allow, skipping any already written today; returns how many were written. */
export function useSendMessages(event: MessageEvent, ctx: MessageCtx | ((c: Customer) => MessageCtx)) {
  const qc = useQueryClient();
  return async (customers: readonly Customer[]): Promise<number> => {
    const existing = (await messageRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
    // One message per customer, event and record a day: pressing the button twice writes nothing new.
    const key = (x: Pick<Message, "customerId" | "event" | "refId" | "at">) => `${x.customerId}|${x.event}|${x.refId}|${x.at.slice(0, 10)}`;
    const seen = new Set(existing.map(key));
    const built = customers.flatMap((c) => buildMessage(event, c, typeof ctx === "function" ? ctx(c) : ctx) ?? []).filter((x) => !seen.has(key(x)) && seen.add(key(x)));
    for (const m of built) await messageRepo.create(m);
    await qc.invalidateQueries({ queryKey: ["messages"] });
    return built.length;
  };
}
