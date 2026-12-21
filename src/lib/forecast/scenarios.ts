import "server-only";

import { Types } from "mongoose";

import { type PlanInput } from "./planner";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { ScenarioModel } from "@/models/scenario";

export type ScenarioView = { id: string; name: string; input: PlanInput; createdAt: string };

export const MAX_SCENARIOS = 12;

/**
 * What each number may be: no negatives or nonsense (a 120% death rate), and money up to ₦1
 * trillion, so whatever the farm's own records say can always be kept.
 */
const MONEY = 100_000_000_000_000;
const RANGES: Record<keyof PlanInput, [number, number]> = {
  chicksPerBatch: [0, 10_000_000],
  chickKobo: [0, MONEY],
  feedBagKobo: [0, MONEY],
  deathPct: [0, 100],
  priceKoboPerKg: [0, MONEY],
  weightGrams: [100, 10_000],
  fcr: [0.5, 5],
  batchesPerMonth: [0, 100],
  otherKoboPerChick: [0, MONEY],
  sharedKoboPerMonth: [0, MONEY],
};

const view = (d: { _id: unknown; name: string; input: PlanInput; createdAt: Date }): ScenarioView => ({
  id: String(d._id),
  name: d.name,
  input: Object.fromEntries((Object.keys(RANGES) as (keyof PlanInput)[]).map((k) => [k, d.input[k]])) as PlanInput,
  createdAt: d.createdAt.toISOString(),
});

/** The plans kept, newest first, a page at a time (all twelve on one page unless asked otherwise). */
export async function listScenarios(
  businessId: string,
  ask: PageAsk = { page: 1, size: MAX_SCENARIOS },
): Promise<Paged<ScenarioView>> {
  await connectDb();
  const [docs, total] = await Promise.all([
    ScenarioModel.find({ businessId }).sort({ createdAt: -1, _id: -1 }).skip(skipOf(ask)).limit(ask.size).lean(),
    ScenarioModel.countDocuments({ businessId }),
  ]);
  return pagedOf(
    docs.map((d) => view(d as unknown as Parameters<typeof view>[0])),
    total,
    ask,
  );
}

/** Keeps a plan under a name, up to twelve; a name used already is replaced. */
export async function saveScenario(actor: CurrentUser, body: Record<string, unknown>) {
  await connectDb();
  const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 60) throw new HttpError(400, "invalid_scenario", "Give the plan a short name.", "name");
  const raw = (body.input ?? {}) as Record<string, unknown>;
  const input = {} as PlanInput;
  for (const [key, [min, max]] of Object.entries(RANGES) as [keyof PlanInput, [number, number]][]) {
    const v = raw[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max)
      throw new HttpError(
        400,
        "invalid_scenario",
        "One of the numbers is out of range. Move it back and try again.",
        key,
      );
    input[key] = v;
  }
  const same = await ScenarioModel.findOne({ businessId: actor.businessId, name }).collation({
    locale: "en",
    strength: 2,
  });
  if (same) {
    same.set({ input });
    await same.save();
    return view(same.toObject() as unknown as Parameters<typeof view>[0]);
  }
  if ((await ScenarioModel.countDocuments({ businessId: actor.businessId })) >= MAX_SCENARIOS)
    throw new HttpError(409, "too_many_scenarios", `Keep it to ${MAX_SCENARIOS} plans: delete one first.`);
  const doc = await ScenarioModel.create({ name, input, businessId: actor.businessId, createdBy: actor.id });
  return view(doc.toObject() as unknown as Parameters<typeof view>[0]);
}

export async function deleteScenario(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id)
    ? await ScenarioModel.findOne({ _id: id, businessId: actor.businessId })
    : null;
  if (!doc) throw new HttpError(404, "not_found", "That plan isn't here any more.");
  await doc.softDelete();
}
