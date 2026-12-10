import { can, type Account } from "@enzi/domain/access";

type Who = Pick<Account, "role" | "status"> | null | undefined;

// One helper per key, so every template and price-list screen asks the same question.
export const canManageTemplates = (user: Who) => can(user, "template.manage");
export const canApproveTemplates = (user: Who) => can(user, "template.approve");
export const canManagePriceLists = (user: Who) => can(user, "priceList.manage");
