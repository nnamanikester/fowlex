import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { dayIn, recipients, sendLogReminders, stageDue } from "./log-reminders";
import { saveDevice, setPushSender } from "./send";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { updateFarm } from "@/lib/farms/manage";
import { createHouse } from "@/lib/houses/service";
import { saveFarmDay } from "@/lib/logs/farm-day";
import { createLog } from "@/lib/logs/service";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** A time on 22 December 2026, Lagos (UTC+1). */
const at = (hhmm: string) => new Date(`2026-12-22T${hhmm}:00+01:00`);
const DAY = "2026-12-22";

let sent: { endpoint: string; title: string; body: string; url: string }[] = [];
beforeEach(() => {
  process.env.VAPID_PUBLIC_KEY = "public-key";
  process.env.VAPID_PRIVATE_KEY = "private-key";
  sent = [];
  setPushSender(async (s, payload) => void sent.push({ endpoint: s.endpoint, ...JSON.parse(payload) }));
});
afterEach(() => {
  setPushSender(null);
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
});

/** A farm with an owner, a manager and a farm hand, each with a phone, and birds in House 2 and House 10. */
async function farm({ staff = true } = {}) {
  const owner = actor({ email: "ada@farm.ng" });
  const people: Record<string, CurrentUser> = { owner };
  people.manager = actor({ farmId: owner.farmId, role: "manager", email: "bola@farm.ng" });
  if (staff) people.staff = actor({ farmId: owner.farmId, role: "staff", email: "musa@farm.ng" });
  for (const [role, who] of Object.entries(people)) {
    const { account } = await seatMember(who);
    await saveDevice(
      String(account._id),
      { endpoint: `https://push.example.com/${role}`, keys: { p256dh: "p", auth: "a" } },
      "Android",
    );
  }
  const batches = [];
  for (const name of ["House 10", "House 2"]) {
    const house = await createHouse(owner, { name, capacity: 5000 });
    batches.push(
      await createBatch(
        owner,
        {
          houseId: house.id,
          placedOn: "2026-12-10",
          breed: "Ross 308",
          delivered: 1000,
          pricePerChickKobo: 85_000,
          targetSellAgeDays: 42,
          targetWeightGrams: 2200,
        },
        {},
        "2026-12-10",
      ),
    );
  }
  return { owner, batches };
}
const who = () => sent.map((s) => s.endpoint.split("/").pop());

describe("daily log reminders", () => {
  it("remind whoever logs at the farm's time, then managers at 16:00, then owners at 19:00, each once", async () => {
    await farm();
    expect(await sendLogReminders(at("06:30"))).toBe(0);
    expect(await sendLogReminders(at("07:05"))).toBe(1);
    expect(who()).toEqual(["staff"]);
    expect(sent[0]).toMatchObject({
      title: "Time to log Fowlex Farms",
      body: "Is everything alright on the farm today? One tap if it is.",
      url: "/log",
    });
    // The next hours send nothing more until the managers' time.
    expect(await sendLogReminders(at("08:05"))).toBe(0);
    expect(await sendLogReminders(at("16:05"))).toBe(1);
    expect(await sendLogReminders(at("17:05"))).toBe(0);
    expect(await sendLogReminders(at("19:05"))).toBe(1);
    expect(await sendLogReminders(at("20:05"))).toBe(0);
    expect(who()).toEqual(["staff", "manager", "owner"]);
    expect(sent[1]).toMatchObject({
      title: "Fowlex Farms still isn't logged",
      body: "Today's log isn't in yet. One tap if all is well.",
    });
  });

  it("speak of the farm once, and stop once every batch is logged (one alone the old way too)", async () => {
    const { owner, batches } = await farm();
    await createLog(owner, { batchId: batches[0].batch.id, date: DAY, mortality: 0 }, {}, DAY);
    expect(await sendLogReminders(at("07:05"))).toBe(1);
    expect(sent[0].body).not.toMatch(/House/);
    await createLog(owner, { batchId: batches[1].batch.id, date: DAY, mortality: 0 }, {}, DAY);
    expect(await sendLogReminders(at("16:05"))).toBe(0);
  });

  it("send nothing for any batch once the farm's day is logged", async () => {
    const { owner } = await farm();
    await saveFarmDay(owner, { date: DAY, batches: [] }, {}, DAY);
    expect(await sendLogReminders(at("07:05"))).toBe(0);
    expect(await sendLogReminders(at("19:05"))).toBe(0);
    expect(sent).toEqual([]);
  });

  it("send only the latest due when a run comes late, and the earlier never after", async () => {
    await farm();
    expect(await sendLogReminders(at("16:30"))).toBe(1);
    expect(await sendLogReminders(at("16:45"))).toBe(0);
    expect(who()).toEqual(["manager"]);
  });

  it("follow the farm's own logging time, and remind managers when nobody else logs", async () => {
    const { owner } = await farm({ staff: false });
    await updateFarm(owner, owner.farmId, { name: "Fowlex Farms", logTime: "09:30" });
    expect(await sendLogReminders(at("09:05"))).toBe(0);
    expect(await sendLogReminders(at("09:35"))).toBe(1);
    expect(who()).toEqual(["manager"]);
  });
});

describe("reminder rules", () => {
  it("know the stage due at each time of day", () => {
    const m = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
    expect(stageDue(m("06:59"), "07:00")).toBeNull();
    expect(stageDue(m("07:00"), "07:00")).toBe("log");
    expect(stageDue(m("16:00"), "07:00")).toBe("manager");
    expect(stageDue(m("23:00"), "07:00")).toBe("owner");
    // A bad time falls back to 07:00.
    expect(stageDue(m("07:30"), "soon")).toBe("log");
  });

  it("choose who each stage is for", () => {
    const p = (role: CurrentUser["role"]) => ({ accountId: role, role });
    const all = [p("owner"), p("manager"), p("staff"), p("finance"), p("sales")];
    expect(recipients("log", all).map((x) => x.role)).toEqual(["staff"]);
    expect(recipients("log", [p("owner"), p("finance")]).map((x) => x.role)).toEqual(["owner"]);
    expect(recipients("manager", all).map((x) => x.role)).toEqual(["manager"]);
    expect(recipients("owner", all).map((x) => x.role)).toEqual(["owner"]);
  });

  it("say the day plainly", () => {
    expect(dayIn(new Date("2026-12-22T23:30:00Z"), "Africa/Lagos")).toBe("2026-12-23");
  });
});
