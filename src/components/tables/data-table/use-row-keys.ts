"use client";

import * as React from "react";

/** j/k, Enter, x and / (see DataTable's `keyboard`): rows are the focusable ones in whichever layout shows. */
export function useRowKeys({
  keyboard,
  selectable,
  bodyRef,
  searchRef,
  tick,
}: {
  keyboard: boolean;
  selectable: unknown;
  bodyRef: React.RefObject<HTMLDivElement | null>;
  searchRef: React.RefObject<HTMLInputElement | null>;
  tick: (id: string) => void;
}) {
  React.useEffect(() => {
    if (!keyboard) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        el.closest("input, textarea, select, [contenteditable=true], [role=dialog]")
      )
        return;
      const all = [...(bodyRef.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
      // The layout on screen (cards on a phone, the table otherwise); the table's rows where nothing is laid out.
      const laidOut = all.filter((r) => r.getClientRects().length > 0);
      const rowsHere = laidOut.length ? laidOut : all.filter((r) => r.tagName === "TR");
      const at = rowsHere.indexOf(document.activeElement as HTMLElement);
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "j" || e.key === "k") {
        if (!rowsHere.length) return;
        e.preventDefault();
        const next = at < 0 ? 0 : Math.min(rowsHere.length - 1, Math.max(0, at + (e.key === "j" ? 1 : -1)));
        rowsHere[next].focus();
      } else if (e.key === "x" && at >= 0 && selectable) {
        e.preventDefault();
        tick(rowsHere[at].dataset.row!);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // The same dependencies as when this lived in DataTable: the refs are stable, and `tick` only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyboard, selectable]);
}
