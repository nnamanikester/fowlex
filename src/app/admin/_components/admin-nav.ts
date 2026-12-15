import {
  ArrowUpFromLine,
  Building2,
  CircleHelp,
  Gauge,
  Handshake,
  Landmark,
  LayoutList,
  LifeBuoy,
  type LucideIcon,
  Repeat,
  ScrollText,
  ServerCog,
  Settings,
  UsersRound,
} from "lucide-react";

import { type AdminAction, type AdminRole, canAdmin } from "@/lib/admin/permissions";

export type AdminNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Shown to a role that may do any one of these; everyone, when empty. */
  anyOf: AdminAction[];
  /** The plan's phase that builds the page; until then it says so calmly. Unset: built. */
  phase?: number;
  /** One line on what the page is for, on its "coming" state. */
  about: string;
};

/** The console's pages, in order. Who sees each comes from the permissions table. */
export const ADMIN_NAV: AdminNavItem[] = [
  { href: "/", label: "Dashboard", icon: Gauge, anyOf: [], about: "The company at a glance.", phase: 7 },
  {
    href: "/businesses",
    label: "Businesses",
    icon: Building2,
    anyOf: ["businesses.read"],
    about: "Every business on Fowlex: its farms, plan, wallet and people.",
  },
  {
    href: "/subscriptions",
    label: "Subscriptions",
    icon: Repeat,
    anyOf: ["subscription.change", "payments.read"],
    about: "Who pays for what, when they renew, and changes to their plan.",
  },
  {
    href: "/plans",
    label: "Plans",
    icon: LayoutList,
    anyOf: ["plans.edit", "subscription.change"],
    about: "The plans businesses choose from: prices, limits and features.",
  },
  {
    href: "/deals",
    label: "Deals",
    icon: Handshake,
    anyOf: ["deal.create"],
    about: "Prices and trials agreed with one business.",
  },
  {
    href: "/treasury",
    label: "Treasury",
    icon: Landmark,
    anyOf: ["payments.read", "wallet.correct", "treasury.withdraw"],
    about: "Fowlex's Paystack beside the platform wallet, money waiting for Paystack, and funding.",
  },
  {
    href: "/withdrawals",
    label: "Withdrawals",
    icon: ArrowUpFromLine,
    anyOf: ["payments.read", "withdrawal.review", "withdrawals.freeze"],
    about: "Businesses' withdrawals waiting for review, freezes, and the limits per country.",
  },
  {
    href: "/support",
    label: "Support",
    icon: LifeBuoy,
    anyOf: ["support.reply"],
    about: "Messages businesses send from the app's Help, and Fowlex's answers.",
  },
  {
    href: "/help",
    label: "Help",
    icon: CircleHelp,
    anyOf: ["help.edit"],
    about: "The help centre businesses read: guides, written and published here.",
  },
  {
    href: "/operations",
    label: "Operations",
    icon: ServerCog,
    anyOf: ["operations.read"],
    phase: 7,
    about: "Scheduled jobs, webhooks and anything that needs a look.",
  },
  {
    href: "/settings",
    label: "Settings",
    icon: Settings,
    anyOf: ["plans.edit", "support.reply"],
    about: "VAT on subscriptions, Fowlex's details on invoices, the grace days, and how businesses reach support.",
  },
  { href: "/staff", label: "Staff", icon: UsersRound, anyOf: ["staff.manage"], about: "Fowlex's own staff." },
  {
    href: "/audit",
    label: "Audit",
    icon: ScrollText,
    anyOf: ["audit.read"],
    about: "Everything staff did in the console.",
  },
];

/** Whether a role may open a page of the console. */
export const mayOpen = (role: AdminRole, item: Pick<AdminNavItem, "anyOf">) =>
  item.anyOf.length === 0 || item.anyOf.some((a) => canAdmin(role, a));

/** The pages a role sees, in order. */
export const adminNavFor = (role: AdminRole) => ADMIN_NAV.filter((item) => mayOpen(role, item));

/** The page at `href`. */
export const navItem = (href: string) => ADMIN_NAV.find((i) => i.href === href)!;

/** Whether `pathname` is `href` or below it ("/" only matches itself). */
export const isActive = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
