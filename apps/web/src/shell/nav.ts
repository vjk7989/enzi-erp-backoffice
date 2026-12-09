import {
  Box,
  ChartColumn,
  FileText,
  IndianRupee,
  Shirt,
  ShoppingBag,
  SlidersHorizontal,
  Sun,
  TriangleAlert,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

export type NavGroup = "top" | "operations" | "selling" | "company" | "settings";

export type NavChild = { label: string; href: string };

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  group: NavGroup;
  children?: NavChild[];
  /** Count badge; static until demo data lands (S1.3.3). */
  count?: number;
};

export const groupLabels: Record<NavGroup, string | null> = {
  top: null,
  operations: "Operations",
  selling: "Selling",
  company: "Company",
  settings: null,
};

export const nav: NavItem[] = [
  { label: "Today", href: "/today", icon: Sun, group: "top", count: 4 },
  { label: "Needs attention", href: "/needs-attention", icon: TriangleAlert, group: "top" },
  {
    label: "Buying",
    href: "/buying",
    icon: FileText,
    group: "operations",
    children: [
      { label: "Overview", href: "/buying" },
      { label: "Requisitions", href: "/buying/requisitions" },
      { label: "Quotes", href: "/buying/quotes" },
      { label: "Samples", href: "/buying/samples" },
      { label: "Purchase orders", href: "/buying/purchase-orders" },
      { label: "Receipts", href: "/buying/receipts" },
      { label: "Supplier invoices", href: "/buying/invoices" },
      { label: "Returns and notes", href: "/buying/returns" },
      { label: "Suppliers", href: "/buying/suppliers" },
      { label: "Materials", href: "/buying/materials" },
      { label: "Contracts", href: "/buying/contracts" },
      { label: "Reports", href: "/buying/reports" },
    ],
  },
  { label: "Stock", href: "/stock", icon: Box, group: "operations" },
  { label: "Warehouse", href: "/warehouse", icon: Warehouse, group: "operations" },
  { label: "Making", href: "/making", icon: Shirt, group: "operations" },
  { label: "Selling", href: "/selling", icon: ShoppingBag, group: "selling" },
  { label: "Money", href: "/money", icon: IndianRupee, group: "company" },
  { label: "Reports", href: "/reports", icon: ChartColumn, group: "company" },
  { label: "Settings", href: "/settings", icon: SlidersHorizontal, group: "settings" },
];

export type NavMatch = { item: NavItem; child?: NavChild };

/** Resolve a path to its nav item (and Buying sub-page), or undefined. */
export function findNav(path: string): NavMatch | undefined {
  for (const item of nav) {
    const child = item.children?.find((c) => c.href === path);
    if (child) return { item, child };
    if (item.href === path) return { item };
  }
  return undefined;
}
