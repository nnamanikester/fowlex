"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const TABS = [
  { href: "/settings", label: "General" },
  { href: "/settings/brand", label: "Brand" },
  { href: "/settings/farms", label: "Farms" },
  { href: "/settings/houses", label: "Houses" },
  { href: "/settings/payments", label: "Payments" },
  { href: "/settings/users", label: "Users" },
  { href: "/settings/audit", label: "Audit log" },
  { href: "/settings/billing", label: "Billing" },
  // Everyone's own account (name, password, sign-in): outside Settings so every role reaches it.
  { href: "/account", label: "My account" },
];

/** The settings sections, as tabs under the page title. */
export function SettingsNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Settings"
      className="-mx-4 -mt-2 mb-6 flex gap-1 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] md:mx-0 md:px-0"
    >
      {TABS.map(({ href, label }) => {
        const active = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "focus-ring -mb-px shrink-0 whitespace-nowrap rounded-t-lg border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors",
              active ? "border-brand text-fg" : "border-transparent text-fg-muted hover:text-fg",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
