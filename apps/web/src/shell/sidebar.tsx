"use client";

import type { UserRole } from "@enzi/domain";
import { canSee } from "@enzi/domain/access";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  cn,
  toast,
} from "@enzi/ui";
import { ChevronsUpDown } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Component, type ReactNode } from "react";

import { useSession } from "@/src/data/session";

import { groupLabels, nav, type NavGroup, type NavItem } from "./nav";

// The count needs the data of almost every module, so it loads by itself; the menu never waits for it.
const TodayCount = dynamic(() => import("./today-count").then((m) => m.TodayCount), { ssr: false });

/** The count is an extra: if its code or its sum fails, the menu stays without it. */
class Optional extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render = () => (this.state.failed ? null : this.props.children);
}

const roleLine: Record<UserRole, string> = {
  founder: "Founder",
  sourcing: "Buying and sourcing",
  designer: "Design",
  qc: "Quality",
  finance: "Finance",
  warehouse: "Warehouse",
  store: "Store",
  support: "Customer service",
  hr: "HR",
  auditor: "Audit, read only",
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

function UserCard() {
  const { user, signOut } = useSession();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Signed in as ${user.name}. Switch the demo user or sign out`}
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
        <DropdownMenuItem asChild>
          <Link href="/sign-in">Switch demo account</Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            signOut();
            toast("You are signed out.");
          }}
        >
          Sign out
        </DropdownMenuItem>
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

function Item({ item, path, badge }: { item: NavItem; path: string; badge?: ReactNode }) {
  const { user } = useSession();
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
        {badge}
      </Link>
      {item.children && inModule && (
        <ul className="mt-1 ml-4 space-y-0.5 border-l border-sidebar-border pl-2">
          {item.children.filter((c) => !c.area || canSee(user, c.area)).map((c) => (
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
  const { user } = useSession();
  const visible = nav.filter((i) => canSee(user, i.area));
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
        {groupOrder.filter((g) => visible.some((i) => i.group === g)).map((g) => (
          <div key={g} className={g === "top" ? undefined : "mt-5"}>
            {groupLabels[g] && (
              <p className="mb-2 px-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-sidebar-muted-foreground">
                {groupLabels[g]}
              </p>
            )}
            <ul className="space-y-0.5">
              {visible
                .filter((i) => i.group === g)
                .map((i) => (
                  <Item key={i.href} item={i} path={path} badge={i.href === "/today" && <Optional><TodayCount /></Optional>} />
                ))}
            </ul>
          </div>
        ))}
        <ul className="mt-auto pt-4 pb-3">
          {visible
            .filter((i) => i.group === "settings")
            .map((i) => (
              <Item key={i.href} item={i} path={path} />
            ))}
        </ul>
      </div>
    </nav>
  );
}
