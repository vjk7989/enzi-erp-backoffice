import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/samples.json";

import { awaitingSlot, SampleSchema, type Sample } from "@enzi/domain/procurement/sample";
import { statusLabel } from "@enzi/domain/procurement/requisition";

export const sampleRepo = createLocalRepository({
  name: "samples",
  schema: SampleSchema,
  seed: seed as unknown as Omit<Sample, "createdAt" | "updatedAt">[],
  version: 1,
});

export const sampleHooks = createEntityHooks("samples", sampleRepo);

/** What the list and pills say: who it is waiting for, rather than the stored status. */
export function sampleState(s: Pick<Sample, "status">): string {
  const slot = awaitingSlot(s);
  return slot ? `Awaiting ${slot}` : statusLabel(s.status);
}
