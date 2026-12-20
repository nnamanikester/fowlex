"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Keyboard,
  LogOut,
  Menu as MenuIcon,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";

import { AdminBadge, AdminStripe, type ConsoleMode, EnvBadge } from "./admin-badge";
import { adminGroupsFor, adminNavFor, isActive, pageOf } from "./admin-nav";
import { AdminPalette } from "./admin-palette";
import { ConsoleProvider } from "./console-context";
import { CrumbContext } from "./crumb";
import { signOutOfConsole } from "./sign-out-button";
import { ThemeToggle } from "@/components/kit/theme-toggle";
import { MenuKey } from "@/components/shell/command-menu";
import { RailTip } from "@/components/shell/rail-tip";
import { ShellContext, useModKey, useShell } from "@/components/shell/shell-context";
import { Avatar } from "@/components/ui/avatar";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { Modal } from "@/components/ui/modal";
import { ADMIN_ROLE_LABELS, type AdminRole } from "@/lib/admin/permissions";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";

export type ShellAdmin = { name: string; email: string; role: AdminRole };

const COLLAPSED_KEY = "fowlex_admin_nav_collapsed";

/**
 * The console's frame. The violet stripe and the Admin badge mark every screen as Fowlex's own.
 * From lg: the charcoal sidebar (pages grouped by job; folds to a rail with `[`) beside the page,
 * under a top bar with where you are, search (⌘K), test or live money, and you. Below lg: a slim
 * top bar, the sidebar a tap away as a drawer. ⌘K or `/` searches, G then a letter jumps to a page,
 * `?` lists every shortcut.
 */
export function AdminShell({
  admin,
  mode = "test",
  children,
}: {
  admin: ShellAdmin;
  mode?: ConsoleMode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [drawer, setDrawer] = React.useState(false);
  const [palette, setPalette] = React.useState(false);
  const [shortcuts, setShortcuts] = React.useState(false);
  const [child, setChild] = React.useState<string | null>(null);
  const [stored, setStored] = useStored(COLLAPSED_KEY, "0");
  const collapsed = stored === "1";
  const toggleCollapsed = React.useCallback(() => setStored(collapsed ? "0" : "1"), [collapsed, setStored]);
  const openPalette = React.useCallback(() => {
    setDrawer(false);
    setPalette(true);
  }, []);
  const closePalette = React.useCallback(() => setPalette(false), []);

  useShortcuts({
    role: admin.role,
    openPalette,
    toggleCollapsed,
    openShortcuts: () => setShortcuts(true),
    paused: palette || drawer || shortcuts,
  });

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
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [drawer]);

  const shell = React.useMemo(
    () => ({ collapsed, toggleCollapsed, openPalette }),
    [collapsed, toggleCollapsed, openPalette],
  );
  const crumbs = React.useMemo(() => ({ child, setChild }), [child]);

  return (
    <ShellContext.Provider value={shell}>
      <ConsoleProvider role={admin.role}>
        <CrumbContext.Provider value={crumbs}>
          <div className="min-h-dvh bg-canvas">
            <a
              href="#main"
              className="focus-ring fixed left-3 top-3 z-[100] -translate-y-24 rounded-lg bg-surface px-4 py-2.5 text-sm font-bold text-fg-heading shadow-pop transition-transform focus:translate-y-0"
            >
              Skip to content
            </a>
            <div className="sticky top-0 z-50 pt-[env(safe-area-inset-top)]">
              <AdminStripe />
            </div>
            <div className="flex">
              <aside
                aria-label="Sidebar"
                className={cn(
                  "sticky top-1 z-[35] hidden h-[calc(100dvh-0.25rem)] shrink-0 transition-[width] duration-300 ease-out lg:block",
                  collapsed ? "w-[4.75rem]" : "w-[16.5rem]",
                )}
              >
                <Sidebar role={admin.role} rail={collapsed} />
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                  aria-keyshortcuts="["
                  title={`${collapsed ? "Expand" : "Collapse"} sidebar  [`}
                  className="focus-ring absolute -right-3 top-[1.375rem] z-10 grid size-6 place-items-center rounded-full border border-line bg-surface text-fg-subtle shadow-card transition-colors hover:text-fg"
                >
                  <ChevronLeft
                    className={cn("size-3.5 transition-transform duration-300", collapsed && "rotate-180")}
                    aria-hidden
                  />
                </button>
              </aside>

              {drawer && (
                <div className="fixed inset-0 z-50 lg:hidden">
                  <div
                    className="absolute inset-0 animate-fade-in bg-charcoal/50 backdrop-blur-[2px]"
                    onClick={() => setDrawer(false)}
                  />
                  <aside
                    aria-label="Menu"
                    className="absolute inset-y-0 left-0 w-[18rem] max-w-[85vw] animate-slide-in-left overflow-hidden bg-nav pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-pop"
                  >
                    <Sidebar role={admin.role} />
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
                <TopBar
                  admin={admin}
                  mode={mode}
                  child={child}
                  onMenu={() => setDrawer(true)}
                  onShortcuts={() => setShortcuts(true)}
                />
                <main
                  id="main"
                  tabIndex={-1}
                  className="flex-1 px-[max(1rem,env(safe-area-inset-left))] pb-16 pt-5 outline-none md:px-8 md:pt-7"
                >
                  <div key={pathname} className="mx-auto w-full max-w-[80rem] animate-slide-up">
                    {children}
                  </div>
                </main>
              </div>
            </div>
            <AdminPalette
              open={palette}
              onClose={closePalette}
              role={admin.role}
              onShortcuts={() => setShortcuts(true)}
            />
            <ShortcutsDialog role={admin.role} open={shortcuts} onClose={() => setShortcuts(false)} />
          </div>
        </CrumbContext.Provider>
      </ConsoleProvider>
    </ShellContext.Provider>
  );
}

/** The charcoal sidebar: the logo and its badge, search, and the pages in groups, with a sliding marker. */
function Sidebar({ role, rail = false }: { role: AdminRole; rail?: boolean }) {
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

function NavKey({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="grid h-5 min-w-5 place-items-center rounded bg-white/[0.08] px-1 font-sans text-[10px] font-bold text-nav-subtle">
      {children}
    </kbd>
  );
}

/** Where you are on the left; search, test or live, and you on the right. */
function TopBar({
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

/** You: your role and email, the theme, the shortcuts, and signing out. */
function AccountMenu({ admin, onShortcuts }: { admin: ShellAdmin; onShortcuts: () => void }) {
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
      <MenuItem icon={<ShieldCheck />} onSelect={() => router.push("/security")}>
        Security and passkeys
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

/** Every shortcut, on `?`: the keys that move around, and G then a letter for each page the role sees. */
function ShortcutsDialog({ role, open, onClose }: { role: AdminRole; open: boolean; onClose: () => void }) {
  const mod = useModKey();
  const general: [React.ReactNode, string][] = [
    [
      <>
        <MenuKey>{mod}</MenuKey> <MenuKey>K</MenuKey>
      </>,
      "Search or jump to",
    ],
    [<MenuKey key="/">/</MenuKey>, "Search"],
    [<MenuKey key="[">[</MenuKey>, "Fold or unfold the sidebar"],
    [<MenuKey key="?">?</MenuKey>, "These shortcuts"],
    [<MenuKey key="esc">esc</MenuKey>, "Close what's open"],
  ];
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts">
      <div className="grid gap-6 sm:grid-cols-2">
        <section aria-label="Everywhere">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-fg-subtle">Everywhere</h3>
          <dl className="space-y-2 text-sm">
            {general.map(([keys, what]) => (
              <div key={what} className="flex items-center justify-between gap-3">
                <dt className="text-fg">{what}</dt>
                <dd className="flex shrink-0 gap-1">{keys}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section aria-label="Go to">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-fg-subtle">Go to</h3>
          <dl className="space-y-2 text-sm">
            {adminNavFor(role).map((item) => (
              <div key={item.href} className="flex items-center justify-between gap-3">
                <dt className="text-fg">{item.label}</dt>
                <dd className="flex shrink-0 gap-1">
                  <MenuKey>G</MenuKey> <MenuKey>{item.key.toUpperCase()}</MenuKey>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Modal>
  );
}

/** ⌘K / Ctrl K or `/` searches, `[` folds the sidebar, `?` lists shortcuts, G then a letter jumps. Not while typing. */
function useShortcuts({
  role,
  openPalette,
  toggleCollapsed,
  openShortcuts,
  paused,
}: {
  role: AdminRole;
  openPalette: () => void;
  toggleCollapsed: () => void;
  openShortcuts: () => void;
  paused: boolean;
}) {
  const router = useRouter();
  const pendingG = React.useRef(0);
  const latest = React.useRef(openShortcuts);
  React.useEffect(() => {
    latest.current = openShortcuts;
  });

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        return openPalette();
      }
      const target = e.target as HTMLElement | null;
      const typing =
        target?.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "") ||
        !!document.querySelector("dialog[open]");
      if (paused || typing || e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === "[") return toggleCollapsed();
      if (key === "?") return latest.current();
      if (key === "/") {
        e.preventDefault();
        return openPalette();
      }
      if (Date.now() - pendingG.current < 1200) {
        pendingG.current = 0;
        const item = adminNavFor(role).find((i) => i.key === key);
        if (item) router.push(item.href);
        return;
      }
      if (key === "g") pendingG.current = Date.now();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openPalette, toggleCollapsed, paused, router, role]);
}
