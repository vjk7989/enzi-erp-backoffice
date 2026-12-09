"use client";

import type { UserRole } from "@enzi/domain";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  cn,
  toast,
} from "@enzi/ui";
import { Check, ChevronsUpDown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useSession } from "@/src/data/session";
import { useTodayQueue } from "@/src/modules/attention/use-today-queue";

import { groupLabels, nav, type NavGroup, type NavItem } from "./nav";

const roleLine: Record<UserRole, string> = {
  founder: "Founder",
  sourcing: "Buying and sourcing",
  designer: "Design",
  qc: "Quality",
  finance: "Finance",
  warehouse: "Warehouse",
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

function UserCard() {
  const { user, users, setUser } = useSession();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Signed in as ${user.name}. Switch the demo user`}
        className="flex w-full items-center gap-2.5 rounded-lg bg-sidebar-card p-2.5 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-sidebar-accent text-[11px] font-bold text-sidebar-accent-foreground">
          {initials(user.name)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-sidebar-accent-foreground">{user.name}</span>
          <span className="block text-xs text-sidebar-muted-foreground">{roleLine[user.role]}</span>
        </span>
        <ChevronsUpDown className="size-4 text-sidebar-muted-foreground" strokeWidth={1.75} aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        <DropdownMenuLabel>Use the console as</DropdownMenuLabel>
        {users.map((u) => (
          <DropdownMenuItem
            key={u.id}
            onSelect={() => {
              setUser(u.id);
              toast(`You are now using the console as ${u.name}.`);
            }}
          >
            <span className="flex-1">
              <span className="block font-medium">{u.name}</span>
              <span className="block text-xs text-muted-foreground">{roleLine[u.role]}</span>
            </span>
            {u.id === user.id && <Check strokeWidth={1.75} aria-label="Current user" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const groupOrder: NavGroup[] = ["top", "operations", "selling", "company"];

function itemClass(active: boolean) {
  return cn(
    "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent",
    active && "bg-sidebar-accent font-semibold text-sidebar-accent-foreground",
  );
}

function Item({ item, path, count }: { item: NavItem; path: string; count?: number }) {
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
        {count !== undefined && count > 0 && (
          <span className="ml-auto rounded bg-sidebar-primary px-1.5 text-[11px] font-bold text-sidebar-primary-foreground">
            {count}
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
  const { toGo } = useTodayQueue();
  return (
    <nav aria-label="Main" className="flex h-full flex-col bg-sidebar px-3 text-sidebar-foreground">
      <div className="flex h-15 items-center justify-between">
        <span className="font-display text-lg font-extrabold tracking-[0.12em] text-sidebar-accent-foreground">
          ENZI
        </span>
        <span className="text-xs text-sidebar-muted-foreground">Head office</span>
      </div>
      <UserCard />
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
                  <Item key={i.href} item={i} path={path} count={i.href === "/today" ? toGo : undefined} />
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
