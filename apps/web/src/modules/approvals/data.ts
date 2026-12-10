import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/approval-rules.json";
import { ApprovalRuleSchema, type ApprovalRule } from "@enzi/domain/procurement/approvals";

export const approvalRuleRepo = createLocalRepository<ApprovalRule>({
  name: "approval-rules",
  schema: ApprovalRuleSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "rule",
});
export const approvalRuleHooks = createEntityHooks("approval-rules", approvalRuleRepo);

const ALL = { pageSize: 500 };

/** The rules, and whether they have loaded: an order must not be sent before they are known. */
export function useApprovalRules(): { rules: ApprovalRule[]; loading: boolean } {
  const { data, isLoading } = approvalRuleHooks.useList(ALL);
  return { rules: data?.items ?? [], loading: isLoading };
}
