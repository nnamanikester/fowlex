import {
  Bird,
  ChartColumn,
  CircleHelp,
  PiggyBank,
  ClipboardPen,
  Egg,
  FileSignature,
  HandCoins,
  House,
  Landmark,
  ReceiptText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sun,
  TrendingUp,
  Truck,
  UserRound,
  Users,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

import { can, type Permission, type Role } from "@/lib/auth/permissions";
import type { FeatureKey } from "@/lib/plans/features";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  permission?: Permission;
  /** The plan feature the page belongs to: shown with a lock when the plan doesn't include it. */
  feature?: FeatureKey;
  /** "G" then this key goes here (shown in the sidebar and the command palette). */
  key: string;
  /** Other words people search for it by, in the command palette. */
  keywords?: string;
};
export type NavGroup = { title: string; items: NavItem[] };

/** The sidebar, in the order the farm works. Items the role can't open are hidden. */
export const NAV: NavGroup[] = [
  {
    title: "Overview",
    items: [
      {
        href: "/today",
        label: "Today",
        icon: Sun,
        permission: "batch.read",
        key: "d",
        keywords: "summary glance birds deaths feed eggs sales owe needs",
      },
      {
        href: "/",
        label: "Overview",
        icon: House,
        permission: "finance.read",
        key: "h",
        keywords: "home dashboard summary today",
      },
    ],
  },
  {
    title: "Farm",
    items: [
      {
        href: "/batches",
        label: "Batches",
        icon: Bird,
        permission: "batch.read",
        key: "b",
        keywords: "birds chicks flock house placement mortality fcr growth",
      },
      {
        href: "/log",
        label: "Daily log",
        icon: ClipboardPen,
        permission: "log.write",
        key: "l",
        keywords: "deaths culls feed water weight today record",
      },
      {
        href: "/inventory",
        label: "Inventory",
        icon: Warehouse,
        permission: "inventory.read",
        key: "i",
        keywords: "stock feed bags drugs vaccines equipment low stock reorder",
      },
      {
        href: "/hatchery",
        label: "Hatchery",
        icon: Egg,
        permission: "batch.read",
        feature: "hatchery",
        key: "o",
        keywords: "incubators hatching eggs setting candling chicks breeders",
      },
      {
        href: "/suppliers",
        label: "Suppliers",
        icon: Truck,
        permission: "supplier.read",
        key: "u",
        keywords: "vendors hatchery feed mill purchases owed",
      },
    ],
  },
  {
    title: "Sales",
    items: [
      {
        href: "/customers",
        label: "Customers",
        icon: UserRound,
        permission: "customer.read",
        key: "c",
        keywords: "clients restaurants lounges hotels buyers statement credit",
      },
      {
        href: "/contracts",
        label: "Contracts",
        icon: FileSignature,
        permission: "contract.read",
        feature: "contracts",
        key: "t",
        keywords: "terms agreements price per kg per bird",
      },
      {
        href: "/sales",
        label: "Sales",
        icon: ShoppingCart,
        permission: "sales.read",
        key: "a",
        keywords: "orders deliveries sell birds",
      },
      {
        href: "/invoices",
        label: "Invoices",
        icon: ReceiptText,
        permission: "invoice.read",
        key: "v",
        keywords: "bills payments paystack overdue owed receivables",
      },
    ],
  },
  {
    title: "Money",
    items: [
      {
        href: "/finance",
        label: "Finance",
        icon: PiggyBank,
        permission: "finance.read",
        key: "m",
        keywords: "money profit loss cash in out owed owing receivables payables cash flow projection",
      },
      {
        href: "/wallet",
        label: "Wallet",
        icon: Landmark,
        permission: "wallet.read",
        feature: "online_payments",
        key: "w",
        keywords: "balance money top up withdraw bank statement transactions paystack",
      },
      {
        href: "/expenses",
        label: "Expenses",
        icon: Wallet,
        permission: "expense.read",
        key: "e",
        keywords: "spend costs receipts transport fuel approvals budget",
      },
      {
        href: "/reports",
        label: "Reports",
        icon: ChartColumn,
        permission: "finance.read",
        key: "r",
        keywords: "profit loss p&l cash flow aging export csv pdf",
      },
      {
        href: "/forecasts",
        label: "Forecasts",
        icon: TrendingUp,
        permission: "finance.read",
        feature: "analytics",
        key: "f",
        keywords: "predictions projection trend what if break even",
      },
    ],
  },
  {
    title: "Team",
    items: [
      {
        href: "/people",
        label: "People",
        icon: Users,
        permission: "people.read",
        key: "p",
        keywords: "staff workers employees attendance",
      },
      {
        href: "/payroll",
        label: "Payroll",
        icon: HandCoins,
        permission: "payroll.read",
        feature: "payroll",
        key: "y",
        keywords: "salary wages payslips advances pay staff",
      },
      {
        href: "/settings",
        label: "Settings",
        icon: Settings,
        permission: "settings.manage",
        key: "s",
        keywords: "business invoice prefix users invite houses approval limit",
      },
    ],
  },
];

export const ALL_ITEMS = NAV.flatMap((group) => group.items);

/** The groups and items a role can open; empty groups are dropped. */
export function navFor(role: Role): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.permission || can(role, i.permission)) })).filter(
    (g) => g.items.length,
  );
}

export const isActive = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

/** The help centre (src/app/(dashboard)/help): every role's, reached from the header and the account menu, not the sidebar. */
export const HELP_ITEM: NavItem = { href: "/help", label: "Help", icon: CircleHelp, key: "?" };

/** The help centre's own pages, by name. */
const HELP_CHILDREN: Record<string, string> = { "/help/contact": "Contact", "/help/messages": "Your messages" };

/** The person's own account (src/app/(dashboard)/account): every role's, from the account menu. */
export const ACCOUNT_ITEM: NavItem = { href: "/account", label: "My account", icon: ShieldCheck, key: "" };

/** The page you're on, for the breadcrumb: the nav item, plus a deeper page's own name. */
export function pageFor(pathname: string): { item?: NavItem; child?: string } {
  if (isActive(pathname, ACCOUNT_ITEM.href)) return { item: ACCOUNT_ITEM };
  if (isActive(pathname, HELP_ITEM.href))
    return {
      item: HELP_ITEM,
      child:
        pathname === HELP_ITEM.href
          ? undefined
          : (HELP_CHILDREN[pathname] ?? (pathname.startsWith("/help/topics/") ? "Topic" : "Guide")),
    };
  const item = [...ALL_ITEMS].sort((a, b) => b.href.length - a.href.length).find((i) => isActive(pathname, i.href));
  const child =
    item && pathname !== item.href && item.href !== "/"
      ? (CHILD_NAMES[pathname] ??
        (pathname.endsWith("/new") ? "New" : pathname.startsWith("/batches/houses/") ? "House" : "Details"))
      : undefined;
  return { item, child };
}

/** Deeper pages with names of their own. */
const CHILD_NAMES: Record<string, string> = {
  "/settings/houses": "Houses",
  "/batches/houses": "Houses",
  "/settings/users": "Users",
  "/settings/audit": "Audit log",
  "/settings/plan": "Billing",
  "/settings/billing": "Billing",
  "/settings/brand": "Brand",
  "/settings/farms": "Farms",
  "/batches/compare": "How they are doing",
  "/inventory/count": "Count the store",
  "/inventory/equipment": "Equipment",
  "/expenses/categories": "Categories",
  "/expenses/check": "Money check",
  "/people/attendance": "Attendance",
  "/forecasts/what-if": "What if",
};

/**
 * Where a batch chosen in the switcher opens, from the page someone is on: the daily log logs
 * for it; a batch's page shows it instead, on the same tab; anywhere else, its page.
 */
export function batchHref(pathname: string, search: string, id: string) {
  if (pathname === "/log") return `/log?batch=${id}`;
  if (pathname.startsWith("/batches/")) {
    const tab = new URLSearchParams(search).get("tab");
    return `/batches/${id}${tab ? `?tab=${encodeURIComponent(tab)}` : ""}`;
  }
  return `/batches/${id}`;
}
