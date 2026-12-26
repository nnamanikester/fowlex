"use client";

import * as React from "react";
import { CircleCheck, CircleDashed, Home } from "lucide-react";
import { cn } from "@/lib/utils";

export function Summary({ done, icon: Icon, text }: { done: boolean; icon: typeof Home; text: string }) {
  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-xl px-4 py-3 text-[15px]",
        done ? "bg-success-subtle/60 text-fg" : "bg-surface-subtle text-fg-muted",
      )}
    >
      <Icon className="size-5 shrink-0 text-fg-muted" aria-hidden />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{text}</span>
      {done ? (
        <CircleCheck className="size-5 shrink-0 text-success-fg" aria-label="Done" />
      ) : (
        <CircleDashed className="size-5 shrink-0 text-fg-subtle" aria-label="Skipped" />
      )}
    </li>
  );
}
