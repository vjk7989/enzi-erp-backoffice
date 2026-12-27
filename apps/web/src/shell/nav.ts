import { AREAS, type AreaId } from "@enzi/domain/access";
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
  Users,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

export type NavGroup = "top" | "operations" | "selling" | "company" | "settings";

export type NavChild = {
  label: string;
  href: string;
  /** Set when the page belongs to a different area than the item it sits under. */
  area?: AreaId;
};

export type NavItem = {
  label: string;
  /** The part of the console this belongs to; who sees it is decided in `@enzi/domain/access`. */
  area: AreaId;
  href: string;
  icon: LucideIcon;
  group: NavGroup;
  children?: NavChild[];
};

export const groupLabels: Record<NavGroup, string | null> = {
  top: null,
  operations: "Operations",
  selling: "Selling",
  company: "Company",
  settings: null,
};

export const nav: NavItem[] = [
  { label: "Today", href: "/today", area: "today", icon: Sun, group: "top" },
  { label: "Needs attention", href: "/needs-attention", area: "attention", icon: TriangleAlert, group: "top" },
  {
    label: "Buying",
    href: "/buying",
    area: "buying",
    icon: FileText,
    group: "operations",
    children: [
      { label: "Overview", href: "/buying" },
      { label: "Requisitions", href: "/buying/requisitions" },
      { label: "Suggested buys", href: "/buying/suggested-buys" },
      { label: "Quotes", href: "/buying/quotes" },
      { label: "Samples", href: "/buying/samples" },
      { label: "Purchase orders", href: "/buying/purchase-orders" },
      { label: "Budgets", href: "/buying/budgets" },
      { label: "Incoming shipments", href: "/buying/shipments" },
      { label: "Receipts", href: "/buying/receipts" },
      { label: "Supplier invoices", href: "/buying/invoices" },
      { label: "Jobber bills", href: "/buying/jobber-bills" },
      { label: "Returns and notes", href: "/buying/returns" },
      { label: "Suppliers", href: "/buying/suppliers" },
      { label: "Materials", href: "/buying/materials" },
      { label: "Contracts", href: "/buying/contracts" },
      { label: "PO templates", href: "/buying/templates" },
      { label: "Price lists", href: "/buying/price-lists" },
      { label: "Reports", href: "/buying/reports", area: "reports" },
    ],
  },
  {
    label: "Stock",
    href: "/stock",
    area: "stock",
    icon: Box,
    group: "operations",
    children: [
      { label: "Overview", href: "/stock" },
      { label: "Styles and sizes", href: "/stock/styles" },
      { label: "Bundles", href: "/stock/bundles" },
      { label: "Locations", href: "/stock/locations" },
      { label: "Transfers", href: "/stock/transfers" },
      { label: "Moves within a place", href: "/stock/moves" },
      { label: "Adjustments", href: "/stock/adjustments" },
      { label: "Conversions", href: "/stock/conversions" },
      { label: "Counts", href: "/stock/counts" },
      { label: "Stock levels", href: "/stock/levels" },
      { label: "Replenishment", href: "/stock/replenishment" },
      { label: "Inspection", href: "/stock/inspection" },
      { label: "Fabric rolls", href: "/stock/rolls" },
      { label: "Reports", href: "/stock/reports" },
    ],
  },
  {
    label: "Warehouse",
    href: "/warehouse",
    area: "warehouse",
    icon: Warehouse,
    group: "operations",
    children: [
      { label: "Overview", href: "/warehouse" },
      { label: "My tasks", href: "/warehouse/tasks" },
      { label: "Expected arrivals", href: "/warehouse/expected" },
      { label: "Arrivals", href: "/warehouse/arrivals" },
      { label: "Put away", href: "/warehouse/putaway" },
      { label: "Transfer picks", href: "/warehouse/transfer-batches" },
      { label: "Online picks", href: "/warehouse/order-picks" },
      { label: "Manifests", href: "/warehouse/manifests" },
      { label: "Labels", href: "/warehouse/labels" },
      { label: "Reports", href: "/warehouse/reports" },
    ],
  },
  {
    label: "Making",
    href: "/making",
    area: "making",
    icon: Shirt,
    group: "operations",
    children: [
      { label: "Production", href: "/making" },
      { label: "Job work", href: "/making/job-work" },
      { label: "Work in progress", href: "/making/wip" },
      { label: "Leftover at factories", href: "/making/leftovers" },
      { label: "Tech packs", href: "/making/tech-packs" },
      { label: "Inspections", href: "/making/inspections" },
      { label: "Defect types", href: "/making/defects" },
      { label: "Corrective actions", href: "/making/actions" },
      { label: "Factory scorecard", href: "/making/factories" },
    ],
  },
  {
    label: "Selling",
    href: "/selling",
    area: "selling",
    icon: ShoppingBag,
    group: "selling",
    children: [
      { label: "Overview", href: "/selling" },
      { label: "Orders", href: "/selling/orders" },
      { label: "Shipments", href: "/selling/shipments" },
      { label: "Customer returns", href: "/selling/customer-returns" },
      { label: "Till", href: "/selling/till" },
      { label: "Till sessions", href: "/selling/till-sessions" },
      { label: "Business customers", href: "/selling/business-customers" },
      { label: "Business orders", href: "/selling/business-orders" },
      { label: "Customers and members", href: "/selling/customers" },
      { label: "Promotions", href: "/selling/promotions" },
      { label: "Customer cases", href: "/selling/cases" },
      { label: "Tax invoices", href: "/selling/tax-invoices" },
      { label: "Sales targets", href: "/selling/targets" },
      { label: "Sales reports", href: "/selling/reports" },
    ],
  },
  {
    label: "Money",
    href: "/money",
    area: "money",
    icon: IndianRupee,
    group: "company",
    children: [
      { label: "Overview", href: "/money" },
      { label: "Journals", href: "/money/journals" },
      { label: "Periods", href: "/money/periods" },
      { label: "Books", href: "/money/books" },
      { label: "Payables", href: "/money/payables" },
      { label: "Receivables", href: "/money/receivables" },
      { label: "Payment runs", href: "/money/payment-runs" },
      { label: "Claims", href: "/money/claims" },
      { label: "Bank and cash", href: "/money/bank" },
      { label: "Landed cost", href: "/money/landed-costs" },
      { label: "Intercompany", href: "/money/intercompany" },
      { label: "Store money", href: "/money/store-money" },
      { label: "Reports", href: "/money/reports" },
    ],
  },
  { label: "Reports", href: "/reports", area: "reports", icon: ChartColumn, group: "company" },
  { label: "Staff", href: "/staff", area: "staff", icon: Users, group: "company" },
  { label: "Settings", href: "/settings", area: "settings", icon: SlidersHorizontal, group: "settings" },
];

const AREAS_LABEL = Object.fromEntries(AREAS.map((a) => [a.id, a.label])) as Record<AreaId, string>;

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

/**
 * The area a path belongs to, with its label, or undefined for paths outside the menu (sign-in, not found).
 * A Buying sub-page can name its own area (Buying reports are in Reports); otherwise the item's area applies.
 */
export function areaForPath(path: string): { area: AreaId; label: string } | undefined {
  const clean = path.split(/[?#]/)[0].replace(/\/{2,}/g, "/");
  const p = clean.length > 1 ? clean.replace(/\/+$/, "") : clean;
  const under = (href: string) => p === href || p.startsWith(`${href}/`);
  // Payroll sits under /staff but is its own area: a store manager, who sees Staff, must not reach it.
  if (under("/staff/payroll")) return { area: "payroll", label: AREAS_LABEL.payroll };
  for (const item of nav) {
    const child = item.children?.find((c) => c.area && under(c.href));
    if (child?.area) return { area: child.area, label: AREAS_LABEL[child.area] };
  }
  const item = nav.find((i) => under(i.href));
  return item ? { area: item.area, label: AREAS_LABEL[item.area] } : undefined;
}
