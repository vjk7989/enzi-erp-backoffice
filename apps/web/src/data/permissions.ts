// The rules live in @enzi/domain/access (ADR-030); this keeps the old import path working.
export { can } from "@enzi/domain/access";

export type Action = "po.raise" | "po.changePrice" | "sample.approve" | "stock.adjust";
