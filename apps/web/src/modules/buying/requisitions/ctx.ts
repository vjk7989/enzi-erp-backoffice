"use client";

import { useSession } from "@/src/data/session";

import type { Ctx } from "./domain";

/** Who is acting; `at` is read when an action runs, so ask for it then. */
export function useActor(): { user: Ctx["user"]; ctx: () => Ctx } {
  const { user } = useSession();
  return { user, ctx: () => ({ user, at: new Date().toISOString() }) };
}
