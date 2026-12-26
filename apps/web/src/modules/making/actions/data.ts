import { CorrectiveActionSchema, type CorrectiveAction } from "@enzi/domain/production/corrective-action";
import type { StatusTone } from "@enzi/ui";

import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/making/corrective-actions.json";
import { recordHref } from "@/src/shell/links";

export const actionRepo = createLocalRepository({
  name: "corrective-actions",
  schema: CorrectiveActionSchema,
  seed: seed as unknown as Omit<CorrectiveAction, "createdAt" | "updatedAt">[],
  version: 1,
  idPrefix: "ca",
});

export const actionHooks = createEntityHooks("corrective-actions", actionRepo);

export const STATUS_LABELS: Record<CorrectiveAction["status"], string> = { open: "Open", done: "Done, to check", closed: "Closed" };
export const STATUS_TONES: Record<CorrectiveAction["status"], StatusTone> = { open: "blue", done: "amber", closed: "green" };

export const SOURCE_LABELS: Record<NonNullable<CorrectiveAction["source"]>["type"], string> = { inspection: "Inspection", receipt: "Goods receipt", roll: "Fabric roll" };
export const sourceHref = ({ type, id }: NonNullable<CorrectiveAction["source"]>) =>
  type === "inspection" ? recordHref("inspections", id) : type === "receipt" ? recordHref("receipts", id) : `/stock/rolls/view?id=${encodeURIComponent(id)}`;
