"use client";

import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

import { AreaGuard } from "./area-guard";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

export function ConsoleShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = openFor === path; // any navigation closes the mobile sheet

  return (
    <div className="min-h-screen bg-background text-foreground">
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setOpenFor(null)}
          aria-hidden
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-52 transition-transform lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <Sidebar />
      </aside>
      <div className="lg:pl-52">
        <Topbar onMenu={() => setOpenFor(path)} />
        <main className="px-6 pb-12 pt-6">
          <AreaGuard>{children}</AreaGuard>
        </main>
      </div>
    </div>
  );
}
