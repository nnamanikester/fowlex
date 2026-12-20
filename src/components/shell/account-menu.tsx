"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  Check,
  ChevronsUpDown,
  CircleHelp,
  Keyboard,
  LogOut,
  Send,
  Settings,
  ShieldCheck,
  SquarePlus,
} from "lucide-react";
import { toast } from "sonner";

import { RailTip } from "./rail-tip";
import { useShell } from "./shell-context";
import { useSignOut } from "./use-sign-out";
import { useInstallFlow } from "@/components/install/install";
import { ThemeToggle } from "@/components/kit/theme-toggle";
import { Avatar } from "@/components/ui/avatar";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { authRequest } from "@/lib/auth/client";
import { contactHref } from "@/lib/help/contact-links";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { useWorkspace } from "@/lib/workspace";
import { cn } from "@/lib/utils";

/**
 * The signed-in person at the foot of the sidebar: theme, settings, shortcuts and sign out, and,
 * for someone in more than one business, the others to open (without signing in again).
 */
export function AccountMenu({ rail = false }: { rail?: boolean }) {
  const { me, can, businesses } = useWorkspace();
  const { openPalette } = useShell();
  const router = useRouter();
  const pathname = usePathname();
  const signOut = useSignOut();
  // Always offered on a phone that hasn't got it, whatever the banner's rules say.
  const install = useInstallFlow();

  const openBusiness = async (id: string) => {
    try {
      const { home } = await authRequest<{ home: string }>("/api/auth/choose", "POST", { membershipId: id });
      router.replace(home);
      router.refresh();
    } catch {
      toast.error("That business couldn't be opened. Try again.");
    }
  };

  return (
    <>
      <Menu
        label="Account"
        side="top"
        className={rail ? "w-64" : undefined}
        matchWidth={!rail}
        trigger={({ ref, open, ...props }) => (
          <button
            ref={ref}
            type="button"
            {...props}
            aria-label={`Account: ${me.name}`}
            className={cn(
              "focus-ring group relative flex w-full items-center gap-2.5 rounded-xl py-2 transition-colors hover:bg-white/[0.05]",
              rail ? "justify-center px-0" : "px-2",
              open && "bg-white/[0.05]",
            )}
          >
            <Avatar name={me.name} size={32} src={me.photo} className="bg-white/10 text-nav-fg ring-1 ring-white/10" />
            {!rail && (
              <>
                <span className="min-w-0 flex-1 text-left leading-tight">
                  <span className="block truncate text-sm font-bold text-nav-fg">{me.name}</span>
                  <span className="block truncate text-xs text-nav-subtle">{ROLE_LABELS[me.role]}</span>
                </span>
                <ChevronsUpDown className="size-4 shrink-0 text-nav-subtle" aria-hidden />
              </>
            )}
            {rail && <RailTip>{me.name}</RailTip>}
          </button>
        )}
      >
        <MenuLabel>{me.email}</MenuLabel>
        {businesses.length > 1 && (
          <>
            {businesses.map((b) => {
              const current = b.id === me.id;
              return (
                <MenuItem
                  key={b.id}
                  icon={<Building2 />}
                  selected={current}
                  onSelect={() => void (current || openBusiness(b.id))}
                  hint={
                    current ? <Check className="size-4 text-brand-fg" aria-label="Open now" /> : ROLE_LABELS[b.role]
                  }
                >
                  {b.businessName}
                </MenuItem>
              );
            })}
            <MenuSeparator />
          </>
        )}
        <div className="flex items-center justify-between gap-3 px-2.5 py-1.5">
          <span className="text-sm font-medium text-fg">Theme</span>
          <ThemeToggle />
        </div>
        <MenuSeparator />
        {can("settings.manage") && (
          <MenuItem icon={<Settings />} hint="G S" onSelect={() => router.push("/settings")}>
            Settings
          </MenuItem>
        )}
        <MenuItem icon={<ShieldCheck />} onSelect={() => router.push("/account")}>
          My account
        </MenuItem>
        <MenuItem icon={<Keyboard />} hint="⌘K" onSelect={openPalette}>
          Search and shortcuts
        </MenuItem>
        <MenuItem icon={<CircleHelp />} onSelect={() => router.push("/help")}>
          Help
        </MenuItem>
        {install.available && (
          <MenuItem icon={<SquarePlus />} onSelect={() => void install.start()}>
            {install.guide.kind === "prompt" ? "Install Fowlex" : "Add to Home Screen"}
          </MenuItem>
        )}
        <MenuItem icon={<Send />} onSelect={() => router.push(contactHref(pathname))}>
          Contact Fowlex
        </MenuItem>
        <MenuSeparator />
        <MenuItem icon={<LogOut />} onSelect={() => void signOut()}>
          Sign out
        </MenuItem>
      </Menu>
      {install.sheet}
    </>
  );
}
