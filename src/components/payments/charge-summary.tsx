import { formatMoney } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";
import { cn } from "@/lib/utils";

type Row = { label: string; value: string; strong?: boolean; muted?: boolean };

/**
 * The split of a movement's money, shown before anyone confirms it and on its receipt: the amount,
 * each charge on it, and the total. Worked out once, by `chargesFor()` (src/lib/money/charges.ts),
 * so this, the receipt and the ledger always agree. A charge of nothing isn't shown.
 *
 * Who reads it decides its words. `payer` is a customer paying the business, `business` is the
 * business receiving a payment or sending a payout from its money; `topUp` is the business paying
 * into its own wallet. On a payment, who pays Paystack's fee is the split's own (`feePaidBy`):
 * the customer, on top of the bill (said plainly, with the total they pay and what the business
 * receives), or the business, out of what it receives.
 */
export function ChargeSummary({
  charges,
  audience = "business",
  businessName = "the farm",
  topUp = false,
  locale = "en-NG",
  className,
}: {
  charges: Charges;
  audience?: "payer" | "business";
  businessName?: string;
  topUp?: boolean;
  locale?: string;
  className?: string;
}) {
  const money = (minor: number) => formatMoney(minor, charges.currency, locale);
  const payment = charges.kind === "payment";
  const onTop = payment && charges.feePaidBy === "customer";
  const payer = audience === "payer";
  const rows: Row[] = [{ label: topUp ? "Top-up" : "Amount", value: money(charges.amount) }];
  // What the payer pays on top of the bill: Paystack's fee as asked (once paid, what they really
  // paid beyond the bill, whatever Paystack kept of it).
  const added = onTop ? Math.max(0, charges.total - charges.amount) : 0;
  const note = added > 0 ? onTopNote(audience, topUp, businessName) : null;

  if (onTop) {
    if (added > 0)
      rows.push({
        label: payer || topUp ? "Paystack's fee, added on top" : "Paystack's fee, paid by the customer on top",
        value: `+${money(added)}`,
        muted: true,
      });
    rows.push({
      label: payer || topUp ? "You pay" : "The customer pays",
      value: money(charges.total),
      strong: payer || topUp,
    });
    if (charges.fowlexCharge > 0)
      rows.push({
        label: `Fowlex's charge${payer ? `, paid by ${businessName}` : ""}`,
        value: `−${money(charges.fowlexCharge)}`,
        muted: true,
      });
    if (payer) {
      if (charges.net !== charges.amount) rows.push({ label: `${businessName} receives`, value: money(charges.net) });
    } else if (topUp) {
      rows.push({ label: "Into the wallet", value: money(charges.net) });
    } else rows.push({ label: "You receive", value: money(charges.net), strong: true });
  } else {
    const by = payer ? `, paid by ${businessName}` : "";
    if (charges.paystackFee > 0)
      rows.push({
        label: `${payment ? "Paystack's fee" : "Paystack's transfer fee"}${by}`,
        value: `${payment ? "−" : "+"}${money(charges.paystackFee)}`,
        muted: true,
      });
    if (charges.fowlexCharge > 0)
      rows.push({
        label: `Fowlex's charge${by}`,
        value: `${payment ? "−" : "+"}${money(charges.fowlexCharge)}`,
        muted: true,
      });
    if (payment && payer) {
      rows.push({ label: "You pay", value: money(charges.total), strong: true });
      if (charges.net !== charges.total) rows.push({ label: `${businessName} receives`, value: money(charges.net) });
    } else if (payment)
      rows.push({ label: topUp ? "Into the wallet" : "You receive", value: money(charges.net), strong: true });
    else rows.push({ label: "Total", value: money(charges.total), strong: true });
  }

  return (
    <div className={cn("space-y-2", className)}>
      {note && <p className="text-sm text-fg-muted">{note}</p>}
      <dl aria-label="Charges" className="num grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
        {rows.map((r) => (
          <div key={r.label} className={cn("contents", r.strong && "font-semibold")}>
            <dt className={cn(r.muted ? "text-fg-muted" : "text-fg", r.strong && "border-t border-line pt-2")}>
              {r.label}
            </dt>
            <dd
              className={cn(
                "text-right",
                r.muted ? "text-fg-muted" : "text-fg",
                r.strong && "border-t border-line pt-2 text-fg-heading",
              )}
            >
              {r.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The plain sentence over a split whose payer pays Paystack's fee on top. */
function onTopNote(audience: "payer" | "business", topUp: boolean, businessName: string) {
  if (topUp) return "You pay Paystack's fee on top, so the whole top-up goes into the wallet.";
  if (audience === "payer") return `Paystack's fee is added on top of the bill: you pay it, not ${businessName}.`;
  return "Your customer pays Paystack's fee on top of the bill, so it doesn't come off what you receive.";
}
