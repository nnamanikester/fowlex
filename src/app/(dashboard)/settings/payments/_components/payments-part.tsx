import { PaymentsSettings } from "./payments-settings";
import type { CurrentUser } from "@/lib/auth/current-user";
import { paymentsOverview } from "@/lib/payments/online";

/** How customers pay the business, and what's set up for it (a part, 17.10). */
export async function PaymentsPart({ user }: { user: CurrentUser }) {
  return <PaymentsSettings initial={await paymentsOverview(user)} />;
}
