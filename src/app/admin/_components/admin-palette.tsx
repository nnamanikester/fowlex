"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpFromLine,
  Building2,
  Handshake,
  Keyboard,
  LayoutList,
  LifeBuoy,
  LogOut,
  Monitor,
  Moon,
  PenLine,
  RefreshCw,
  Repeat,
  Sun,
  UserPlus,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";

import { adminNavFor } from "./admin-nav";
import { signOutOfConsole } from "./sign-out-button";
import { type Command, CommandMenu, MenuKey } from "@/components/shell/command-menu";
import { authRequest } from "@/lib/auth/client";
import { type AdminAction, type AdminRole, canAdmin } from "@/lib/admin/permissions";
import { useStored } from "@/lib/use-stored";

/** What the console's search finds on the server (src/lib/admin/search.ts). */
export type SearchHit = { kind: "business" | "staff"; id: string; label: string; hint: string; href: string };

const RECENT_KEY = "fowlex_admin_recent";
const RECENT_MAX = 5;

/** The things staff do most, each where it's done; only those the role may do are offered. */
const ACTIONS: { id: string; label: string; href: string; icon: LucideIcon; needs: AdminAction; keywords: string }[] = [
  { id: "deal", label: "Agree a deal", href: "/deals", icon: Handshake, needs: "deal.create", keywords: "price" },
  {
    id: "trials-ending",
    label: "Trials ending this week",
    href: "/subscriptions?view=trial_ending",
    icon: Repeat,
    needs: "subscription.change",
    keywords: "subscriptions trial extend",
  },
  {
    id: "past-due",
    label: "Past due subscriptions",
    href: "/subscriptions?view=past_due",
    icon: Repeat,
    needs: "subscription.change",
    keywords: "subscriptions dunning unpaid grace",
  },
  {
    id: "renewals",
    label: "Renewals in the next 30 days",
    href: "/subscriptions?tab=forecast",
    icon: Repeat,
    needs: "subscription.change",
    keywords: "subscriptions forecast charges",
  },
  {
    id: "check",
    label: "Check waiting payments",
    href: "/treasury",
    icon: RefreshCw,
    needs: "payments.check",
    keywords: "paystack verify stuck",
  },
  {
    id: "review",
    label: "Review withdrawals",
    href: "/withdrawals",
    icon: ArrowUpFromLine,
    needs: "withdrawal.review",
    keywords: "approve payout",
  },
  {
    id: "reply",
    label: "Answer support messages",
    href: "/support",
    icon: LifeBuoy,
    needs: "support.reply",
    keywords: "inbox reply",
  },
  { id: "guide", label: "Write a help guide", href: "/help", icon: PenLine, needs: "help.edit", keywords: "article" },
  { id: "plans", label: "Edit plans", href: "/plans", icon: LayoutList, needs: "plans.edit", keywords: "price" },
  {
    id: "plan-new",
    label: "Add a plan",
    href: "/plans/new",
    icon: LayoutList,
    needs: "plans.edit",
    keywords: "create price tier",
  },
  {
    id: "plan-matrix",
    label: "Compare plans feature by feature",
    href: "/plans?tab=matrix",
    icon: LayoutList,
    needs: "plans.edit",
    keywords: "matrix features limits grid",
  },
  {
    id: "invite",
    label: "Invite a staff member",
    href: "/staff",
    icon: UserPlus,
    needs: "staff.manage",
    keywords: "add person team",
  },
];

/**
 * The console's ⌘K: every page the role may open, the actions it may take, businesses (by name,
 * owner or email) and staff found on the server as you type, the ones opened lately, and the theme.
 */
export function AdminPalette({
  open,
  onClose,
  role,
  onShortcuts,
}: {
  open: boolean;
  onClose: () => void;
  role: AdminRole;
  onShortcuts: () => void;
}) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const [stored, setStored] = useStored(RECENT_KEY, "[]");
  const recent = React.useMemo(() => {
    try {
      const list = JSON.parse(stored) as unknown;
      return Array.isArray(list) ? (list as SearchHit[]).filter((h) => h && h.href && h.label) : [];
    } catch {
      return [];
    }
  }, [stored]);

  const go = React.useCallback(
    (href: string) => () => {
      onClose();
      router.push(href);
    },
    [onClose, router],
  );
  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };

  const openHit = React.useCallback(
    (hit: SearchHit) => () => {
      const next = [hit, ...recent.filter((r) => r.href !== hit.href)].slice(0, RECENT_MAX);
      setStored(JSON.stringify(next));
      go(hit.href)();
    },
    [recent, setStored, go],
  );
  const asCommand = React.useCallback(
    (hit: SearchHit, group: string): Command => ({
      id: `${group}-${hit.kind}-${hit.id}`,
      group,
      label: hit.label,
      hint: hit.hint,
      icon: hit.kind === "business" ? <Building2 /> : <UserRound />,
      keywords: hit.hint,
      run: openHit(hit),
    }),
    [openHit],
  );

  const search = React.useCallback(
    async (q: string) => {
      // A late answer to an old query is dropped by the menu, so nothing needs cancelling here.
      const { results } = await authRequest<{ results: SearchHit[] }>(`/api/search?q=${encodeURIComponent(q)}`, "GET");
      return results.map((hit) => asCommand(hit, hit.kind === "business" ? "Businesses" : "Staff"));
    },
    [asCommand],
  );

  const icon = (Icon: LucideIcon) => <Icon />;
  const commands: Command[] = [
    ...recent.map((hit) => asCommand(hit, "Recent")),
    ...adminNavFor(role).map((item) => ({
      id: `go-${item.href}`,
      group: "Go to",
      label: item.label,
      hint: `G ${item.key.toUpperCase()}`,
      icon: icon(item.icon),
      keywords: item.keywords,
      run: go(item.href),
    })),
    ...ACTIONS.filter((a) => canAdmin(role, a.needs)).map((a) => ({
      id: `do-${a.id}`,
      group: "Actions",
      label: a.label,
      icon: icon(a.icon),
      keywords: a.keywords,
      run: go(a.href),
    })),
    {
      id: "shortcuts",
      group: "Actions",
      label: "Keyboard shortcuts",
      hint: "?",
      icon: icon(Keyboard),
      keywords: "keys help",
      run: act(onShortcuts),
    },
    {
      id: "theme-light",
      group: "Preferences",
      label: "Light theme",
      icon: icon(Sun),
      keywords: "appearance",
      run: act(() => setTheme("light")),
    },
    {
      id: "theme-dark",
      group: "Preferences",
      label: "Dark theme",
      icon: icon(Moon),
      keywords: "appearance",
      run: act(() => setTheme("dark")),
    },
    {
      id: "theme-system",
      group: "Preferences",
      label: "Match my system",
      icon: icon(Monitor),
      keywords: "appearance theme",
      run: act(() => setTheme("system")),
    },
    {
      id: "sign-out",
      group: "Account",
      label: "Sign out",
      icon: icon(LogOut),
      keywords: "log out leave",
      run: act(() => void signOutOfConsole()),
    },
  ];

  return (
    <CommandMenu
      open={open}
      onClose={onClose}
      commands={commands}
      search={search}
      placeholder="Search businesses, staff, pages and actions…"
      footer={
        <>
          <MenuKey>?</MenuKey> for every shortcut
        </>
      }
    />
  );
}
