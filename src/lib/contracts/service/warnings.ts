import "server-only";

import { ENDING_WARNING_DAYS } from "../rules";
import { addDays, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { sendTemplate } from "@/lib/emails/send";
import { contractEnding } from "@/lib/emails/templates";
import { formatNaira } from "@/lib/money";
import { ContractModel } from "@/models/contract";
import { CustomerModel } from "@/models/customer";
import { UserModel } from "@/models/user";
import { everyBusiness } from "@/lib/tenancy/jobs";

/**
 * Daily: tells the owners and the sales team about each running contract that ends within 30
 * days, once per end date, so there's time to agree the next one.
 */
export async function sendEndingWarnings(origin: string, today = lagosToday()) {
  return everyBusiness(
    async () => {
      await connectDb();
      const soon = await ContractModel.find({
        status: "active",
        endingWarnedAt: null,
        endDate: { $gte: today, $lte: addDays(today, ENDING_WARNING_DAYS) },
      }).lean();
      let sent = 0;
      for (const c of soon) {
        const [customer, team] = await Promise.all([
          CustomerModel.findById(c.customerId, { name: 1 }).lean(),
          UserModel.find(
            { businessId: c.businessId, role: { $in: ["owner", "sales"] }, status: "active" },
            { email: 1, name: 1 },
          ).lean(),
        ]);
        const who = customer?.name ?? "a customer";
        const days = Math.round((Date.parse(c.endDate) - Date.parse(today)) / 86_400_000);
        for (const person of team)
          await sendTemplate(
            String(c.businessId),
            person.email,
            contractEnding({
              name: person.name,
              number: c.number,
              customer: who,
              price: `${formatNaira(c.priceKobo)} ${c.pricing === "perKg" ? "a kg" : "a bird"}`,
              endDate: c.endDate,
              days,
              link: `${origin}/contracts/${String(c._id)}`,
            }),
            { origin },
          );
        await ContractModel.updateOne({ _id: c._id }, { $set: { endingWarnedAt: new Date() } });
        sent++;
      }
      return sent;
    },
    { needs: "contracts" },
  );
}
