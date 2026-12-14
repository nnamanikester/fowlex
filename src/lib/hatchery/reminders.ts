import "server-only";

import { hatcheryEvents, TASK_LABELS } from "./rules";
import { listSettings } from "./settings";
import { can } from "@/lib/auth/permissions";
import { addDays, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { sendTemplate } from "@/lib/emails/send";
import { hatcheryTomorrow } from "@/lib/emails/templates";
import { EggSettingModel } from "@/models/egg-setting";
import { FarmModel } from "@/models/farm";
import { worksOn } from "@/lib/users/on-farm";
import { UserModel } from "@/models/user";
import { everyBusiness } from "@/lib/tenancy/jobs";

/**
 * Daily: the people who keep each farm's daily log are told the day before candling, the move to
 * the hatcher and hatch day, so the incubators and houses are ready. Each job is told once.
 * Returns how many emails went out.
 */
export async function sendHatcheryReminders(origin: string, today = lagosToday()) {
  return everyBusiness(
    async () => {
      await connectDb();
      const tomorrow = addDays(today, 1);
      let sent = 0;
      for (const farm of await FarmModel.find({}, { name: 1, businessId: 1 }).lean()) {
        const farmId = String(farm._id);
        const due = hatcheryEvents(await listSettings(farmId, today), tomorrow, tomorrow);
        // Claimed first, so two runs at once remind once.
        const fresh = [];
        for (const e of due) {
          const claimed = await EggSettingModel.updateOne(
            { _id: e.settingId, remindedFor: { $ne: e.task } },
            { $addToSet: { remindedFor: e.task } },
          );
          if (claimed.modifiedCount) fresh.push(e);
        }
        if (!fresh.length) continue;
        // Whoever logs the day on this farm.
        const people = (
          await UserModel.find(
            { businessId: farm.businessId, status: "active", ...worksOn(farmId) },
            { email: 1, name: 1, role: 1 },
          ).lean()
        ).filter((u) => can(u.role, "log.write"));
        for (const person of people) {
          await sendTemplate(
            String(farm.businessId),
            person.email,
            hatcheryTomorrow({
              name: person.name,
              farm: farm.name,
              day: tomorrow,
              tasks: fresh.map((e) => ({
                what: TASK_LABELS[e.task],
                setting: e.number,
                eggs: e.eggs,
                incubator: e.incubatorName,
              })),
              link: `${origin}/hatchery`,
            }),
            { origin },
          );
          sent++;
        }
      }
      return sent;
    },
    { needs: "hatchery" },
  );
}
