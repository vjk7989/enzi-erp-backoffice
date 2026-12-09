"use client";

import { Menu } from "lucide-react";
import { useEffect, useRef } from "react";

import { GlobalSearch } from "@/src/modules/search/global-search";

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
      <GlobalSearch inputRef={ref} />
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
