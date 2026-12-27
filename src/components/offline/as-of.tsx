"use client";

import { CloudOff } from "lucide-react";

import { cn } from "@/lib/utils";

const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** "As of 09:14" today, "As of 3 Jan, 09:14" another day, in the phone's own time. */
export function asOfWords(takenAt: string, now = new Date()) {
  const at = new Date(takenAt);
  const sameDay = at.toDateString() === now.toDateString();
  return `As of ${sameDay ? "" : `${DAY.format(at)}, `}${TIME.format(at)}`;
}

/** Quietly says a part is what this phone last saw, and when. */
export function AsOf({ takenAt, className }: { takenAt: string; className?: string }) {
  return (
    <p className={cn("inline-flex items-center gap-1 text-xs font-medium text-fg-muted", className)}>
      <CloudOff className="size-3.5" aria-hidden />
      {asOfWords(takenAt)}
    </p>
  );
}
