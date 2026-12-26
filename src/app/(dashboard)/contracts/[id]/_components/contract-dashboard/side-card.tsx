"use client";

import { CircleAlert, CircleCheck, Clock } from "lucide-react";

import type { Side } from "@/lib/contracts/fulfilment";
import { cn } from "@/lib/utils";

const SIDE = {
  keeping: { icon: CircleCheck, ring: "border-success-line bg-success-subtle", ink: "text-success-fg" },
  behind: { icon: CircleAlert, ring: "border-danger-line bg-danger-subtle", ink: "text-danger-fg" },
  not_yet: { icon: Clock, ring: "border-line bg-surface", ink: "text-fg-muted" },
} as const;

/** One side of the deal, answered: keeping to it, falling short (and how), or too early to say. */
export function SideCard({ who, note, side }: { who: string; note: string; side: Side }) {
  const s = SIDE[side.state];
  return (
    <div className={cn("space-y-3 rounded-xl border p-5", s.ring)}>
      <div className="flex items-start gap-3">
        <s.icon className={cn("mt-0.5 size-5 shrink-0", s.ink)} aria-hidden />
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold text-fg-muted">
            {who} <span className="font-normal">· {note}</span>
          </p>
          <p className="text-lg font-bold leading-snug text-fg-heading">{side.headline}</p>
        </div>
      </div>
      {side.reasons.length > 0 && (
        <ul className="space-y-1.5 pl-8 text-sm text-fg">
          {side.reasons.map((r) => (
            <li key={r} className="list-disc">
              {r}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
