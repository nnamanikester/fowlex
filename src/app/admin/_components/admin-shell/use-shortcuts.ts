"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { adminNavFor } from "../admin-nav";
import { type AdminRole } from "@/lib/admin/permissions";

/** ⌘K / Ctrl K or `/` searches, `[` folds the sidebar, `?` lists shortcuts, G then a letter jumps. Not while typing. */
export function useShortcuts({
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
