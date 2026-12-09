"use client";

import { Menu, Search } from "lucide-react";
import { useEffect, useRef } from "react";

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || t?.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      ref.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex h-15 items-center gap-3 px-6">
      <button
        type="button"
        onClick={onMenu}
        aria-label="Open menu"
        className="rounded-md p-2 text-foreground lg:hidden"
      >
        <Menu className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
      <label className="relative block w-full max-w-[490px]">
        <span className="sr-only">Search</span>
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          strokeWidth={1.75}
          aria-hidden
        />
        <input
          ref={ref}
          type="search"
          placeholder="Find a style, an order, a person — or ask Pavii"
          className="h-9 w-full rounded-lg border border-border bg-card pl-9 pr-10 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        />
        <kbd className="pointer-events-none absolute right-2 top-1/2 flex size-[18px] -translate-y-1/2 items-center justify-center rounded bg-muted font-mono text-[11px]">
          /
        </kbd>
      </label>
      <p
        role="status"
        className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-success"
      >
        <span className="size-1.5 rounded-full bg-success" aria-hidden />
        Online · all saved
      </p>
    </div>
  );
}
