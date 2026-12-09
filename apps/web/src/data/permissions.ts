import type { UserRole } from "@enzi/domain";

export type Action = "po.raise" | "po.changePrice" | "sample.approve" | "stock.adjust";

// Discovery answers: 2.8 sourcing or founder raises a PO, founder changes price;
// 2.6 designer and founder approve a sample; 6.8 head office adjusts stock
// (head office = founder, sourcing, finance; not warehouse, QC or designer).
const RULES: Record<Action, readonly UserRole[]> = {
  "po.raise": ["sourcing", "founder"],
  "po.changePrice": ["founder"],
  "sample.approve": ["designer", "founder"],
  "stock.adjust": ["founder", "sourcing", "finance"],
};

export function can(user: { role: UserRole } | undefined, action: Action): boolean {
  return !!user && Object.hasOwn(RULES, action) && RULES[action].includes(user.role);
}
