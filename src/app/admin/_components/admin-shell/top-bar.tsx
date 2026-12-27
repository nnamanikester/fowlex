"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Menu as MenuIcon, Search } from "lucide-react";

import { type ConsoleMode, EnvBadge } from "../admin-badge";
import { pageOf } from "../admin-nav";
import { useModKey, useShell } from "@/components/shell/shell-context";
import { cn } from "@/lib/utils";

import { AccountMenu } from "./account-menu";
import { type ShellAdmin } from "./helpers";

/** Where you are on the left; search, test or live, and you on the right. */
export function TopBar({
  admin,
  mode,
  child,
  onMenu,
  onShortcuts,
}: {
  admin: ShellAdmin;
  mode: ConsoleMode;
  child: string | null;
  onMenu: () => void;
  onShortcuts: () => void;
}) {
  const pathname = usePathname();
  const { openPalette } = useShell();
  const mod = useModKey();
  const page = pageOf(pathname);
  const deeper = page && pathname !== page.href;
  const [scrolled, setScrolled] = React.useState(false);
  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "sticky top-[calc(0.25rem+env(safe-area-inset-top))] z-30 flex h-16 items-center gap-2 px-3 transition-[background-color,border-color] duration-200 md:px-8",
        scrolled ? "border-b border-line bg-canvas/85 backdrop-blur-md" : "border-b border-transparent",
      )}
    >
      <button
        type="button"
        onClick={onMenu}
        aria-label="Open menu"
        className="focus-ring grid size-10 shrink-0 place-items-center rounded-xl text-fg-muted hover:bg-surface-subtle lg:hidden"
      >
        <MenuIcon className="size-5" aria-hidden />
      </button>
      <Link href="/" aria-label="Fowlex Admin home" className="focus-ring shrink-0 rounded-md lg:hidden">
        <Image src="/brand/fowlex-icon-color.svg" alt="" width={28} height={28} className="dark:hidden" />
        <Image src="/brand/fowlex-icon-reverse.svg" alt="" width={28} height={28} className="hidden dark:block" />
      </Link>

      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-1.5 text-sm">
          <li className="hidden min-w-0 items-center gap-1.5 md:flex">
            <span className="truncate text-fg-subtle">Fowlex Admin</span>
            <ChevronRight className="size-3.5 shrink-0 text-fg-subtle/60" aria-hidden />
          </li>
          {page && (
            <li className="flex min-w-0 items-center gap-1.5">
              {deeper ? (
                <>
                  <Link href={page.href} className="focus-ring truncate rounded-md text-fg-muted hover:text-fg">
                    {page.label}
                  </Link>
                  <ChevronRight className="size-3.5 shrink-0 text-fg-subtle/60" aria-hidden />
                </>
              ) : (
                <span aria-current="page" className="truncate font-bold text-fg">
                  {page.label}
                </span>
              )}
            </li>
          )}
          {deeper && (
            <li aria-current="page" className="min-w-0 truncate font-bold text-fg">
              {child ?? "Details"}
            </li>
          )}
        </ol>
      </nav>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={openPalette}
          aria-label="Search or jump to"
          className="focus-ring hidden h-9 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm text-fg-subtle shadow-button transition-colors hover:border-line-strong hover:text-fg md:flex"
        >
          <Search className="size-4" aria-hidden />
          <span className="pr-4 lg:pr-10">Search</span>
          <kbd className="rounded-md bg-surface-subtle px-1.5 text-[11px] font-semibold text-fg-muted">{mod} K</kbd>
        </button>
        <button
          type="button"
          onClick={openPalette}
          aria-label="Search or jump to"
          className="focus-ring grid size-10 place-items-center rounded-xl text-fg-muted hover:bg-surface-subtle md:hidden"
        >
          <Search className="size-5" aria-hidden />
        </button>
        <span className="sm:hidden">
          <EnvBadge mode={mode} compact />
        </span>
        <span className="hidden sm:inline-flex">
          <EnvBadge mode={mode} />
        </span>
        <AccountMenu admin={admin} onShortcuts={onShortcuts} />
      </div>
    </header>
  );
}
