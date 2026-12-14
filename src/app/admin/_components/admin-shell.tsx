"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu as MenuIcon, X } from "lucide-react";

import { AdminBadge, AdminStripe } from "./admin-badge";
import { adminNavFor, isActive } from "./admin-nav";
import { SignOutButton } from "./sign-out-button";
import { ThemeToggle } from "@/components/kit/theme-toggle";
import { ADMIN_ROLE_LABELS, type AdminRole } from "@/lib/admin/permissions";
import { cn } from "@/lib/utils";

export type ShellAdmin = { name: string; email: string; role: AdminRole };

/**
 * The console's frame: the violet stripe along the top, and a charcoal sidebar (a drawer on phones
 * and tablets) with the logo, its Admin badge, the pages this person's role may open, and who's
 * signed in. Made from the business app's pieces, marked so it's never taken for it.
 */
export function AdminShell({ admin, children }: { admin: ShellAdmin; children: React.ReactNode }) {
  const pathname = usePathname();
  const [drawer, setDrawer] = React.useState(false);

  // Opening a page closes the drawer: adjusted while rendering, not in an effect.
  const [drawerPath, setDrawerPath] = React.useState(pathname);
  if (pathname !== drawerPath) {
    setDrawerPath(pathname);
    setDrawer(false);
  }
  React.useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawer]);

  return (
    <div className="min-h-dvh bg-canvas">
      <div className="sticky top-0 z-40">
        <AdminStripe />
      </div>
      <div className="flex">
        <aside aria-label="Sidebar" className="sticky top-1 hidden h-[calc(100dvh-0.25rem)] w-64 shrink-0 lg:block">
          <Sidebar admin={admin} pathname={pathname} />
        </aside>

        {drawer && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="absolute inset-0 animate-fade-in bg-charcoal/50" onClick={() => setDrawer(false)} />
            <aside
              aria-label="Menu"
              className="absolute inset-y-0 left-0 w-72 max-w-[85vw] animate-slide-in-left shadow-pop"
            >
              <Sidebar admin={admin} pathname={pathname} />
              <button
                type="button"
                onClick={() => setDrawer(false)}
                aria-label="Close menu"
                className="focus-ring absolute right-3 top-3.5 grid size-9 place-items-center rounded-xl text-nav-muted hover:bg-white/[0.06] hover:text-nav-fg"
              >
                <X className="size-[18px]" aria-hidden />
              </button>
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-16 items-center gap-3 border-b border-line px-3 lg:hidden">
            <button
              type="button"
              onClick={() => setDrawer(true)}
              aria-label="Open menu"
              className="focus-ring grid size-10 place-items-center rounded-xl text-fg-muted hover:bg-surface-subtle"
            >
              <MenuIcon className="size-5" aria-hidden />
            </button>
            <Image src="/brand/fowlex-icon-color.svg" alt="Fowlex" width={28} height={28} className="dark:hidden" />
            <Image
              src="/brand/fowlex-icon-reverse.svg"
              alt="Fowlex"
              width={28}
              height={28}
              className="hidden dark:block"
            />
            <AdminBadge />
          </header>
          <main id="main" tabIndex={-1} className="flex-1 px-4 pb-16 pt-6 outline-none md:px-8 md:pt-8">
            <div key={pathname} className="mx-auto w-full max-w-[72rem] animate-slide-up">
              {children}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}

function Sidebar({ admin, pathname }: { admin: ShellAdmin; pathname: string }) {
  return (
    <div className="flex h-full flex-col bg-nav text-nav-muted">
      <div className="flex h-16 shrink-0 items-center gap-3 pl-5 pr-12">
        <Link href="/" className="focus-ring rounded-md" aria-label="Fowlex Admin home">
          <Image src="/brand/fowlex-logo-horizontal-reverse.svg" alt="Fowlex" width={100} height={36} loading="eager" />
        </Link>
        <AdminBadge />
      </div>
      <nav aria-label="Pages" className="mt-3 flex-1 overflow-y-auto px-3.5">
        <ul className="space-y-0.5">
          {adminNavFor(admin.role).map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "focus-ring relative flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors",
                    active ? "bg-white/[0.08] text-nav-fg" : "hover:bg-white/[0.04] hover:text-nav-fg",
                  )}
                >
                  {active && (
                    <span aria-hidden className="absolute inset-y-2.5 left-0 w-[3px] rounded-r-full bg-admin" />
                  )}
                  <Icon className={cn("size-[18px] shrink-0", active && "text-nav-fg")} aria-hidden />
                  <span className="truncate">{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="space-y-3 border-t border-white/[0.08] p-3.5">
        <div className="min-w-0 px-1">
          <p className="truncate text-sm font-semibold text-nav-fg">{admin.name}</p>
          <p className="truncate text-xs text-nav-subtle">
            {ADMIN_ROLE_LABELS[admin.role].label} · {admin.email}
          </p>
        </div>
        <div className="flex items-center justify-between gap-2">
          <SignOutButton />
          <ThemeToggle />
        </div>
      </div>
    </div>
  );
}
