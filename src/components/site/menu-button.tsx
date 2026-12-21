"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";

/**
 * A header menu that opens a panel (the Features menu): opens on click, closes on Escape, a click
 * outside or following a link, and says whether it's open. The panel's contents are drawn on the
 * server and passed in, so this is the only script the site's header carries.
 */
export function MenuButton({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);
  const id = React.useId();

  React.useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      root.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="s-menu-root" ref={root}>
      <button
        type="button"
        className="s-nav-button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
        <ChevronDown aria-hidden className="s-nav-chevron" />
      </button>
      <div
        id={id}
        className="s-mega"
        hidden={!open}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a")) setOpen(false);
        }}
      >
        {children}
      </div>
    </div>
  );
}
