"use client";

import { canSee } from "@enzi/domain/access";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { useSession } from "@/src/data/session";

import { AccessDenied } from "./access-denied";
import { areaForPath } from "./nav";

/** Replaces a page with "You don't have access" when its area is not in the person's role. Runs in the browser. */
export function AreaGuard({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { user } = useSession();
  const hit = areaForPath(path);
  if (hit && !canSee(user, hit.area)) return <AccessDenied area={hit.label} />;
  return <>{children}</>;
}
