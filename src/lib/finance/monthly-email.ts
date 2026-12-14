import "server-only";

import { overview } from "./overview";
import { monthPnl } from "./pnl";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { sendTemplate } from "@/lib/emails/send";
import { monthlySummary } from "@/lib/emails/templates";
import { monthName } from "@/lib/people/advance-rules";
import { FarmModel } from "@/models/farm";
import { UserModel } from "@/models/user";
import { everyBusiness } from "@/lib/tenancy/jobs";

/** The month before `today`'s, as "2026-10". */
export const previousMonth = (today: string) => {
  const [y, m] = today.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

/**
 * On the first of the month: every owner gets how last month went (income, costs, profit and
 * margin, as invoiced), with what customers owe, what the farm owes and the birds on the farm.
 * A farm with nothing in the month is left alone. Returns how many were sent.
 */
export async function sendMonthlySummaries(origin: string, today = lagosToday()) {
  return everyBusiness(async () => {
    await connectDb();
    const month = previousMonth(today);
    let sent = 0;
    for (const farm of await FarmModel.find({}, { _id: 1 }).lean()) {
      const farmId = String(farm._id);
      const pnl = await monthPnl(farmId, month, "accrual", today);
      if (!pnl.incomeKobo && !pnl.costKobo) continue;
      const [now, owners] = await Promise.all([
        overview(farmId, today),
        UserModel.find({ farmId, role: "owner", status: "active" }, { email: 1, name: 1 }).lean(),
      ]);
      for (const owner of owners)
        await sendTemplate(
          farmId,
          owner.email,
          monthlySummary({
            name: owner.name,
            month: monthName(month),
            incomeKobo: pnl.incomeKobo,
            costKobo: pnl.costKobo,
            profitKobo: pnl.profitKobo,
            margin: pnl.marginPct === null ? "—" : `${pnl.marginPct}%`,
            owedKobo: now.owedKobo,
            owingKobo: now.owingKobo,
            liveBirds: now.live.birds,
            link: `${origin}/finance?period=month`,
          }),
          { origin },
        ).then(
          () => sent++,
          (error) => console.error("[monthly email]", farmId, error),
        );
    }
    return sent;
  });
}
