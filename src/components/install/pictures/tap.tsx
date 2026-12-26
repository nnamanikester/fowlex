import * as React from "react";

import { cn } from "@/lib/utils";

/** The control to tap: the phone's blue, a soft ring, and a single breath out. */
export function Tap({
  children,
  className,
  round = false,
}: {
  children: React.ReactNode;
  className?: string;
  round?: boolean;
}) {
  return (
    <span
      className={cn(
        "ob-glow relative grid place-items-center bg-[#007aff]/10 text-[#007aff] ring-2 ring-[#007aff]/70 [--ob-glow:#007aff] dark:bg-[#0a84ff]/20 dark:text-[#4ea3ff] dark:ring-[#0a84ff]/80",
        round ? "rounded-full" : "rounded-xl",
        className,
      )}
    >
      {children}
    </span>
  );
}
