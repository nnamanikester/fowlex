import { type PricePlan, type PriceSettings, priceOf } from "@/lib/billing/price";
import { formatNaira } from "@/lib/money";

/**
 * The farms worth showing a plan's price for: what it includes, and (when more can be bought) two
 * more, so the extra farms' price shows too.
 */
export const farmCases = (plan: Pick<PricePlan, "farmsIncluded" | "extraFarmKobo">) => {
  const base = plan.farmsIncluded ?? 1;
  return plan.extraFarmKobo == null || plan.farmsIncluded == null ? [base] : [base, base + 2];
};

/**
 * What a business pays on these terms, worked out by priceOf (the one price checkout, renewals and
 * invoices use) with Fowlex's VAT now: monthly and yearly, for the farms given, each with its plan,
 * extra farms and VAT. `compact` shows each total with its parts in a line, for a narrow column.
 */
export function PricePreview({
  plan,
  vat,
  farms = [1, 3],
  compact = false,
}: {
  plan: PricePlan;
  vat: PriceSettings;
  farms?: number[];
  compact?: boolean;
}) {
  const cases = farms.flatMap((n) =>
    (["monthly", "yearly"] as const).map((interval) => ({
      n,
      interval,
      price: priceOf({ plan, interval, farms: n, settings: vat }),
    })),
  );
  const what = (n: number, interval: string) => `${n} farm${n === 1 ? "" : "s"}, ${interval}`;
  if (compact)
    return (
      <ul aria-label="What a business pays" className="divide-y divide-line text-sm">
        {cases.map(({ n, interval, price }) => (
          <li key={`${n}-${interval}`} className="py-2.5 first:pt-0 last:pb-0">
            <p className="flex items-baseline justify-between gap-3">
              <span className="text-fg">{what(n, interval)}</span>
              <span className="num font-semibold text-fg-heading">{formatNaira(price.total)}</span>
            </p>
            <p className="num text-xs text-fg-muted">
              {formatNaira(price.planPrice)}
              {price.extraFarmCount ? ` + ${formatNaira(price.extraFarms)} extra farms` : ""} + {formatNaira(price.vat)}{" "}
              VAT{vat.vatOn ? ` (${vat.vatRate}%)` : ""}
            </p>
          </li>
        ))}
      </ul>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-sm">
        <caption className="sr-only">What a business pays</caption>
        <thead className="text-xs text-fg-muted">
          <tr>
            <th scope="col" className="py-2 pr-3 text-left font-semibold">
              Farms, paid
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              Plan
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              Extra farms
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              VAT {vat.vatOn ? `${vat.vatRate}%` : "off"}
            </th>
            <th scope="col" className="py-2 pl-3 text-right font-semibold">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {cases.map(({ n, interval, price }) => (
            <tr key={`${n}-${interval}`} className="border-t border-line">
              <th scope="row" className="py-2 pr-3 text-left font-normal text-fg">
                {what(n, interval)}
              </th>
              <td className="num px-3 py-2 text-right text-fg">{formatNaira(price.planPrice)}</td>
              <td className="num px-3 py-2 text-right text-fg-muted">
                {price.extraFarmCount ? formatNaira(price.extraFarms) : "–"}
              </td>
              <td className="num px-3 py-2 text-right text-fg-muted">{formatNaira(price.vat)}</td>
              <td className="num py-2 pl-3 text-right font-semibold text-fg-heading">{formatNaira(price.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
