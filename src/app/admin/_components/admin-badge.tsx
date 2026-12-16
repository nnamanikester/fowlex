import { ShieldCheck } from "lucide-react";

import { cn } from "@/lib/utils";

/** "Admin", in the console's own violet: on every console screen, so it's never taken for a business's. */
export function AdminBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-admin px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.12em] text-admin-ink",
        className,
      )}
    >
      <ShieldCheck className="size-3" aria-hidden />
      Admin
    </span>
  );
}

/** The violet stripe along the top of every console screen. */
export function AdminStripe() {
  return <div aria-hidden className="h-1 w-full shrink-0 bg-admin" />;
}

export type ConsoleMode = "test" | "live";

/**
 * Which money the console is looking at: Paystack's test keys (amber, as everywhere test money
 * shows) or live (green). Always in the top bar, so a test figure is never read as real.
 */
export function EnvBadge({ mode, compact = false }: { mode: ConsoleMode; compact?: boolean }) {
  const test = mode === "test";
  return (
    <span
      title={test ? "Paystack test keys: no real money moves" : "Paystack live keys: real money"}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold",
        test ? "bg-warning-subtle text-warning-fg" : "bg-success-subtle text-success-fg",
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", test ? "bg-warning" : "bg-success")} />
      {test ? (compact ? "Test" : "Test mode") : "Live"}
    </span>
  );
}
