"use client";

import { cn } from "@enzi/ui";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { groupLabels, nav, type NavGroup, type NavItem } from "./nav";

const groupOrder: NavGroup[] = ["top", "operations", "selling", "company"];

function itemClass(active: boolean) {
  return cn(
    "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent",
    active && "bg-sidebar-accent font-semibold text-sidebar-accent-foreground",
  );
}

function Item({ item, path }: { item: NavItem; path: string }) {
  const Icon = item.icon;
  const inModule = path === item.href || path.startsWith(`${item.href}/`);
  const active = inModule && !item.children;
  return (
    <li>
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={itemClass(active)}
      >
        <Icon className="size-4" strokeWidth={1.75} aria-hidden />
        <span>{item.label}</span>
        {item.count !== undefined && (
          <span className="ml-auto rounded bg-sidebar-primary px-1.5 text-[11px] font-bold text-sidebar-primary-foreground">
            {item.count}
          </span>
        )}
      </Link>
      {item.children && inModule && (
        <ul className="mt-1 ml-4 space-y-0.5 border-l border-sidebar-border pl-2">
          {item.children.map((c) => (
            <li key={c.href}>
              <Link
                href={c.href}
                aria-current={path === c.href ? "page" : undefined}
                className={cn(itemClass(path === c.href), "py-1.5 text-[13px]")}
              >
                {c.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function Sidebar() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex h-full flex-col bg-sidebar px-3 text-sidebar-foreground">
      <div className="flex h-15 items-center justify-between">
        <span className="font-display text-lg font-extrabold tracking-[0.12em] text-sidebar-accent-foreground">
          ENZI
        </span>
        <span className="text-xs text-sidebar-muted-foreground">Head office</span>
      </div>
      <div className="flex items-center gap-2.5 rounded-lg bg-sidebar-card p-2.5">
        <span className="flex size-7 items-center justify-center rounded-full bg-sidebar-accent text-[11px] font-bold text-sidebar-accent-foreground">
          AR
        </span>
        <div>
          <p className="text-sm font-semibold text-sidebar-accent-foreground">Aditi Rao</p>
          <p className="text-xs text-sidebar-muted-foreground">Buying and sourcing</p>
        </div>
      </div>
      <div className="mt-4 flex flex-1 flex-col overflow-y-auto">
        {groupOrder.map((g) => (
          <div key={g} className={g === "top" ? undefined : "mt-5"}>
            {groupLabels[g] && (
              <p className="mb-2 px-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-sidebar-muted-foreground">
                {groupLabels[g]}
              </p>
            )}
            <ul className="space-y-0.5">
              {nav
                .filter((i) => i.group === g)
                .map((i) => (
                  <Item key={i.href} item={i} path={path} />
                ))}
            </ul>
          </div>
        ))}
        <ul className="mt-auto pt-4 pb-3">
          {nav
            .filter((i) => i.group === "settings")
            .map((i) => (
              <Item key={i.href} item={i} path={path} />
            ))}
        </ul>
      </div>
    </nav>
  );
}
