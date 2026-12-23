import { beforeEach, describe, expect, it } from "vitest";

import { setChoices } from "./send";
import { lastWeek, sendWeeklySummaries, weekReport } from "./weekly";
import { listBatches } from "@/lib/batches/service";
import { outbox } from "@/lib/email";
import { weeklySummary } from "@/lib/emails/templates";
import { invoiceAnalytics } from "@/lib/invoices/analytics";
import { periodRange } from "@/lib/analytics/period";
import { orderSums } from "@/lib/sales/service";
import { DailyLogModel } from "@/models/daily-log";
import { UserModel } from "@/models/user";
import { DEMO_OWNER, seedDemoFarm } from "@/test/demo-farm";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** A Monday: the week told is 14 to 20 December. */
const MONDAY = "2026-12-21";
// The demo farm is a year of a real farm's records: slow to seed under coverage.
const SEEDING = 120_000;
const ORIGIN = "https://app.fowlex.com";
const toOwner = () => outbox().filter((m) => m.to === DEMO_OWNER.email && /Your week/.test(m.subject));

let sentBefore = 0;
beforeEach(() => {
  sentBefore = outbox().length;
});

describe("the weekly email (12.4)", () => {
  it("tells last Monday to Sunday, against the week before", () => {
    expect(lastWeek(MONDAY)).toEqual({
      from: "2026-12-14",
      to: "2026-12-20",
      before: { from: "2026-12-07", to: "2026-12-13" },
    });
  });

  it(
    "counts the week as the screens do: days logged per house, deaths, feed, sales and what's owed",
    async () => {
      const { businessId, farmId } = await seedDemoFarm(MONDAY);
      const report = await weekReport(businessId, [farmId], MONDAY);
      // The demo farm logs every day: each house with birds all week has 7 of 7.
      expect(report.houses.length).toBeGreaterThan(0);
      for (const h of report.houses) expect(h.logged).toBe(h.days);
      const logs = await DailyLogModel.find({ farmId, date: { $gte: "2026-12-14", $lte: "2026-12-20" } }).lean();
      expect(report.deaths.week).toBe(logs.reduce((n, l) => n + l.deaths, 0));
      expect(report.feedKg.week).toBe(Math.round(logs.reduce((n, l) => n + l.feedKg, 0)));
      const sold = await orderSums(businessId, { period: { from: "2026-12-14", to: "2026-12-20" } });
      expect(report.sales).toMatchObject({ kobo: sold.totalKobo, birds: sold.birds });
      expect(report.owed.kobo).toBe(
        (await invoiceAnalytics(businessId, periodRange("month", MONDAY), MONDAY)).owedKobo,
      );

      // Three days not logged in one house: it says 4 of 7, and the email says so plainly.
      const house = (await listBatches(farmId, MONDAY)).find((b) => b.phase === "active" || b.phase === "selling")!;
      await DailyLogModel.deleteMany({ batchId: house.id, date: { $in: ["2026-12-15", "2026-12-17", "2026-12-19"] } });
      const short = await weekReport(businessId, [farmId], MONDAY);
      expect(short.houses.find((h) => h.house === house.houseName)).toEqual({
        house: house.houseName,
        logged: 4,
        days: 7,
      });
      const email = weeklySummary({ name: "Adaeze Okafor", origin: ORIGIN, ...short });
      expect(JSON.stringify(email.blocks)).toContain(`${house.houseName} was logged 4 of 7 days`);
      expect(email.subject).toBe(`Your week: ${house.houseName} missed 3 days`);
    },
    SEEDING,
  );

  it(
    "goes to each owner once however often the job runs, and stops when they turn it off",
    async () => {
      const { businessId } = await seedDemoFarm(MONDAY);
      expect(await sendWeeklySummaries(ORIGIN, MONDAY)).toBe(1);
      expect(await sendWeeklySummaries(ORIGIN, MONDAY)).toBe(0);
      const [mail] = toOwner().slice(-1);
      expect(mail.subject).toBe("Your week: every day logged");
      expect(mail.html).toContain(`${ORIGIN}/today`);
      expect(outbox().length - sentBefore).toBe(1);

      const owner = (await UserModel.findOne({ businessId, role: "owner" }).lean())!;
      await setChoices(String(owner.accountId), { weekly: false }, "owner");
      expect(await sendWeeklySummaries(ORIGIN, "2026-12-28")).toBe(0);
      await setChoices(String(owner.accountId), { weekly: true }, "owner");
      expect(await sendWeeklySummaries(ORIGIN, "2026-12-28")).toBe(1);
    },
    SEEDING,
  );
});
