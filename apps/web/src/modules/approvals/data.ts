import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import delegationSeed from "@/src/data/seed/buying/approval-delegations.json";
import seed from "@/src/data/seed/buying/approval-rules.json";
import { useSession, type SessionUser } from "@/src/data/session";
import type { UserRole } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { ApprovalRuleSchema, DelegationSchema, actsFor, type ApprovalRule, type Delegation } from "@enzi/domain/procurement/approvals";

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

export const delegationRepo = createLocalRepository<Delegation>({
  name: "approval-delegations",
  schema: DelegationSchema,
  seed: delegationSeed as never,
  version: 1,
  idPrefix: "dlg",
});
export const delegationHooks = createEntityHooks("approval-delegations", delegationRepo);

/** The signed-in person, plus whom they approve for today (R8). */
export function useActingUser(): SessionUser & { actsFor: { role: UserRole; name: string }[] } {
  const { user, users } = useSession();
  const { data } = delegationHooks.useList(ALL);
  return { ...user, actsFor: actsFor(user.id, data?.items ?? [], users, localToday()) };
}
