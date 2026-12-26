import * as React from "react";

import { cn } from "@/lib/utils";

/** The frame a picture sits in: the phone's own surface, centred. */
export function Frame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex h-[5.25rem] items-center justify-center gap-3 overflow-hidden rounded-2xl border border-line bg-surface-subtle/70 px-4",
        className,
      )}
    >
      {children}
    </div>
  );
}
