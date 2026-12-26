import { toast } from "@enzi/ui";

/** True when the browser refused a write because storage is full. */
export const isStorageFull = (e: unknown): boolean => e instanceof DOMException && e.name === "QuotaExceededError";

/** Says why a save failed. A full storage already has its app-wide message (AppProviders), so it adds nothing. */
export function toastFailure(e: unknown, fallback = "That did not save. Try again."): void {
  if (!isStorageFull(e)) toast(e instanceof Error ? e.message : fallback);
}
