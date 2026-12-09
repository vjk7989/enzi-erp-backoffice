import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/quote-requests.json";

import { RfqSchema, type Rfq } from "@enzi/domain/procurement/quote-request";

export const quoteRepo = createLocalRepository({
  name: "quote-requests",
  schema: RfqSchema,
  seed: seed as unknown as Omit<Rfq, "createdAt" | "updatedAt">[],
  version: 1,
});

export const quoteHooks = createEntityHooks("quote-requests", quoteRepo);
