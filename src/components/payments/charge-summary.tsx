import { formatMoney } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";
import { cn } from "@/lib/utils";

/**
 * The split of a movement's money, shown before anyone confirms it and on its receipt: the amount,
 * each charge on it, and the total. Worked out once, by `chargesFor()` (src/lib/money/charges.ts),
 * so this, the receipt and the ledger always agree. A charge of nothing isn't shown.
 *
 * Who reads it decides its words. `payer` is a customer paying the business (it pays the amount;
 * the business carries the charges), `business` is the business receiving a payment or sending a
 * payout from its money.
 */
export function ChargeSummary({
  charges,
  audience = "business",
  businessName = "the farm",
  locale = "en-NG",
  className,
}: {
  charges: Charges;
  audience?: "payer" | "business";
  businessName?: string;
  locale?: string;
  className?: string;
}) {
  const money = (minor: number) => formatMoney(minor, charges.currency, locale);
  const payment = charges.kind === "payment";
  const by = audience === "payer" ? `, paid by ${businessName}` : "";
  const rows: { label: string; value: string; strong?: boolean; muted?: boolean }[] = [
    { label: "Amount", value: money(charges.amount) },
  ];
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
  if (payment && audience === "payer") {
    rows.push({ label: "You pay", value: money(charges.total), strong: true });
    if (charges.net !== charges.total) rows.push({ label: `${businessName} receives`, value: money(charges.net) });
  } else if (payment) rows.push({ label: "You receive", value: money(charges.net), strong: true });
  else rows.push({ label: "Total", value: money(charges.total), strong: true });

  return (
    <dl aria-label="Charges" className={cn("num grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm", className)}>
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
  );
}
