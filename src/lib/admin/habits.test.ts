import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { businessHabits, fowlexHabits, QUIET_LISTED } from "./metrics";
import { QUIET_DAYS } from "./dashboard-keys";
import { makeMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** 10:00 on 23 December 2026, Lagos: today is the 23rd, the last 7 days the 17th to the 23rd. */
const NOW = new Date("2026-12-23T10:00:00+01:00");
const db = () => mongoose.connection;
const dec = (d: number) => `2026-12-${String(d).padStart(2, "0")}`;

async function business(name: string, status = "active") {
  const _id = new Types.ObjectId();
  await db()
    .collection("businesses")
    .insertOne({ _id, name, slug: `b-${_id}`, status, countryCode: "NG", currency: "NGN", deletedAt: null });
  return _id;
}

/** A farm, with birds placed on `birds` (none when null). */
async function farm(businessId: Types.ObjectId, name: string, { birds = "2026-11-01" as string | null } = {}) {
  const _id = new Types.ObjectId();
  await db().collection("farms").insertOne({ _id, businessId, name, status: "active", deletedAt: null });
  if (birds)
    await db()
      .collection("batches")
      .insertOne({
        businessId,
        farmId: _id,
        houseId: new Types.ObjectId(),
        code: `B-${_id}`,
        placedOn: birds,
        status: "active",
        deletedAt: null,
      });
  return { _id, businessId };
}

/** Logs on a farm: a day ("2026-12-20"), or a stretch logged together ([first, last]). */
async function logs(f: { _id: Types.ObjectId; businessId: Types.ObjectId }, days: (string | [string, string])[]) {
  await db()
    .collection("dailylogs")
    .insertMany(
      days.map((d) => ({
        businessId: f.businessId,
        farmId: f._id,
        batchId: new Types.ObjectId(),
        date: typeof d === "string" ? d : d[0],
        endDate: typeof d === "string" ? null : d[1],
        deletedAt: null,
      })),
    );
}

async function opened(businessId: Types.ObjectId, accountId: unknown, days: string[]) {
  await db()
    .collection("activitydays")
    .insertMany(days.map((day) => ({ businessId, accountId, day, at: NOW })));
}

describe("how often a business uses Fowlex", () => {
  it("shows a farm that logged 5 of the last 7 days as 5/7, with a week's and a month's log in its 28", async () => {
    const b = await business("Harbour Birds");
    const north = await farm(b, "North Farm");
    await logs(north, [
      // Five of the last seven days.
      dec(23),
      dec(22),
      dec(20),
      dec(19),
      dec(17),
      // Three more days this month, a week logged together, and a month's log whose end is in the 28.
      dec(10),
      dec(11),
      dec(12),
      [dec(1), dec(7)],
      ["2026-11-01", "2026-11-30"],
    ]);
    // A deleted log, and one dated after today, count for nothing.
    await db()
      .collection("dailylogs")
      .insertMany([
        { businessId: b, farmId: north._id, batchId: new Types.ObjectId(), date: dec(21), deletedAt: NOW },
        { businessId: b, farmId: north._id, batchId: new Types.ObjectId(), date: dec(24), deletedAt: null },
      ]);

    const habits = await businessHabits(String(b), NOW);
    expect(habits.today).toBe(dec(23));
    expect(habits.farms).toEqual([
      {
        farmId: String(north._id),
        farmName: "North Farm",
        businessId: String(b),
        businessName: "Harbour Birds",
        birds: true,
        week: 5,
        // 5 + 3 + 7 + the 26th to the 30th of November.
        month: 20,
        lastLogged: dec(23),
        quietDays: 0,
      },
    ]);
  });

  it("shows an owner who opened Fowlex on 3 days as 3, and only owners, only in the window", async () => {
    const b = await business("Harbour Birds");
    const chika = await makeMember({ businessId: b, email: "chika@harbour.ng", name: "Chika Eze", role: "owner" });
    const emeka = await makeMember({ businessId: b, email: "emeka@harbour.ng", name: "Emeka Obi", role: "owner" });
    const staff = await makeMember({ businessId: b, email: "musa@harbour.ng", name: "Musa", role: "staff" });
    await opened(b, chika.accountId, [dec(23), dec(20), dec(18), dec(10), "2026-11-01"]);
    await opened(b, staff.accountId, [dec(23), dec(22), dec(21)]);
    // The same owner in another business: that business's days.
    await opened(await business("Other"), chika.accountId, [dec(22), dec(21)]);

    const habits = await businessHabits(String(b), NOW);
    expect(habits.owners).toEqual([
      { accountId: String(chika.accountId), name: "Chika Eze", week: 3, month: 4, lastOpened: dec(23) },
      { accountId: String(emeka.accountId), name: "Emeka Obi", week: 0, month: 0, lastOpened: null },
    ]);
  });

  it("lists its quietest farm first, a farm without birds, and one never logged", async () => {
    const b = await business("Harbour Birds");
    await logs(await farm(b, "Steady"), [dec(23), dec(22)]);
    await logs(await farm(b, "Quiet"), [dec(19), ["2026-09-01", "2026-09-07"]]);
    await farm(b, "Empty", { birds: null });
    await farm(b, "New", { birds: dec(21) });
    const habits = await businessHabits(String(b), NOW);
    expect(habits.farms.map((f) => [f.farmName, f.birds, f.week, f.lastLogged, f.quietDays])).toEqual([
      ["Quiet", true, 1, dec(19), 4],
      ["New", true, 0, null, 2],
      ["Steady", true, 2, dec(23), 0],
      ["Empty", false, 0, null, null],
    ]);
  });

  it("finds a farm's last log from long ago", async () => {
    const b = await business("Harbour Birds");
    await logs(await farm(b, "Old"), [["2026-09-01", "2026-09-07"], "2026-08-15"]);
    const [old] = (await businessHabits(String(b), NOW)).farms;
    expect(old).toMatchObject({ week: 0, month: 0, lastLogged: "2026-09-07", quietDays: 107 });
  });
});

describe("how often farms use Fowlex, across Fowlex", () => {
  it("counts farms logging 6 days a week or more and owners opening it 3 days or more", async () => {
    const a = await business("Ayo Poultry");
    const b = await business("Bisi Birds");
    const closed = await business("Gone Farms", "closed");
    await logs(await farm(a, "Every day"), [dec(17), dec(18), dec(19), dec(20), dec(21), dec(22), dec(23)]);
    await logs(await farm(a, "Six days"), [dec(18), dec(19), dec(20), dec(21), dec(22), dec(23)]);
    await logs(await farm(b, "Five days"), [dec(19), dec(20), dec(21), dec(22), dec(23)]);
    // No birds: not counted either way. A closed business: not counted.
    await logs(await farm(b, "Empty", { birds: null }), [dec(23)]);
    await logs(await farm(closed, "Gone"), [dec(23)]);

    const ada = await makeMember({ businessId: a, email: "ada@ayo.ng", name: "Ada", role: "owner" });
    const bisi = await makeMember({ businessId: b, email: "bisi@bisi.ng", name: "Bisi", role: "owner" });
    const tunde = await makeMember({ businessId: b, email: "tunde@bisi.ng", name: "Tunde", role: "owner" });
    const sola = await makeMember({ businessId: b, email: "sola@bisi.ng", name: "Sola", role: "manager" });
    await opened(a, ada.accountId, [dec(23), dec(21), dec(17)]);
    await opened(b, bisi.accountId, [dec(23), dec(22), dec(16), dec(15)]);
    await opened(b, tunde.accountId, [dec(23)]);
    await opened(b, sola.accountId, [dec(23), dec(22), dec(21)]);

    const habits = await fowlexHabits(NOW);
    expect(habits.farms).toEqual({ steady: 2, of: 3 });
    expect(habits.owners).toEqual({ steady: 1, of: 3 });
    expect(habits.quiet.map((f) => f.farmName)).toEqual(["Five days"]);
  });

  it(`lists farms with no log for ${QUIET_DAYS} days first, the longest first, each with its business`, async () => {
    const a = await business("Ayo Poultry");
    const b = await business("Bisi Birds");
    await logs(await farm(a, "Yesterday"), [dec(22), dec(21)]);
    await logs(await farm(b, "Four days"), [dec(17), dec(18), dec(19)]);
    await logs(await farm(a, "Three days"), [dec(20)]);
    const never = await farm(b, "Never", { birds: dec(13) });
    await logs(await farm(b, "Steady"), [dec(17), dec(18), dec(19), dec(20), dec(21), dec(22)]);
    await logs(await farm(a, "Two days"), [dec(21), dec(20), dec(19), dec(18), dec(17)]);

    const { quiet, moreQuiet } = await fowlexHabits(NOW);
    expect(quiet.map((f) => [f.businessName, f.farmName, f.quietDays, f.week])).toEqual([
      ["Bisi Birds", "Never", 10, 0],
      ["Bisi Birds", "Four days", 4, 3],
      ["Ayo Poultry", "Three days", 3, 1],
      ["Ayo Poultry", "Two days", 2, 5],
      ["Ayo Poultry", "Yesterday", 1, 2],
    ]);
    // No log for three days or more comes before every other.
    const firstLogging = quiet.findIndex((f) => (f.quietDays ?? 0) < QUIET_DAYS);
    expect(quiet.slice(0, firstLogging).every((f) => f.quietDays! >= QUIET_DAYS)).toBe(true);
    expect(quiet.slice(firstLogging).every((f) => f.quietDays! < QUIET_DAYS)).toBe(true);
    expect(quiet[0]).toMatchObject({ farmId: String(never._id), businessId: String(b), lastLogged: null });
    expect(moreQuiet).toBe(0);
  });

  it(`lists at most ${QUIET_LISTED}, and says how many more`, async () => {
    const a = await business("Ayo Poultry");
    for (let i = 0; i < QUIET_LISTED + 2; i++) await farm(a, `Farm ${i}`, { birds: dec(1) });
    const { quiet, moreQuiet, farms } = await fowlexHabits(NOW);
    expect(quiet).toHaveLength(QUIET_LISTED);
    expect(moreQuiet).toBe(2);
    expect(farms).toEqual({ steady: 0, of: QUIET_LISTED + 2 });
  });

  it("is calm with nothing in it", async () => {
    expect(await fowlexHabits(NOW)).toEqual({
      today: dec(23),
      farms: { steady: 0, of: 0 },
      owners: { steady: 0, of: 0 },
      quiet: [],
      moreQuiet: 0,
    });
  });
});
