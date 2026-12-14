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
import { currentBusiness } from "@/lib/tenancy/context";
import { everyBusiness } from "@/lib/tenancy/jobs";
import { wholeBusiness } from "./scope";

/** The month before `today`'s, as "2026-10". */
export const previousMonth = (today: string) => {
  const [y, m] = today.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

/**
 * On the first of the month: every owner gets how last month went for the business (income,
 * costs, profit and margin, as invoiced), with what customers owe, what the business owes and the
 * birds on its farms. A business with nothing in the month is left alone. Returns how many were sent.
 */
export async function sendMonthlySummaries(origin: string, today = lagosToday()) {
  return everyBusiness(async () => {
    await connectDb();
    const businessId = currentBusiness()!;
    const month = previousMonth(today);
    const pnl = await monthPnl(wholeBusiness(businessId), month, "accrual", today);
    if (!pnl.incomeKobo && !pnl.costKobo) return 0;
    const farms = await FarmModel.find({}, { _id: 1 }).lean();
    const [now, owners] = await Promise.all([
      overview(wholeBusiness(businessId), today),
      UserModel.find(
        { farmId: { $in: farms.map((f) => f._id) }, role: "owner", status: "active" },
        { email: 1, name: 1 },
      ).lean(),
    ]);
    let sent = 0;
    // An owner of two of its farms hears once.
    const seen = new Set<string>();
    for (const owner of owners) {
      if (seen.has(owner.email)) continue;
      seen.add(owner.email);
      await sendTemplate(
        businessId,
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
        (error) => console.error("[monthly email]", businessId, error),
      );
    }
    return sent;
  });
}
