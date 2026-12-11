"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { useSession } from "@/src/data/session";

/** The handheld frame: a top bar and a single column, no sidebar. */
export function HandheldShell({ children }: { children: ReactNode }) {
  const { user } = useSession();
  return (
    <div className="min-h-screen bg-background text-foreground print:hidden">
      <header className="flex h-16 items-center justify-between gap-3 border-b border-border bg-card px-4">
        <span className="text-base font-semibold">{user.name}</span>
        <Link href="/today" className="flex min-h-12 items-center rounded-md px-3 text-sm font-semibold underline">
          Back to console
        </Link>
      </header>
      <main className="mx-auto flex max-w-md flex-col gap-3 p-4">{children}</main>
    </div>
  );
}
