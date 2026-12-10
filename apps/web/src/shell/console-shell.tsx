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
    <div className="min-h-screen bg-background text-foreground print:min-h-0">
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setOpenFor(null)}
          aria-hidden
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-52 transition-transform lg:translate-x-0 print:hidden ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <Sidebar />
      </aside>
      <div className="lg:pl-52 print:pl-0">
        <div className="print:hidden">
          <Topbar onMenu={() => setOpenFor(path)} />
        </div>
        <main className="px-6 pb-12 pt-6 print:p-0">
          <AreaGuard>{children}</AreaGuard>
        </main>
      </div>
    </div>
  );
}
