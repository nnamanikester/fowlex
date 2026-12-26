"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ChevronLeft, X } from "lucide-react";

import { AdminStripe, type ConsoleMode } from "../admin-badge";
import { AdminPalette } from "../admin-palette";
import { ConsoleProvider } from "../console-context";
import { CrumbContext } from "../crumb";
import { ShellContext } from "@/components/shell/shell-context";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";

import { COLLAPSED_KEY, type ShellAdmin } from "./helpers";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { Sidebar } from "./sidebar";
import { TopBar } from "./top-bar";
import { useShortcuts } from "./use-shortcuts";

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
