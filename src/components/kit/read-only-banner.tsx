import Link from "next/link";
import { Eye } from "lucide-react";

import { cn } from "@/lib/utils";

/** Where a read-only business pays: its billing page (owners only). */
export const BILLING_PAGE = "/settings/billing";

/**
 * Across the top of every page while the business only reads (its subscription isn't paid): calm,
 * not an alarm. Nothing is lost; owners get the way to pay, everyone else is told who can.
 */
export function ReadOnlyBanner({ canPay, className }: { canPay: boolean; className?: string }) {
  return (
    <div
      role="status"
      aria-label="Read-only"
      className={cn(
        "flex h-8 items-center justify-center gap-2.5 border-b border-info-line bg-info-subtle px-4 text-xs font-medium text-info-fg",
        className,
      )}
    >
      <Eye className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">
        Read-only until the subscription is paid.
        <span className="hidden sm:inline"> Everything you recorded is here.</span>
        {!canPay && <span className="hidden sm:inline"> An owner can pay.</span>}
      </span>
      {canPay && (
        <Link href={BILLING_PAGE} className="focus-ring shrink-0 rounded font-bold underline underline-offset-2">
          Pay now
        </Link>
      )}
    </div>
  );
}
