"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search } from "lucide-react";

import { AdminBadge } from "../admin-badge";
import { adminGroupsFor, isActive } from "../admin-nav";
import { RailTip } from "@/components/shell/rail-tip";
import { useModKey, useShell } from "@/components/shell/shell-context";
import { type AdminRole } from "@/lib/admin/permissions";
import { cn } from "@/lib/utils";

import { NavKey } from "./nav-key";

/** The charcoal sidebar: the logo and its badge, search, and the pages in groups, with a sliding marker. */
export function Sidebar({ role, rail = false }: { role: AdminRole; rail?: boolean }) {
  const pathname = usePathname();
  const { openPalette } = useShell();
  const mod = useModKey();
  const groups = adminGroupsFor(role);

  // The marker slides from the old page to the new one: measured, then moved with a transform.
  const navRef = React.useRef<HTMLElement>(null);
  const [marker, setMarker] = React.useState<{ top: number; height: number } | null>(null);
  React.useLayoutEffect(() => {
    const nav = navRef.current;
    const place = () => {
      const active = nav?.querySelector<HTMLElement>('a[aria-current="page"]');
      setMarker(active ? { top: active.offsetTop, height: active.offsetHeight } : null);
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (nav) observer?.observe(nav);
    void document.fonts?.ready.then(place);
    return () => observer?.disconnect();
  }, [pathname, rail, groups.length]);

  return (
    <div className={cn("relative flex h-full flex-col bg-nav text-nav-muted", !rail && "overflow-hidden")}>
      {/* A violet glow from the top corner: the console's own colour, where the app has comb red. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-24 -top-32 size-80 rounded-full bg-admin/25 blur-3xl" />
        <div className="absolute -bottom-40 -right-32 size-80 rounded-full bg-charcoal-mid/80 blur-3xl" />
      </div>

      <div className={cn("relative flex h-16 shrink-0 items-center gap-2.5", rail ? "justify-center" : "pl-5 pr-12")}>
        <Link href="/" prefetch={false} className="focus-ring rounded-md" aria-label="Fowlex Admin home">
          {rail ? (
            <Image src="/brand/fowlex-icon-reverse.svg" alt="" width={34} height={34} />
          ) : (
            <Image
              src="/brand/fowlex-logo-horizontal-reverse.svg"
              alt="Fowlex"
              width={100}
              height={36}
              loading="eager"
            />
          )}
        </Link>
        {!rail && <AdminBadge />}
      </div>

      <div className={cn("relative", rail ? "px-3" : "px-3.5")}>
        <button
          type="button"
          onClick={openPalette}
          aria-label="Search or jump to"
          aria-keyshortcuts="Meta+K Control+K"
          className={cn(
            "focus-ring group relative flex h-10 w-full items-center gap-2.5 rounded-xl text-sm text-nav-subtle ring-1 ring-inset ring-white/[0.08] transition-colors hover:bg-white/[0.05] hover:text-nav-muted",
            rail ? "justify-center" : "px-3",
          )}
        >
          <Search className="size-4 shrink-0" aria-hidden />
          {rail ? (
            <RailTip>Search {mod} K</RailTip>
          ) : (
            <>
              <span className="flex-1 text-left">Search or jump to…</span>
              <kbd className="rounded-md bg-white/[0.08] px-1.5 py-0.5 font-sans text-[11px] font-semibold text-nav-muted">
                {mod} K
              </kbd>
            </>
          )}
        </button>
      </div>

      <nav
        ref={navRef}
        aria-label="Pages"
        className={cn("relative mt-5 flex-1 space-y-5 pb-4", rail ? "overflow-visible px-3" : "overflow-y-auto px-3.5")}
      >
        {marker && (
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute top-0 rounded-xl bg-white/[0.08] ring-1 ring-inset ring-white/[0.06] transition-[transform,height] duration-300 ease-out motion-reduce:transition-none",
              rail ? "inset-x-3" : "inset-x-3.5",
            )}
            style={{ transform: `translateY(${marker.top}px)`, height: marker.height }}
          >
            <span className="absolute inset-y-2.5 left-0 w-[3px] rounded-r-full bg-admin shadow-[0_0_10px_rgb(var(--admin)/0.8)]" />
          </span>
        )}
        {groups.map((group) => (
          <div key={group.title}>
            {rail ? (
              <div className="mx-2 mb-2 h-px bg-white/[0.08]" aria-hidden />
            ) : (
              <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-[0.14em] text-nav-subtle">
                {group.title}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map(({ href, label, icon: Icon, key }) => {
                const active = isActive(pathname, href);
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      aria-current={active ? "page" : undefined}
                      aria-keyshortcuts={`G ${key.toUpperCase()}`}
                      className={cn(
                        "focus-ring group relative flex h-10 items-center gap-3 rounded-xl text-sm font-semibold transition-colors duration-150",
                        rail ? "justify-center" : "px-3",
                        active ? "text-nav-fg" : "hover:bg-white/[0.04] hover:text-nav-fg",
                      )}
                    >
                      <Icon className={cn("size-[18px] shrink-0", active && "text-nav-fg")} aria-hidden />
                      {rail ? (
                        <>
                          <span className="sr-only">{label}</span>
                          <RailTip>{label}</RailTip>
                        </>
                      ) : (
                        <>
                          <span className="flex-1 truncate">{label}</span>
                          <span
                            aria-hidden
                            className="flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                          >
                            <NavKey>G</NavKey>
                            <NavKey>{key.toUpperCase()}</NavKey>
                          </span>
                        </>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}
