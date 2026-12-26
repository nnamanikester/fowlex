import * as React from "react";

import { cn } from "@/lib/utils";

import { quiet } from "./style";
import { Tap } from "./tap";

/** A menu row: an icon at the right, as iOS's share sheet lists its actions. */
export function MenuRow({
  label,
  icon,
  tap = false,
  className,
}: {
  label: string;
  icon: React.ReactNode;
  tap?: boolean;
  className?: string;
}) {
  const row = (
    <span className="flex h-10 w-full items-center justify-between gap-3 px-3.5 text-[14px] font-semibold">
      <span className={tap ? "text-fg" : quiet}>{label}</span>
      <span className={cn("shrink-0", !tap && quiet)}>{icon}</span>
    </span>
  );
  return tap ? (
    <Tap className={cn("w-full max-w-[16rem] bg-surface", className)}>{row}</Tap>
  ) : (
    <span className={cn("flex w-full max-w-[16rem]", className)}>{row}</span>
  );
}
