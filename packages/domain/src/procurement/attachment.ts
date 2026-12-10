import { z } from "zod";

export const AttachmentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  sizeBytes: z.number().int().min(0),
  type: z.string(),
  /** Only for an image or PDF within the size limit; otherwise the file's details are all that is kept. */
  dataUrl: z.string().optional(),
  addedBy: z.string(),
  addedAt: z.string(),
});
export type Attachment = z.infer<typeof AttachmentSchema>;

export const ATTACHMENT_MAX_BYTES = 300 * 1024;

/** True when the file itself is kept (image or PDF, at most 300 KB). SVG is never kept: it can carry script. */
export const keepsFile = (f: { sizeBytes: number; type: string }) =>
  f.sizeBytes <= ATTACHMENT_MAX_BYTES && ((f.type.startsWith("image/") && f.type !== "image/svg+xml") || f.type === "application/pdf");
