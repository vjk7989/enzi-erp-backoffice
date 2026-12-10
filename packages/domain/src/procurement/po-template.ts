import { z } from "zod";
import { UOMS } from "../masters";

export const TEMPLATE_STATUSES = ["draft", "pending-approval", "approved", "archived"] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];

export const TemplateLineSchema = z.object({
  id: z.string().min(1),
  materialId: z.string().min(1),
  qty: z.number().positive(),
  uom: z.enum(UOMS),
  rate: z.number().nonnegative().optional(),
});
export type TemplateLine = z.infer<typeof TemplateLineSchema>;

export const TemplateHistorySchema = z.object({ at: z.string(), by: z.string(), text: z.string() });

export const PoTemplateSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  name: z.string().trim().min(1),
  supplierId: z.string().min(1).optional(),
  companyId: z.string().min(1),
  currency: z.string().min(1),
  lines: z.array(TemplateLineSchema).min(1),
  notes: z.string(),
  status: z.enum(TEMPLATE_STATUSES),
  history: z.array(TemplateHistorySchema),
});
export type PoTemplate = z.infer<typeof PoTemplateSchema>;

/** What a form submits: everything but the repository-stamped fields and the lifecycle. */
export const PoTemplateInputSchema = PoTemplateSchema.omit({ id: true, createdAt: true, updatedAt: true, status: true, history: true });
export type PoTemplateInput = z.infer<typeof PoTemplateInputSchema>;

const a = (word: string) => (/^[aeiou]/i.test(word) ? "An" : "A");
const statusWord = (t: Pick<PoTemplate, "status">) => t.status.replace("-", " ");

const addHistory = (t: PoTemplate, by: string, at: string, text: string): PoTemplate["history"] => [{ at, by, text }, ...t.history];

function move(t: PoTemplate, from: TemplateStatus, to: TemplateStatus, by: string, at: string, text: string, label: string): PoTemplate {
  if (t.status !== from) throw new Error(`${a(statusWord(t))} ${statusWord(t)} template cannot be ${label}.`);
  return { ...t, status: to, history: addHistory(t, by, at, text) };
}

/** Only a draft or an approved template can be changed. */
export const isTemplateEditable = (t: Pick<PoTemplate, "status">) => t.status === "draft" || t.status === "approved";

/** Whether a PO can be started from it. */
export const isTemplateUsable = (t: Pick<PoTemplate, "status">) => t.status === "approved";

export const submitTemplate = (t: PoTemplate, by: string, at: string) => move(t, "draft", "pending-approval", by, at, "Sent for approval", "sent for approval");

/**
 * The one place a template is approved. Who may approve is checked by the caller (`template.approve`).
 * The approval engine (SB1.1) replaces this body later.
 */
export const approveTemplate = (t: PoTemplate, by: string, at: string) => move(t, "pending-approval", "approved", by, at, "Approved", "approved");

export function rejectTemplate(t: PoTemplate, by: string, at: string, note: string): PoTemplate {
  const reason = note.trim();
  if (!reason) throw new Error("Say why it is sent back.");
  return move(t, "pending-approval", "draft", by, at, `Sent back: ${reason}`, "sent back");
}

export function archiveTemplate(t: PoTemplate, by: string, at: string): PoTemplate {
  if (t.status === "archived") throw new Error("This template is already archived.");
  return { ...t, status: "archived", history: addHistory(t, by, at, "Archived") };
}

/** Applies the changes; an approved template goes back to draft and has to be approved again. */
export function editTemplate(t: PoTemplate, patch: PoTemplateInput, by: string, at: string): PoTemplate {
  if (!isTemplateEditable(t)) throw new Error(`${a(statusWord(t))} ${statusWord(t)} template cannot be changed.`);
  const wasApproved = t.status === "approved";
  return {
    ...t,
    ...patch,
    status: "draft",
    history: addHistory(t, by, at, wasApproved ? "Changed, so it needs approval again" : "Changed the template"),
  };
}
