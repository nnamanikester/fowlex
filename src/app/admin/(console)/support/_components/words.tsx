"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Menu, MenuItem } from "@/components/ui/menu";
import { type Sla, slaWords } from "@/lib/help/sla";
import { PRIORITY_LABELS, type SupportPriority, type SupportStatus } from "@/lib/help/support-topics";
import { cn } from "@/lib/utils";

export const QUEUES = [
  { id: "unassigned", label: "Unassigned" },
  { id: "mine", label: "Mine" },
  { id: "open", label: "Open" },
  { id: "waiting", label: "Waiting on the business" },
  { id: "resolved", label: "Resolved" },
  { id: "all", label: "All" },
] as const;

export const STATUS: Record<SupportStatus, { label: string; tone: BadgeTone }> = {
  open: { label: "Open", tone: "warning" },
  waiting: { label: "Waiting on the business", tone: "info" },
  resolved: { label: "Resolved", tone: "neutral" },
};

export const PRIORITY_TONE: Record<SupportPriority, string> = {
  urgent: "bg-danger",
  high: "bg-warning",
  normal: "bg-info",
  low: "bg-fg-subtle",
};

/** "2m", "3h", "Yesterday", "12 Dec": how long ago, short, for a list. */
export function shortAgo(iso: string, now = Date.now()) {
  const mins = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  if (hours < 48) return "Yesterday";
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
}

export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });

/** A minute's tick, so timers count down while the page is open. */
export function useNow(every = 60_000) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}

/** The reply timer, as a chip: calm while there's time, amber when it's close, red when it's late. */
export function SlaChip({ sla, className }: { sla: Sla | null; className?: string }) {
  if (!sla) return null;
  return (
    <Badge
      tone={sla.state === "breached" ? "danger" : sla.state === "soon" ? "warning" : "neutral"}
      className={cn("whitespace-nowrap", className)}
    >
      {slaWords(sla)}
    </Badge>
  );
}

export function PriorityDot({ priority }: { priority: SupportPriority }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("size-2 rounded-full", PRIORITY_TONE[priority])} />
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

/** A labelled choice in a menu ("Priority: Urgent"), ticked against what's chosen. */
export function ChoiceMenu<T extends string>({
  label,
  value,
  options,
  onChange,
  render,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  render?: (value: T) => React.ReactNode;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <Menu
      label={label}
      trigger={({ ref, open, ...props }) => (
        <button
          ref={ref}
          type="button"
          {...props}
          aria-label={`${label}: ${current?.label ?? value}`}
          className={cn(
            "focus-ring inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-fg shadow-button hover:border-line-strong",
            open && "border-line-strong",
          )}
        >
          <span className="text-fg-muted">{label}:</span> {render ? render(value) : current?.label}
          <ChevronDown className="size-3.5 text-fg-subtle" aria-hidden />
        </button>
      )}
    >
      {options.map((o) => (
        <MenuItem key={o.value} onSelect={() => onChange(o.value)} selected={o.value === value}>
          {render ? render(o.value) : o.label}
        </MenuItem>
      ))}
    </Menu>
  );
}
