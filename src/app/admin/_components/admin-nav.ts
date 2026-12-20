import {
  ArrowUpFromLine,
  Building2,
  ChartColumn,
  CircleHelp,
  FileArchive,
  Gauge,
  Handshake,
  Landmark,
  LayoutList,
  LifeBuoy,
  Megaphone,
  Repeat,
  ScrollText,
  ServerCog,
  Settings,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

import { type AdminAction, type AdminRole, canAdmin } from "@/lib/admin/permissions";

export type AdminNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Shown to a role that may do any one of these; everyone, when empty. */
  anyOf: AdminAction[];
  /** "G" then this key goes here (shown in the sidebar and the command palette). */
  key: string;
  /** Other words people search for it by, in the command palette. */
  keywords?: string;
  /** The plan's phase that builds the page; until then it says so calmly. Unset: built. */
  phase?: number;
  /** One line on what the page is for, on its "coming" state. */
  about: string;
};

export type AdminNavGroup = { title: string; items: AdminNavItem[] };

/**
 * The console's pages, grouped by the job staff come to do: see how Fowlex is doing (Overview),
 * look after businesses (Customers), mind the money (Money), keep Fowlex running (Platform), and
 * Fowlex's own people (Team). Who sees each comes from the permissions table.
 */
export const ADMIN_GROUPS: AdminNavGroup[] = [
  {
    title: "Overview",
    items: [
      {
        href: "/",
        label: "Dashboard",
        icon: Gauge,
        anyOf: [],
        key: "d",
        keywords: "home overview revenue mrr metrics",
        about: "The company at a glance.",
      },
    ],
  },
  {
    title: "Customers",
    items: [
      {
        href: "/businesses",
        label: "Businesses",
        icon: Building2,
        anyOf: ["businesses.read"],
        key: "b",
        keywords: "customers farms owners accounts",
        about: "Every business on Fowlex: its farms, plan, wallet and people.",
      },
      {
        href: "/subscriptions",
        label: "Subscriptions",
        icon: Repeat,
        anyOf: ["subscription.change", "payments.read"],
        key: "s",
        keywords: "billing renewals trials past due cancel pause refund",
        about: "Who pays for what, when they renew, and changes to their plan.",
      },
      {
        href: "/deals",
        label: "Deals",
        icon: Handshake,
        anyOf: ["deal.create"],
        key: "e",
        keywords: "discount price agreed sales",
        about: "Prices and trials agreed with one business.",
      },
      {
        href: "/support",
        label: "Support",
        icon: LifeBuoy,
        anyOf: ["support.reply"],
        key: "u",
        keywords: "messages inbox tickets help requests",
        about: "Messages businesses send from the app's Help, and Fowlex's answers.",
      },
      {
        href: "/messages",
        label: "Messages",
        icon: Megaphone,
        anyOf: ["messages.send"],
        key: "n",
        keywords: "announcements news whats new notice email owners",
        about: "What's new and notices in the app, to every business, a plan or one business, and emailed to owners.",
      },
      {
        href: "/help",
        label: "Help centre",
        icon: CircleHelp,
        anyOf: ["help.edit"],
        key: "h",
        keywords: "guides articles docs",
        about: "The help centre businesses read: guides, written and published here.",
      },
    ],
  },
  {
    title: "Money",
    items: [
      {
        href: "/treasury",
        label: "Treasury",
        icon: Landmark,
        anyOf: ["payments.read", "wallet.correct", "treasury.withdraw"],
        key: "t",
        keywords: "paystack balance platform wallet ledger reconcile",
        about: "Fowlex's Paystack beside the platform wallet, money waiting for Paystack, and funding.",
      },
      {
        href: "/withdrawals",
        label: "Withdrawals",
        icon: ArrowUpFromLine,
        anyOf: ["payments.read", "withdrawal.review", "withdrawals.freeze"],
        key: "w",
        keywords: "payouts review freeze transfers",
        about: "Businesses' withdrawals waiting for review, freezes, and the limits per country.",
      },
      {
        href: "/plans",
        label: "Plans",
        icon: LayoutList,
        anyOf: ["plans.edit", "subscription.change"],
        key: "p",
        keywords: "pricing features limits",
        about: "The plans businesses choose from: prices, limits and features.",
      },
    ],
  },
  {
    title: "Platform",
    items: [
      {
        href: "/data-requests",
        label: "Data requests",
        icon: FileArchive,
        anyOf: ["data.export", "data.delete"],
        key: "r",
        keywords: "export download privacy deletion delete gdpr ndpr",
        about:
          "A business's requests about its data: a copy of everything it keeps, or its data deleted, each recorded.",
      },
      {
        href: "/operations",
        label: "Operations",
        icon: ServerCog,
        anyOf: ["operations.read"],
        key: "o",
        keywords: "jobs cron webhooks replay emails bounces maintenance notice rollout",
        about:
          "Scheduled jobs and Run now, Paystack webhooks and replay, email bounces, the maintenance notice and feature rollouts.",
      },
      {
        href: "/usage",
        label: "Feature usage",
        icon: ChartColumn,
        anyOf: ["operations.read"],
        key: "f",
        keywords: "usage features adoption analytics insight",
        about: "How many businesses used each part of Fowlex in the last 30 days: counts only, never who or what.",
      },
      {
        href: "/settings",
        label: "Settings",
        icon: Settings,
        anyOf: ["plans.edit", "support.reply"],
        key: "x",
        keywords: "vat company grace fees support contact",
        about: "VAT on subscriptions, Fowlex's details on invoices, the grace days, and how businesses reach support.",
      },
    ],
  },
  {
    title: "Team",
    items: [
      {
        href: "/staff",
        label: "Staff",
        icon: UsersRound,
        anyOf: ["staff.manage"],
        key: "m",
        keywords: "people roles invite authenticator",
        about: "Fowlex's own staff.",
      },
      {
        href: "/audit",
        label: "Audit",
        icon: ScrollText,
        anyOf: ["audit.read"],
        key: "a",
        keywords: "log history who did what",
        about: "Everything staff did in the console.",
      },
    ],
  },
];

/** The console's pages, in order. */
export const ADMIN_NAV: AdminNavItem[] = ADMIN_GROUPS.flatMap((g) => g.items);

/** Whether a role may open a page of the console. */
export const mayOpen = (role: AdminRole, item: Pick<AdminNavItem, "anyOf">) =>
  item.anyOf.length === 0 || item.anyOf.some((a) => canAdmin(role, a));

/** The pages a role sees, in order. */
export const adminNavFor = (role: AdminRole) => ADMIN_NAV.filter((item) => mayOpen(role, item));

/** The groups a role sees, each with only the pages it may open; empty groups left out. */
export const adminGroupsFor = (role: AdminRole): AdminNavGroup[] =>
  ADMIN_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => mayOpen(role, i)) })).filter((g) => g.items.length);

/** The page at `href`. */
export const navItem = (href: string) => ADMIN_NAV.find((i) => i.href === href)!;

/** Whether `pathname` is `href` or below it ("/" only matches itself). */
export const isActive = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

/** The page `pathname` belongs to (the longest match), for the breadcrumb. */
export const pageOf = (pathname: string) =>
  ADMIN_NAV.filter((i) => isActive(pathname, i.href)).sort((a, b) => b.href.length - a.href.length)[0] ?? null;
