import { withRateChange, type HsnCode, type RateChange } from "@enzi/domain/product/hsn";
import type { Department } from "@enzi/domain/product/hierarchy";
import type { Style } from "@enzi/domain/product/style";

import { departmentRepo } from "../product-setup/data";
import { styleRepo } from "../styles/data";
import { hsnRepo } from "./data";

/** Writes the dated rate to each code, one after the other. */
export async function applyRateChange(codes: HsnCode[], change: RateChange): Promise<void> {
  for (const c of codes) await hsnRepo.update(c.id, { rates: withRateChange(c, change).rates });
}

/** Moves the planned styles and departments to the new code, one after the other. */
export async function applyHsnMove(plan: { styles: Style[]; departments: Department[] }, to: string): Promise<void> {
  for (const s of plan.styles) await styleRepo.update(s.id, { hsn: to });
  for (const d of plan.departments) await departmentRepo.update(d.id, { hsn: to });
}
