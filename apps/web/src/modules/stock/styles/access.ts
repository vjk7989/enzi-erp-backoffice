import { can } from "@enzi/domain/access";
import type { SessionUser } from "@/src/data/session";

/** One place that says who may change styles. */
export const canManageStyles = (user: SessionUser | null | undefined) => can(user, "style.manage");
