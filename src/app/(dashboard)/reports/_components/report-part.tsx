import { ProfitOnPhone, ReportOnPhone } from "./reports-on-phone";
import type { CurrentUser } from "@/lib/auth/current-user";
import { formatRange } from "@/lib/dates";
import { moneyScopeOf } from "@/lib/farms/service";
import { addPnl, batchesPnl, periodPnl } from "@/lib/finance/pnl";
import { buildReport, type readOptions, reportFarm, type ReportKind } from "@/lib/reports/build";

/** The report asked for (a part, 17.8): the controls above it show at once. */
export async function ReportPart({
  user,
  today,
  report,
  options,
}: {
  user: CurrentUser;
  today: string;
  report: ReportKind;
  options: ReturnType<typeof readOptions>;
}) {
  // The farm in view, or every farm (a business with one farm: the whole business).
  const scope = await moneyScopeOf(user);
  // Kept on the phone as it's drawn, by the report and what it was asked (18.11).
  const where = {
    farm: user.allFarms ? null : user.farmId,
    at: new Date().toISOString(),
    asked: {
      report,
      by: options.by,
      basis: options.basis,
      from: options.period.from,
      to: options.period.to,
    },
  };
  if (report === "profit" && options.by === "batch") {
    const [batches, farm] = await Promise.all([batchesPnl(scope, options.basis, today), reportFarm(scope)]);
    return (
      <ProfitOnPhone
        {...where}
        by="batch"
        basis={options.basis}
        farm={farm}
        total={addPnl(batches)}
        months={[]}
        batches={batches}
      />
    );
  }
  if (report === "profit" && options.by === "month") {
    // Profit is worked out in whole months: the period's, which the board names.
    const [pnl, farm] = await Promise.all([periodPnl(scope, options.period, options.basis, today), reportFarm(scope)]);
    return (
      <ProfitOnPhone
        {...where}
        by="month"
        basis={options.basis}
        farm={farm}
        scope={formatRange(pnl)}
        total={pnl}
        months={pnl.months}
        batches={[]}
      />
    );
  }
  return <ReportOnPhone {...where} table={await buildReport(scope, report, options)} />;
}
