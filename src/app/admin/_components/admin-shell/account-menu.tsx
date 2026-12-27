"use client";

import { useRouter } from "next/navigation";
import { ChevronsUpDown, Keyboard, LogOut, ShieldCheck } from "lucide-react";

import { signOutOfConsole } from "../sign-out-button";
import { ThemeToggle } from "@/components/kit/theme-toggle";
import { Avatar } from "@/components/ui/avatar";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { ADMIN_ROLE_LABELS } from "@/lib/admin/permissions";
import { cn } from "@/lib/utils";

import { type ShellAdmin } from "./helpers";

/** You: your role and email, the theme, the shortcuts, and signing out. */
export function AccountMenu({ admin, onShortcuts }: { admin: ShellAdmin; onShortcuts: () => void }) {
  const router = useRouter();
  const role = ADMIN_ROLE_LABELS[admin.role].label;
  return (
    <Menu
      label="Account"
      align="end"
      className="w-72"
      trigger={({ ref, open, ...props }) => (
        <button
          ref={ref}
          type="button"
          {...props}
          aria-label={`Account: ${admin.name}`}
          className={cn(
            "focus-ring flex items-center gap-2 rounded-xl p-1 transition-colors hover:bg-surface-subtle xl:pr-2",
            open && "bg-surface-subtle",
          )}
        >
          <Avatar name={admin.name} size={32} />
          <span className="hidden min-w-0 text-left leading-tight xl:block">
            <span className="block max-w-[10rem] truncate text-sm font-bold text-fg">{admin.name}</span>
            <span className="block truncate text-xs text-fg-subtle">{role}</span>
          </span>
          <ChevronsUpDown className="hidden size-4 text-fg-subtle xl:block" aria-hidden />
        </button>
      )}
    >
      <div className="px-2.5 pb-2 pt-1.5">
        <p className="truncate text-sm font-bold text-fg-heading">{admin.name}</p>
        <p className="truncate text-xs text-fg-muted">
          {role} · {admin.email}
        </p>
      </div>
      <MenuSeparator />
      <div className="flex items-center justify-between gap-3 px-2.5 py-1.5">
        <span className="text-sm font-medium text-fg">Theme</span>
        <ThemeToggle />
      </div>
      <MenuSeparator />
      <MenuLabel>Console</MenuLabel>
      <MenuItem icon={<ShieldCheck />} onSelect={() => router.push("/account")}>
        My account
      </MenuItem>
      <MenuItem icon={<Keyboard />} hint="?" onSelect={onShortcuts}>
        Keyboard shortcuts
      </MenuItem>
      <MenuItem icon={<LogOut />} onSelect={() => void signOutOfConsole()}>
        Sign out
      </MenuItem>
    </Menu>
  );
}
