import * as React from "react";

import { cn } from "@/lib/utils";

/** The address bar, as a capsule with the farm's address in it. */
export function AddressBar({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "flex h-10 min-w-0 flex-1 items-center justify-between gap-2 rounded-full bg-surface px-4 text-[13px] font-medium text-fg-muted shadow-card",
        className,
      )}
    >
      <span className="truncate">fowlex.com</span>
      {children}
    </span>
  );
}
