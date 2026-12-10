"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { SESSION_KEY, useSession } from "@/src/data/session";
import { readUsers } from "@/src/data/users";

/**
 * Sends a signed-out visitor to /sign-in. It runs in the browser, so it works in a static export.
 * Nothing renders until someone is signed in, so a screen never shows a person's data to nobody.
 */
export function RequireSignIn({ children }: { children: ReactNode }) {
  const { signedIn } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (signedIn) return;
    // Ask storage directly: the first client render after hydration can still hold the "nobody" snapshot.
    const id = window.localStorage.getItem(SESSION_KEY);
    if (!readUsers().some((u) => u.id === id && u.status === "active")) router.replace("/sign-in");
  }, [signedIn, router]);

  return signedIn ? <>{children}</> : null;
}
