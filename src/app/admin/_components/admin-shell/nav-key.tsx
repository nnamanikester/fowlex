"use client";

import * as React from "react";

export function NavKey({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="grid h-5 min-w-5 place-items-center rounded bg-white/[0.08] px-1 font-sans text-[10px] font-bold text-nav-subtle">
      {children}
    </kbd>
  );
}
