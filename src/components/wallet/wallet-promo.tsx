import Link from "next/link";
import { WalletCards } from "lucide-react";

/**
 * A quiet card for a business that records payments by hand: what taking payments online and a
 * wallet would add, and where to get them (the billing page, for someone who can change the plan).
 */
export function WalletPromo({ canChangePlan }: { canChangePlan: boolean }) {
  return (
    <section
      aria-label="Get paid online"
      className="flex items-start gap-4 rounded-xl border border-line bg-surface-subtle p-5"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface text-fg-muted" aria-hidden>
        <WalletCards className="size-5" />
      </span>
      <div className="min-w-0 space-y-1.5">
        <h2 className="font-semibold text-fg-heading">Get paid online</h2>
        <p className="text-sm text-fg-muted">
          You record payments by hand, and customers see your bank account on their invoices. With online payments they
          can also pay by card, bank app or transfer from the invoice; each payment is matched to its invoice, the money
          lands in a Fowlex wallet, and you pay suppliers and staff straight from it.
        </p>
        {canChangePlan ? (
          <Link
            href="/settings/billing?feature=online_payments"
            className="focus-ring inline-flex rounded-md text-sm font-semibold text-brand-fg"
          >
            See the plans with online payments
          </Link>
        ) : (
          <p className="text-sm text-fg-muted">An owner can add it from Billing.</p>
        )}
      </div>
    </section>
  );
}
