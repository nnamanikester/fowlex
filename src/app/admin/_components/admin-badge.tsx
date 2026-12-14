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
